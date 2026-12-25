"""
The management API (used by the add-on and by your own scripts) and the data
endpoints (what your programs read).

    GET    /api/health                 is this a SiteJanitor server?   (no key)
    GET    /api/schedule?text=...      how would this schedule be read?
    GET    /api/apis                   list
    GET    /api/apis/<name>            details
    PUT    /api/apis/<name>            create or replace from a recipe
    PATCH  /api/apis/<name>            change schedule / enabled / pageLimit /
                                       adaptive / changeCheck / watch / login
    DELETE /api/apis/<name>            remove
    POST   /api/apis/<name>/run        crawl now
    POST   /api/apis/<name>/replay     send the latest result over MQTT again
    GET    /api/jobs                   the queue: waiting, running, recent
    GET    /data/<name>.json|csv|rss   latest rows
             ?maxAge=seconds           refresh in the background when older
             ?<part>=value             read with another value for a changing
                                       part of the address (see data())

    GET    /api/logins                 sign-ins               (admin key only)
    PUT    /api/logins/<name>          create or replace
    DELETE /api/logins/<name>          remove
    POST   /api/logins/<name>/test     try the recorded steps now

The flow key (for Node-RED) may use every GET above except the sign-ins, and
nothing else here. Derived datasets, which flows write, are in derived_views.py.
"""

from __future__ import annotations

import hashlib
import json
import time

from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from . import events, jobs, logins, output, services
from .auth import admin_key_required, api_key_or_console, api_key_required
from .models import Api, Job, Login, Variant

VERSION = "0.2.0"

# How long a read with other values waits for its first crawl, in seconds.
DEFAULT_WAIT = 20
MAX_WAIT = 50


def error(message: str, status: int = 400) -> JsonResponse:
    return JsonResponse({"error": message}, status=status)


def iso(moment) -> str | None:
    """A time in the server's time zone, so "every day at 08:00" reads as 08:00."""
    return timezone.localtime(moment).isoformat() if moment else None


def endpoints(request, api: Api) -> dict:
    return {fmt: request.build_absolute_uri(f"/data/{api.name}.{fmt}") for fmt in output.FORMATS}


def describe(request, api: Api) -> dict:
    latest = api.latest
    return {
        "name": api.name,
        "url": api.url,
        "params": api.params or {},
        "selector": api.selector,
        "fields": api.extra_fields or [],
        "filter": {"keep": api.keep, "drop": api.drop, "regex": api.regex, "dedupe": api.dedupe},
        "paging": {"mode": api.paging, "nextSelector": api.next_selector},
        "pageLimit": api.page_limit,
        "download": api.download,
        "login": api.login.name if api.login else None,
        "schedule": api.schedule,
        "scheduleDescription": services.describe_schedule(api),
        "adaptive": api.adaptive,
        "changeCheck": api.change_check,
        "skippedRuns": api.skipped_runs,
        "watch": api.watch_url or None,
        "enabled": api.enabled,
        "state": api.state,
        "nextRunAt": iso(api.next_run_at),
        "lastRunAt": iso(api.last_run_at),
        "lastOkAt": iso(api.last_ok_at),
        "lastError": api.last_error or None,
        "rowCount": latest.row_count if latest else None,
        "endpoints": endpoints(request, api),
    }


@require_GET
def health(request):
    return JsonResponse({"app": "SiteJanitor", "version": VERSION})


@api_key_required
@require_GET
def schedule_preview(request):
    try:
        schedule = services.check_schedule(request.GET.get("text", ""))
    except services.RecipeError as problem:
        return error(str(problem))
    upcoming = schedule.next_after(timezone.localtime())
    return JsonResponse(
        {"description": schedule.describe(), "nextRunAt": iso(upcoming), "kind": schedule.kind}
    )


@api_key_required
@require_GET
def api_list(request):
    return JsonResponse({"apis": [describe(request, api) for api in Api.objects.select_related("login")]})


