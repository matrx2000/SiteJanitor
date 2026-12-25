"""
Signing in to a site before reading it.

A sign-in is a list of steps recorded in the add-on:

    {"action": "fill",  "selector": "#user", "value": "me@example.com"}
    {"action": "fill",  "selector": "#pass", "secret": true}        (value stored encrypted)
    {"action": "click", "selector": "button[type=submit]"}
    {"action": "press", "selector": "#pass", "key": "Enter"}

The server replays them in its headless browser, then keeps the browser
session (cookies and local storage) in data/state/sessions/<name>.json so it
does not have to sign in again on every crawl. When a site signs us out, the
next crawl notices and signs in again.

Not supported: anything that needs a person, such as a captcha or a code
sent to a phone.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
from pathlib import Path
from urllib.parse import urlsplit

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.utils import timezone
from playwright.sync_api import Error as BrowserError
from playwright.sync_api import TimeoutError as BrowserTimeout

from .crawl import CrawlError
from .models import Login
from .services import RecipeError, check_name, check_url

log = logging.getLogger("sitejanitor")

ACTIONS = ("fill", "click", "press")
KEYS = ("Enter", "Tab")
MAX_STEPS = 30
STEP_WAIT_MS = 10_000

# Is a sign-in form (still) on screen?
PASSWORD_FIELD_VISIBLE = """() => Array.from(document.querySelectorAll('input[type="password"]'))
  .some(el => el.getClientRects().length > 0)"""
ELEMENT_READY = "s => { const el = document.querySelector(s); return el !== null && el.getClientRects().length > 0; }"


class LoginError(CrawlError):
    """Signing in failed. The message is shown in the console and the output."""


# ── Keeping the secrets ─────────────────────────────────────────────────────


def _cipher() -> Fernet:
    digest = hashlib.sha256(settings.SITEJANITOR_LOGIN_SECRET.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def seal(values: dict[str, str]) -> str:
    return _cipher().encrypt(json.dumps(values).encode("utf-8")).decode("ascii") if values else ""


def unseal(sealed: str) -> dict[str, str]:
    if not sealed:
        return {}
    try:
        return json.loads(_cipher().decrypt(sealed.encode("ascii")))
    except (InvalidToken, ValueError) as error:
        raise LoginError(
            "The stored password of this sign-in cannot be read (the server's key changed). Record the sign-in again."
        ) from error


# ── Saving a sign-in sent by the add-on ─────────────────────────────────────


def _field(step: dict, key: str, limit: int) -> str:
    value = step.get(key, "")
    if not isinstance(value, str) or len(value) > limit:
        raise RecipeError(f'A step\'s "{key}" must be text of at most {limit} characters.')
    return value


def save_login(name: str, payload: dict) -> tuple[Login, bool]:
    check_name(name)
    if not isinstance(payload, dict):
        raise RecipeError("The sign-in must be a JSON object.")
    url = payload.get("url")
    if not isinstance(url, str) or len(url) > 2000:
        raise RecipeError('"url" must be the address of the sign-in page.')
    check_url(url.strip(), "The sign-in page address")

    raw = payload.get("steps")
    if not isinstance(raw, list) or not raw:
        raise RecipeError("A sign-in needs at least one step.")
    if len(raw) > MAX_STEPS:
        raise RecipeError(f"A sign-in can have at most {MAX_STEPS} steps.")

    steps, secrets = [], {}
    for index, item in enumerate(raw):
        if not isinstance(item, dict) or item.get("action") not in ACTIONS:
            raise RecipeError('Every step needs an "action": fill, click or press.')
        selector = _field(item, "selector", 500).strip()
        if not selector:
            raise RecipeError(f"Step {index + 1} does not say which element it is about.")
        step = {"action": item["action"], "selector": selector}
        if item["action"] == "fill":
            value = _field(item, "value", 500)
            if item.get("secret") is True:
                if not value:
                    raise RecipeError(f"Step {index + 1} is a password field without a value. Record the sign-in again.")
                step["secret"] = True
                secrets[str(index)] = value
            else:
                step["value"] = value
        elif item["action"] == "press":
            if item.get("key") not in KEYS:
                raise RecipeError(f'A "press" step can press {" or ".join(KEYS)}.')
            step["key"] = item["key"]
        steps.append(step)

    login, created = Login.objects.update_or_create(
        name=name,
        defaults={"url": url.strip(), "steps": steps, "secrets": seal(secrets), "last_error": "", "last_ok_at": None},
    )
    forget_session(login)  # the old session belongs to the old steps
    return login, created


def describe(login: Login) -> dict:
    """What the API tells about a sign-in. Never the secret values."""
    return {
        "name": login.name,
        "url": login.url,
        "steps": login.steps,
        "usedBy": list(login.apis.values_list("name", flat=True)),
        "lastOkAt": timezone.localtime(login.last_ok_at).isoformat() if login.last_ok_at else None,
        "lastError": login.last_error or None,
        "hasSession": session_path(login).exists(),
    }


# ── The stored browser session ──────────────────────────────────────────────


def session_path(login: Login) -> Path:
    return Path(settings.SESSIONS_DIR) / f"{login.name}.json"


def forget_session(login: Login) -> None:
    try:
        session_path(login).unlink(missing_ok=True)
    except OSError as error:
        log.warning("sign-in %s: could not remove the stored session: %s", login.name, error)


def keep_session(context, login: Login) -> None:
    """Save the context's cookies and local storage for the next crawl."""
    path = session_path(login)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = path.with_name(f"{path.name}.{os.getpid()}.part")
        partial.write_text(json.dumps(context.storage_state()), encoding="utf-8")
        try:
            partial.chmod(0o600)
        except OSError:
            pass
        partial.replace(path)  # in one step, so another worker never reads half a file
    except (OSError, BrowserError) as error:
        log.warning("sign-in %s: could not store the session: %s", login.name, error)


