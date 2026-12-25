"""The web console: a page for people. Sign in with the API key."""

from __future__ import annotations

import time

from django.conf import settings
from django.contrib import messages
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_POST

from . import derived_views, events, jobs, logins, output, services
from .auth import in_console, key_ok
from .models import Api, Derived, Download, Job, Login


def home(request):
    if not in_console(request):
        return render(request, "apis/login.html")

    base = request.build_absolute_uri("/").rstrip("/")
    cards = []
    for api in Api.objects.select_related("login"):
        latest = api.latest
        cards.append(
            {
                "api": api,
                "latest": latest,
                "sample": output.rows_of(api)[:5],
                "schedule_text": services.describe_schedule(api),
                "field_names": ", ".join(field["name"] for field in (api.extra_fields or [])),
                "parts": ", ".join(f"{name} (default {value or 'empty'})" for name, value in (api.params or {}).items()),
                "first_part": next(iter(api.params or {}), ""),
                "files": api.downloads.filter(status=Download.Status.OK).count() if api.download else 0,
                "failed_files": api.downloads.filter(status=Download.Status.FAILED).count() if api.download else 0,
                "json_url": f"{base}/data/{api.name}.json",
                "csv_url": f"{base}/data/{api.name}.csv",
                "rss_url": f"{base}/data/{api.name}.rss",
            }
        )
    busy = (
        any(card["api"].state in ("running", "queued") for card in cards)
        or Job.objects.filter(status__in=jobs.OPEN).exists()
    )
    derived = [
        {"item": item, "json_url": f"{base}/data/derived/{item.name}.json", "csv_url": f"{base}/data/derived/{item.name}.csv"}
        for item in Derived.objects.all()
    ]
    return render(
        request,
        "apis/console.html",
        {
            "cards": cards,
            "busy": busy,
            "base": base,
            "api_key": settings.SITEJANITOR_API_KEY,
            "flow_key": settings.SITEJANITOR_FLOW_KEY,
            "adaptive_max": settings.SITEJANITOR_ADAPTIVE_MAX_FACTOR,
            "watch_minutes": max(1, settings.SITEJANITOR_WATCH_SECONDS // 60),
            "logins": [
                {
                    "login": login,
                    "used_by": ", ".join(login.apis.values_list("name", flat=True)),
                    "testing": Job.objects.filter(kind=Job.Kind.LOGIN, login=login, status__in=jobs.OPEN).exists(),
                }
                for login in Login.objects.all()
            ],
            "login_names": list(Login.objects.values_list("name", flat=True)),
            "queue_waiting": Job.objects.filter(status=Job.Status.QUEUED).count(),
            "queue_running": Job.objects.filter(status=Job.Status.RUNNING).count(),
            "recent_jobs": Job.objects.select_related("api", "variant", "login")[:8],
            "derived": derived,
            "events_on": events.enabled(),
            "mqtt_host": settings.SITEJANITOR_MQTT_HOST,
            "mqtt_port": settings.SITEJANITOR_MQTT_PORT,
            "mqtt_prefix": settings.SITEJANITOR_MQTT_PREFIX,
            "now": timezone.localtime(),
            "time_zone": settings.TIME_ZONE,
            "downloads_dir": settings.DOWNLOADS_DIR,
            "results_dir": settings.RESULTS_DIR,
        },
    )


@require_POST
def login(request):
    if key_ok(request.POST.get("key", "").strip()):
        request.session.cycle_key()  # fresh session id on sign-in
        request.session["console"] = True
    else:
        time.sleep(1)  # slows down guessing
        messages.error(request, "That key is not right.")
    return redirect("console")


@require_POST
def logout(request):
    request.session.flush()
    return redirect("console")


@require_POST
def act(request, name: str, action: str):
    """The buttons on each API card. Django checks the CSRF token on these."""
    if not in_console(request):
        return redirect("console")
    api = get_object_or_404(Api, name=name)
    try:
        if action == "run":
            services.request_run(api)
            messages.success(request, f"{name}: crawl requested.")
        elif action == "pause":
            services.set_enabled(api, False)
        elif action == "resume":
            services.set_enabled(api, True)
        elif action == "schedule":
            services.set_schedule(api, request.POST.get("schedule", ""))
            messages.success(request, f"{name}: schedule saved.")
        elif action == "options":
            services.set_options(
                api,
                {
                    "adaptive": request.POST.get("adaptive") == "on",
                    "changeCheck": request.POST.get("change_check") == "on",
                    "watch": request.POST.get("watch", "").strip(),
                    "login": request.POST.get("login", ""),
                },
            )
            messages.success(request, f"{name}: options saved.")
        elif action == "replay":
            if not events.enabled():
                messages.error(request, "Events are switched off: no MQTT broker is configured.")
            elif api.latest is None:
                messages.error(request, f"{name}: there is no result yet to send again.")
            elif events.replay(api):
                messages.success(request, f"{name}: latest result sent to flows again.")
            else:
                messages.error(request, f"{name}: the MQTT broker did not take the messages. See the server log.")
        elif action == "delete":
            api.delete()
            messages.success(request, f"{name} deleted. Files it downloaded were left in place.")
    except services.RecipeError as problem:
        messages.error(request, f"{name}: {problem}")
    return redirect("console")


@require_POST
def delete_derived(request, name: str):
    if not in_console(request):
        return redirect("console")
    derived_views.remove(get_object_or_404(Derived, name=name))
    messages.success(request, f"Derived dataset {name} deleted.")
    return redirect("console")


@require_POST
def act_on_login(request, name: str, action: str):
    """The buttons next to each sign-in."""
    if not in_console(request):
        return redirect("console")
    login = get_object_or_404(Login, name=name)
    if action == "test":
        jobs.enqueue(login=login, reason="test")
        messages.success(request, f"Sign-in {name}: trying it now.")
    elif action == "delete":
        logins.forget_session(login)
        login.delete()
        messages.success(request, f"Sign-in {name} deleted. APIs that used it now read their page signed out.")
    return redirect("console")
