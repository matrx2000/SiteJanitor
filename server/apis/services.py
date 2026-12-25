"""
The things you can do to an API, used by both the management API (add-on,
scripts) and the web console, so the rules live in one place.
"""

from __future__ import annotations

import re
from datetime import timedelta
from urllib.parse import quote, urlsplit

from django.conf import settings
from django.utils import timezone

from . import schedule as schedules
from .models import Api, Login

NAME_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{0,59}$")

# Fields: named values taken from inside each item.
FIELD_NAME = re.compile(r"^[a-z][a-z0-9_]{0,29}$")
RESERVED_FIELD_NAMES = {"text", "url", "image", "file", "key", "id"}
TAKES = ("text", "link", "image", "html", "attr")
MAX_FIELDS = 20

# Parts of the address that change per call, written {like_this}.
PLACEHOLDER = re.compile(r"\{([a-z][a-z0-9_]{0,29})\}")
RESERVED_PARAM_NAMES = {"key", "maxage", "wait"}


class RecipeError(ValueError):
    """The recipe is not acceptable. The message is shown to the user."""


def _text(payload: dict, key: str, limit: int, default: str = "") -> str:
    value = payload.get(key, default)
    if value is None:
        value = default
    if not isinstance(value, str):
        raise RecipeError(f'"{key}" must be text.')
    value = value.strip()
    if len(value) > limit:
        raise RecipeError(f'"{key}" is too long (limit {limit} characters).')
    return value


def check_name(name: str) -> str:
    if not NAME_PATTERN.match(name or ""):
        raise RecipeError("An API name may only contain lowercase letters, digits and dashes (60 at most).")
    return name