@api_key_required
@require_http_methods(["GET", "PUT", "PATCH", "DELETE"])
def api_detail(request, name: str):
    if request.method == "PUT":
        try:
            api, created = services.save_recipe(name, _body(request))
        except services.RecipeError as problem:
            return error(str(problem))
        return JsonResponse(describe(request, api), status=201 if created else 200)

    api = get_object_or_404(Api, name=name)

    if request.method == "DELETE":
        api.delete()
        return JsonResponse({"deleted": name})

    if request.method == "PATCH":
        try:
            changes = _body(request)
            if "schedule" in changes:
                services.set_schedule(api, changes["schedule"] if isinstance(changes["schedule"], str) else "?")
            if "enabled" in changes:
                services.set_enabled(api, changes["enabled"] is True)
            if "pageLimit" in changes:
                services.set_page_limit(api, changes["pageLimit"])
            if any(option in changes for option in ("adaptive", "changeCheck", "watch", "login")):
                services.set_options(api, changes)
        except services.RecipeError as problem:
            return error(str(problem))

    return JsonResponse(describe(request, api))


@api_key_required
@require_POST
def api_run(request, name: str):
    api = get_object_or_404(Api, name=name)
    services.request_run(api)
    return JsonResponse(describe(request, api), status=202)


@api_key_required
@require_POST
def api_replay(request, name: str):
    """Send the latest result to MQTT listeners again, without crawling."""
    api = get_object_or_404(Api, name=name)
    if not events.enabled():
        return error("Events are switched off: no MQTT broker is configured (SITEJANITOR_MQTT_HOST).", status=409)
    if api.latest is None:
        return error("There is no result yet to send again.", status=409)
    if not events.replay(api):
        return error("The MQTT broker did not take the messages. The server log has the reason.", status=502)
    return JsonResponse({"replayed": api.name, "rows": api.latest.row_count})


@api_key_required
@require_GET
def job_list(request):
    """The queue, newest first: what is waiting, what is running, what finished lately."""
    recent = Job.objects.select_related("api", "variant", "login")[:50]
    return JsonResponse(
        {
            "waiting": Job.objects.filter(status=Job.Status.QUEUED).count(),
            "running": Job.objects.filter(status=Job.Status.RUNNING).count(),
            "jobs": [
                {
                    "id": job.pk,
                    "kind": job.kind,
                    "target": job.target,
                    "reason": job.reason,
                    "status": job.status,
                    "worker": job.worker or None,
                    "detail": job.detail or None,
                    "createdAt": iso(job.created_at),
                    "startedAt": iso(job.started_at),
                    "finishedAt": iso(job.finished_at),
                }
                for job in recent
            ],
        }
    )


# ── Data ────────────────────────────────────────────────────────────────────


@api_key_or_console
@require_GET
def data(request, name: str, fmt: str):
    api = get_object_or_404(Api, name=name)

    # Changing parts of the address: /data/search.json?q=tents reads the page
    # with "tents" in place of {q}. Values that equal the defaults are simply
    # the API's own result.
    values = {part: request.GET[part] for part in (api.params or {}) if part in request.GET}
    if values and {**api.params, **values} != api.params:
        return _data_with_values(request, api, {**api.params, **values}, fmt)

    latest = api.latest

    # "On read, when the data is too old": ask for a fresh crawl in the
    # background and answer straight away with what we have.
    # At most one such crawl per minute per API, so a flow that reads on every
    # result cannot make the server crawl in a loop.
    max_age = request.GET.get("maxAge", "")
    if max_age.isdigit() and api.state not in ("running", "queued") and not _recently(api.last_run_at):
        if latest is None or (timezone.now() - latest.fetched_at).total_seconds() > int(max_age):
            services.request_run(api)

    if latest is None:
        return error(api.last_error or "No data yet. The first crawl has not finished.", status=503)
    return _rows(api, None, fmt)