def context_options(login: Login | None) -> dict:
    """Options for browser.new_context(): start from the stored session if there is one."""
    if login is not None and session_path(login).exists():
        return {"storage_state": str(session_path(login))}
    return {}


# ── Signing in ──────────────────────────────────────────────────────────────


def same_page(a: str, b: str) -> bool:
    left, right = urlsplit(a), urlsplit(b)
    return (left.hostname, left.path.rstrip("/")) == (right.hostname, right.path.rstrip("/"))


def looks_signed_out(page, login: Login) -> bool:
    """Did the site send us to its sign-in page, or put a sign-in form in front of us?"""
    try:
        return same_page(page.url, login.url) or bool(page.evaluate(PASSWORD_FIELD_VISIBLE))
    except BrowserError:
        return False


def _after_action(page) -> None:
    """Let a click or Enter do its work: a page load, a redirect, a script."""
    for state, timeout in (("domcontentloaded", 8_000), ("networkidle", 5_000)):
        try:
            page.wait_for_load_state(state, timeout=timeout)
        except BrowserTimeout:
            pass
    page.wait_for_timeout(300)


def sign_in(context, login: Login) -> None:
    """Replay the recorded steps in `context`, then store the session. Raises LoginError."""
    try:
        _sign_in(context, login)
    except LoginError as error:
        _record(login, str(error))
        raise
    except BrowserTimeout as error:
        _record(login, "The sign-in page took too long.")
        raise LoginError(login.last_error) from error
    except BrowserError as error:
        _record(login, f"The browser could not sign in: {(str(error).strip().splitlines() or ['unknown error'])[0][:200]}")
        raise LoginError(login.last_error) from error
    _record(login, "")
    keep_session(context, login)
    log.info("sign-in %s: signed in", login.name)


def _record(login: Login, error: str) -> None:
    login.last_error = error
    if not error:
        login.last_ok_at = timezone.now()
    login.save(update_fields=["last_error", "last_ok_at", "updated_at"])


def _sign_in(context, login: Login) -> None:
    values = unseal(login.secrets)
    page = context.new_page()
    try:
        response = page.goto(login.url, wait_until="domcontentloaded", timeout=30_000)
        if response is not None and response.status >= 400:
            raise LoginError(f"The sign-in page answered with error {response.status}.")

        for index, step in enumerate(login.steps):
            selector = step["selector"]
            try:
                page.wait_for_function(ELEMENT_READY, arg=selector, timeout=STEP_WAIT_MS)
            except BrowserTimeout as error:
                raise LoginError(
                    f'Sign-in step {index + 1}: nothing on the page matches "{selector}". '
                    "The sign-in page may have changed; record the sign-in again."
                ) from error
            element = page.evaluate_handle("s => document.querySelector(s)", selector).as_element()
            if element is None:
                raise LoginError(f'Sign-in step {index + 1}: "{selector}" disappeared from the page.')
            if step["action"] == "fill":
                element.fill(values.get(str(index), "") if step.get("secret") else step.get("value", ""))
            elif step["action"] == "click":
                element.click()
                _after_action(page)
            else:
                element.press(step["key"])
                _after_action(page)

        _after_action(page)
        if page.evaluate(PASSWORD_FIELD_VISIBLE):
            raise LoginError(
                "The site still shows its sign-in form after the steps ran. The user name or password may be "
                "wrong, or the site asks for something extra (a code, a captcha)."
            )
    finally:
        page.close()


def test(login: Login, browser) -> None:
    """Sign in from scratch, to see whether the recorded steps work. Raises LoginError."""
    forget_session(login)
    context = browser.new_context(viewport={"width": 1366, "height": 900})
    try:
        sign_in(context, login)
    finally:
        context.close()
