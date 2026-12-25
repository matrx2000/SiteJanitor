"""
Events for Node-RED and other listeners, sent over MQTT.

After every crawl the worker publishes, for an API called "gear":

    sitejanitor/gear/result   the full latest rows            (retained)
    sitejanitor/gear/new      only rows that were not there last time
    sitejanitor/gear/error    why a crawl failed

Sending is fire-and-forget. If the broker is down or slow, the crawl and the
stored result are unaffected; the failure is only logged.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from functools import wraps

from django.conf import settings
from django.utils import timezone

from . import output
from .models import Api
from .services import resolve_url

log = logging.getLogger("sitejanitor")
CONNECT_TIMEOUT_SECONDS = 5
SEND_TIMEOUT_SECONDS = 10


def never_fails(function):
    """Whatever goes wrong while telling listeners, the crawl itself stands."""

    @wraps(function)
    def wrapped(*args, **kwargs):
        try:
            return function(*args, **kwargs)
        except Exception:
            log.exception("Could not send events")
            return False

    return wrapped


def enabled() -> bool:
    return bool(settings.SITEJANITOR_MQTT_HOST)


def topic(api: Api, kind: str) -> str:
    return f"{settings.SITEJANITOR_MQTT_PREFIX}/{api.name}/{kind}"


def identity(row: dict) -> tuple:
    """What makes a row "the same row" from one crawl to the next: everything it says."""
    return tuple(sorted((name, str(value)) for name, value in row.items() if name != "file"))


def _publish(messages: list[dict]) -> None:
    """
    Connect, hand over the messages, wait until the broker has confirmed each
    one, disconnect. Raises when any step fails or takes too long.
    """
    import paho.mqtt.client as mqtt

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"sitejanitor-server-{os.getpid()}")
    if settings.SITEJANITOR_MQTT_USER:
        client.username_pw_set(settings.SITEJANITOR_MQTT_USER, settings.SITEJANITOR_MQTT_PASSWORD)

    answered = threading.Event()
    refusal: list[str] = []

    def on_connect(client, userdata, flags, reason_code, properties):
        if reason_code.is_failure:  # for example a wrong password
            refusal.append(str(reason_code))
        answered.set()

    client.on_connect = on_connect
    client.connect_timeout = CONNECT_TIMEOUT_SECONDS
    client.connect(settings.SITEJANITOR_MQTT_HOST, settings.SITEJANITOR_MQTT_PORT, keepalive=20)
    client.loop_start()
    try:
        deadline = time.monotonic() + SEND_TIMEOUT_SECONDS
        if not answered.wait(SEND_TIMEOUT_SECONDS):
            raise TimeoutError("the broker did not answer in time")
        if refusal:
            raise ConnectionError(f"the broker refused the connection ({refusal[0]})")
        sent = [client.publish(**message) for message in messages]
        for info in sent:
            info.wait_for_publish(max(0.1, deadline - time.monotonic()))
            if not info.is_published():
                raise TimeoutError("the broker did not confirm the messages in time")
    finally:
        client.disconnect()
        client.loop_stop()


def send(messages: list[tuple[str, dict, bool]]) -> bool:
    """
    Publish (topic, payload, retain) messages. Returns True when the broker
    has confirmed them. Never raises, and gives up after a few seconds.
    """
    if not enabled() or not messages:
        return False
    packed = [
        {"topic": name, "payload": json.dumps(payload, ensure_ascii=False), "qos": 1, "retain": retain}
        for name, payload, retain in messages
    ]
    try:
        _publish(packed)
        return True
    except Exception as error:  # broker down, wrong password, network trouble
        log.warning("Could not publish events over MQTT: %s", error)
        return False


def _new_payload(api: Api, rows: list[dict], *, first: bool, replay: bool) -> dict:
    latest = api.latest
    return {
        "name": api.name,
        "source": resolve_url(api),
        "fetchedAt": timezone.localtime(latest.fetched_at).isoformat() if latest else None,
        # first: this is the very first result, so every row counts as new.
        "first": first,
        # replay: sent again by hand from the console, for building flows.
        "replay": replay,
        "count": len(rows),
        "rows": rows,
    }


@never_fails
def publish_result(api: Api, known_before: set | None) -> bool:
    """
    After a successful crawl. `known_before` holds the identities of the rows
    in the previous result, or None when there was no previous result.
    """
    if not enabled():
        return False
    rows = output.rows_of(api)
    fresh = rows if known_before is None else [row for row in rows if identity(row) not in known_before]
    messages = [(topic(api, "result"), output.as_dict(api), True)]
    if fresh:
        messages.append((topic(api, "new"), _new_payload(api, fresh, first=known_before is None, replay=False), False))
    return send(messages)


@never_fails
def publish_error(api: Api) -> bool:
    if not enabled():
        return False
    latest = api.latest
    payload = {
        "name": api.name,
        "source": resolve_url(api),
        "error": api.last_error,
        "failedAt": timezone.localtime().isoformat(),
        "cachedRows": latest.row_count if latest else 0,
    }
    return send([(topic(api, "error"), payload, False)])


@never_fails
def replay(api: Api) -> bool:
    """Send the latest result again, so a flow can be built and tested without a crawl."""
    if api.latest is None:
        return False
    rows = output.rows_of(api)
    return send(
        [
            (topic(api, "result"), output.as_dict(api), True),
            (topic(api, "new"), _new_payload(api, rows, first=False, replay=True), False),
        ]
    )