def _data_with_values(request, api: Api, values: dict, fmt: str):
    if any(len(value) > 300 for value in values.values()):
        return error("A value for a changing part of the address can be 300 characters at most.")
    key = hashlib.sha1(json.dumps(values, sort_keys=True).encode("utf-8")).hexdigest()
    variant = Variant.objects.filter(api=api, key=key).first()
    if variant is None:
        _make_room(api)
        variant, _ = Variant.objects.get_or_create(api=api, key=key, defaults={"params": values})
    Variant.objects.filter(pk=variant.pk).update(last_used_at=timezone.now())

    latest = variant.latest
    max_age = request.GET.get("maxAge", "")
    limit = int(max_age) if max_age.isdigit() else settings.SITEJANITOR_VARIANT_MAX_AGE
    too_old = latest is None or (timezone.now() - latest.fetched_at).total_seconds() > limit
    if too_old and not _recently(variant.last_run_at):
        if jobs.open_reads(api) >= jobs.MAX_OPEN_READS_PER_API:
            if latest is None:
                return error("Too many reads of this API are waiting already. Try again in a moment.", status=429)
        else:
            jobs.enqueue(api=api, variant=variant, reason="read")

    if latest is None:
        # First read with these values: wait a little for the crawl.
        wait = request.GET.get("wait", "")
        deadline = time.monotonic() + (min(int(wait), MAX_WAIT) if wait.isdigit() else DEFAULT_WAIT)
        asked_at = timezone.now()
        while latest is None and time.monotonic() < deadline:
            time.sleep(0.5)
            variant.refresh_from_db()
            latest = variant.latest
            if latest is None and variant.last_error and variant.last_run_at and variant.last_run_at >= asked_at:
                return error(variant.last_error, status=502)
        if latest is None:
            if variant.last_error:
                return error(variant.last_error, status=502)
            response = JsonResponse(
                {"status": "fetching", "detail": "The page is being read with these values. Ask again in a few seconds."},
                status=202,
            )
            response["Retry-After"] = "5"
            return response
    return _rows(api, variant, fmt)


def _make_room(api: Api) -> None:
    """Forget the least recently used value combinations beyond the limit."""
    keep = settings.SITEJANITOR_MAX_VARIANTS - 1
    old = list(api.variants.order_by("-last_used_at").values_list("pk", flat=True)[keep:])
    if old:
        Variant.objects.filter(pk__in=old).delete()


def _rows(api: Api, variant: Variant | None, fmt: str) -> HttpResponse:
    render, content_type = output.FORMATS[fmt]
    response = HttpResponse(render(api, variant), content_type=content_type)
    response["Cache-Control"] = "no-store"
    failing = variant.last_error if variant is not None else api.last_error
    response["X-SiteJanitor-Stale"] = "1" if failing else "0"
    return response


def _recently(moment) -> bool:
    if moment is None:
        return False
    return (timezone.now() - moment).total_seconds() < settings.SITEJANITOR_MIN_REFRESH_SECONDS


# ── Sign-ins ────────────────────────────────────────────────────────────────


@admin_key_required
@require_GET
def login_list(request):
    return JsonResponse({"logins": [logins.describe(login) for login in Login.objects.all()]})


@admin_key_required
@require_http_methods(["GET", "PUT", "DELETE"])
def login_detail(request, name: str):
    if request.method == "PUT":
        try:
            login, created = logins.save_login(name, _body(request))
        except services.RecipeError as problem:
            return error(str(problem))
        jobs.enqueue(login=login, reason="test")  # try it straight away
        return JsonResponse(logins.describe(login), status=201 if created else 200)

    login = get_object_or_404(Login, name=name)
    if request.method == "DELETE":
        logins.forget_session(login)
        login.delete()
        return JsonResponse({"deleted": name})
    return JsonResponse({**logins.describe(login), "testing": _testing(login)})


@admin_key_required
@require_POST
def login_test(request, name: str):
    login = get_object_or_404(Login, name=name)
    jobs.enqueue(login=login, reason="test")
    return JsonResponse({**logins.describe(login), "testing": True}, status=202)


def _testing(login: Login) -> bool:
    return Job.objects.filter(kind=Job.Kind.LOGIN, login=login, status__in=jobs.OPEN).exists()


def _body(request) -> dict:
    try:
        parsed = json.loads(request.body or b"{}")
    except (ValueError, UnicodeDecodeError) as problem:
        raise services.RecipeError("The request body is not valid JSON.") from problem
    if not isinstance(parsed, dict):
        raise services.RecipeError("The request body must be a JSON object.")
    return parsed