def check_url(url: str, what: str = "The page address") -> str:
    """Only ordinary web addresses: never file:, javascript: and the like."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise RecipeError(f"{what} must start with http:// or https://.")
    return url


def check_page_limit(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= settings.SITEJANITOR_MAX_PAGES:
        raise RecipeError(f"The page limit must be a number from 1 to {settings.SITEJANITOR_MAX_PAGES}.")
    return value


def check_schedule(text: str) -> schedules.Schedule:
    try:
        return schedules.parse(text)
    except schedules.ScheduleError as error:
        raise RecipeError(str(error)) from error


def check_fields(value) -> list[dict]:
    """The named values to take from inside each item."""
    if value in (None, ""):
        return []
    if not isinstance(value, list) or len(value) > MAX_FIELDS:
        raise RecipeError(f'"fields" must be a list of at most {MAX_FIELDS} fields.')
    fields, names = [], set()
    for item in value:
        if not isinstance(item, dict):
            raise RecipeError("Every field must be a JSON object.")
        name = _text(item, "name", 30)
        if not FIELD_NAME.match(name):
            raise RecipeError(
                f'"{name}" is not a usable field name. Use lowercase letters, digits and _ , starting with a letter.'
            )
        if name in RESERVED_FIELD_NAMES:
            raise RecipeError(f'The field name "{name}" is taken by SiteJanitor itself. Choose another.')
        if name in names:
            raise RecipeError(f'There are two fields called "{name}".')
        names.add(name)

        take = item.get("take", "text")
        if take not in TAKES:
            raise RecipeError(f'Field "{name}": "take" must be one of {", ".join(TAKES)}.')
        attr = _text(item, "attr", 100)
        if take == "attr" and not re.fullmatch(r"[A-Za-z_:][A-Za-z0-9_:.-]*", attr):
            raise RecipeError(f'Field "{name}": name the attribute to take.')
        # A regular expression in the browser's dialect; it is checked there, when the page is read.
        pattern = _text(item, "pattern", 300)
        fields.append(
            {
                "name": name,
                "selector": _text(item, "selector", 500),
                "take": take,
                "attr": attr if take == "attr" else "",
                "pattern": pattern,
            }
        )
    return fields


def check_params(url: str, value) -> dict[str, str]:
    """A default for every {placeholder} in the address, and nothing else."""
    names = list(dict.fromkeys(PLACEHOLDER.findall(url)))
    if value in (None, ""):
        value = {}
    if not isinstance(value, dict):
        raise RecipeError('"params" must be a JSON object.')
    params = {}
    for name in names:
        if name.lower() in RESERVED_PARAM_NAMES:
            raise RecipeError(f'A changing part of the address cannot be called "{name}". Choose another name.')
        default = value.get(name)
        if isinstance(default, (int, float)) and not isinstance(default, bool):
            default = str(default)
        if not isinstance(default, str) or len(default) > 300:
            raise RecipeError(f'Give a default value for "{{{name}}}" in "params".')
        params[name] = default
    return params


def resolve_url(api: Api, values: dict[str, str] | None = None) -> str:
    """The address to read: the template with its placeholders filled in."""
    merged = {**(api.params or {}), **(values or {})}
    return PLACEHOLDER.sub(lambda match: quote(str(merged.get(match[1], "")), safe=""), api.url)


def find_login(name) -> Login | None:
    if name in (None, ""):
        return None
    if not isinstance(name, str):
        raise RecipeError('"login" must be the name of a sign-in.')
    login = Login.objects.filter(name=name.strip()).first()
    if login is None:
        raise RecipeError(f'There is no sign-in called "{name}" on this server.')
    return login


def check_watch(url) -> str:
    if url in (None, ""):
        return ""
    if not isinstance(url, str) or len(url) > 2000:
        raise RecipeError('"watch" must be the address of a feed or sitemap.')
    return check_url(url.strip(), "The feed or sitemap address")


def pace(api: Api) -> int:
    """How much slower than its schedule an adaptive API currently runs (1 = not at all)."""
    if not api.adaptive or not api.unchanged_runs:
        return 1
    if schedules.parse(api.schedule).kind != "interval":
        return 1
    return min(2 ** min(api.unchanged_runs, 10), settings.SITEJANITOR_ADAPTIVE_MAX_FACTOR)


def next_run(api: Api, after=None):
    """When the schedule says this API should run next (None = not scheduled)."""
    if not api.enabled:
        return None
    moment = timezone.localtime(after or timezone.now())
    schedule = schedules.parse(api.schedule)
    factor = pace(api)
    if factor > 1:
        # Nothing changed in the last runs: wait longer, up to a limit.
        return moment + timedelta(seconds=schedule.seconds * factor)
    return schedule.next_after(moment)


def describe_schedule(api: Api) -> str:
    schedule = schedules.parse(api.schedule)
    text = schedule.describe()
    factor = pace(api)
    if factor > 1:
        slowed = schedules.Schedule("interval", seconds=schedule.seconds * factor).describe().lower()
        runs = api.unchanged_runs
        text += f", slowed to {slowed} (nothing changed in the last {runs} run{'' if runs == 1 else 's'})"
    return text


def save_recipe(name: str, payload: dict) -> tuple[Api, bool]:
    """Create or replace the API called `name` from a recipe sent by the add-on."""
    check_name(name)
    if not isinstance(payload, dict):
        raise RecipeError("The recipe must be a JSON object.")

    filters = payload.get("filter") or {}
    paging = payload.get("paging") or {}
    if not isinstance(filters, dict) or not isinstance(paging, dict):
        raise RecipeError('"filter" and "paging" must be JSON objects.')

    selector = _text(payload, "selector", 2000)
    if not selector:
        raise RecipeError("The recipe has no selector, so there is nothing to extract.")

    mode = paging.get("mode", "none")
    if mode not in Api.Paging.values:
        raise RecipeError('"paging.mode" must be "none", "next" or "scroll".')
    next_selector = _text(paging, "nextSelector", 2000)
    if mode == Api.Paging.NEXT and not next_selector:
        raise RecipeError('Following a "next" link needs the selector of that link.')

    schedule_text = _text(payload, "schedule", 100)
    check_schedule(schedule_text)

    url = check_url(_text(payload, "url", 2000))

    values = {
        "url": url,
        "params": check_params(url, payload.get("params")),
        "selector": selector,
        "extra_fields": check_fields(payload.get("fields")),
        "login": find_login(payload.get("login")),
        "keep": _text(filters, "keep", 500),
        "drop": _text(filters, "drop", 500),
        "regex": filters.get("regex") is True,
        "dedupe": filters.get("dedupe", True) is not False,
        "paging": mode,
        "next_selector": next_selector if mode == Api.Paging.NEXT else "",
        "page_limit": check_page_limit(payload.get("pageLimit", 1)) if mode != Api.Paging.NONE else 1,
        "download": payload.get("download") is True,
        "schedule": schedule_text,
        "adaptive": payload.get("adaptive") is True,
        "change_check": payload.get("changeCheck") is True,
        "watch_url": check_watch(payload.get("watch")),
        "enabled": True,
        "last_error": "",
        # What we knew about the old recipe no longer applies.
        "unchanged_runs": 0,
        "check_etag": "",
        "check_modified": "",
        "check_hash": "",
        "watch_signature": "",
        "watch_checked_at": None,
        # A new or changed recipe is crawled straight away, in full.
        "next_run_at": timezone.now(),
        "forced": True,
    }
    api, created = Api.objects.update_or_create(name=name, defaults=values)
    if not created:
        api.variants.all().delete()  # they were read with the old recipe
    return api, created


def request_run(api: Api) -> None:
    """Ask for a full crawl of this API as soon as a worker is free."""
    api.next_run_at = timezone.now()
    api.forced = True
    api.save(update_fields=["next_run_at", "forced", "updated_at"])


def set_schedule(api: Api, text: str) -> None:
    text = (text or "").strip()
    if len(text) > 100:
        raise RecipeError("That schedule is too long.")
    check_schedule(text)
    api.schedule = text
    api.unchanged_runs = 0
    api.next_run_at = next_run(api)
    api.save(update_fields=["schedule", "unchanged_runs", "next_run_at", "updated_at"])


def set_enabled(api: Api, enabled: bool) -> None:
    api.enabled = enabled
    api.next_run_at = next_run(api)
    api.save(update_fields=["enabled", "next_run_at", "updated_at"])


def set_page_limit(api: Api, value) -> None:
    api.page_limit = check_page_limit(value)
    api.save(update_fields=["page_limit", "updated_at"])


def set_options(api: Api, changes: dict) -> None:
    """Change how an API is triggered: adaptive, changeCheck, watch, login."""
    updated = ["updated_at"]
    if "adaptive" in changes:
        api.adaptive = changes["adaptive"] is True
        api.unchanged_runs = 0
        updated += ["adaptive", "unchanged_runs"]
    if "changeCheck" in changes:
        api.change_check = changes["changeCheck"] is True
        api.check_etag = api.check_modified = api.check_hash = ""
        updated += ["change_check", "check_etag", "check_modified", "check_hash"]
    if "watch" in changes:
        api.watch_url = check_watch(changes["watch"])
        api.watch_signature, api.watch_checked_at = "", None
        updated += ["watch_url", "watch_signature", "watch_checked_at"]
    if "login" in changes:
        api.login = find_login(changes["login"])
        updated += ["login"]
    if "adaptive" in changes and api.next_run_at and api.next_run_at > timezone.now():
        api.next_run_at = next_run(api, after=api.last_run_at)
        updated += ["next_run_at"]
    api.save(update_fields=updated)
