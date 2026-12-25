"""Running one API from start to finish, and recording how it went."""

from __future__ import annotations

import logging
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from . import events, logins, output, watch
from .crawl import Crawl, CrawlError, NothingMatched, SignedOut, crawl
from .downloads import download_new
from .models import Api, Result, Variant
from .services import next_run, resolve_url

log = logging.getLogger("sitejanitor")

VIEWPORT = {"width": 1366, "height": 900}


def run(api: Api, browser) -> bool:
    """
    Crawl `api` with the given browser. On success store a new Result; on
    failure keep the old results (they stay served, marked as stale) and
    record the reason. Returns True on success.

    A scheduled run of an API with the change check on first asks the site
    whether the page changed, and skips the crawl when it did not.
    """
    forced = api.forced
    # Through the database, not the object: the API may be edited while we work.
    Api.objects.filter(pk=api.pk).update(running=True, forced=False)
    api.running, api.forced = True, False

    validators = None
    if not forced and _may_skip(api):
        changed, validators = watch.look(api)
        if not changed:
            log.info("%s: page unchanged, crawl skipped", api.name)
            api.skipped_runs += 1
            api.unchanged_runs += 1
            _finish(api, ["skipped_runs", "unchanged_runs"])
            return True

    context = browser.new_context(viewport=VIEWPORT, **logins.context_options(api.login))
    try:
        found = _read(context, api, resolve_url(api))
        previous = api.latest
        known_before = {events.identity(row) for row in previous.rows} if previous else None
        unchanged = previous is not None and previous.rows == found.rows
        Result.objects.create(api=api, rows=found.rows, row_count=len(found.rows), pages=found.pages)
        api.last_ok_at = api.last_crawl_at = timezone.now()
        api.last_error = ""
        api.unchanged_runs = api.unchanged_runs + 1 if unchanged else 0
        log.info("%s: %d rows from %d page(s)", api.name, len(found.rows), found.pages)

        if api.download:
            saved = download_new(api, found.rows, context)
            log.info("%s: %d new file(s) downloaded", api.name, saved)

        if api.change_check and api.login_id is None:
            # Remember what the page looks like now, for the next check.
            if validators is None:
                _, validators = watch.look(api)
            if validators is not None:
                validators.store(api)

        _prune(api)
        _write_files(api)
        events.publish_result(api, known_before)
        ok = True
    except CrawlError as error:
        api.last_error = str(error)
        log.warning("%s failed: %s", api.name, error)
        events.publish_error(api)
        ok = False
    except Exception as error:  # a bug or an outage must not stop the worker
        api.last_error = f"Unexpected error: {error}"[:500]
        log.exception("%s failed unexpectedly", api.name)
        events.publish_error(api)
        ok = False
    finally:
        _close(context)

    _finish(
        api,
        ["last_ok_at", "last_crawl_at", "last_error", "unchanged_runs", "check_etag", "check_modified", "check_hash"],
    )
    return ok


def run_variant(variant: Variant, browser) -> bool:
    """
    Crawl an API with other values for the changing parts of its address.
    The result is cached on the variant; the API's own result, its files,
    downloads and events are left alone.
    """
    api = variant.api
    context = browser.new_context(viewport=VIEWPORT, **logins.context_options(api.login))
    try:
        found = _read(context, api, resolve_url(api, variant.params))
        Result.objects.create(api=api, variant=variant, rows=found.rows, row_count=len(found.rows), pages=found.pages)
        variant.last_error = ""
        newest = list(variant.results.order_by("-fetched_at").values_list("pk", flat=True)[:2])
        variant.results.exclude(pk__in=newest).delete()
        log.info("%s %s: %d rows", api.name, variant.params, len(found.rows))
        ok = True
    except CrawlError as error:
        variant.last_error = str(error)
        log.warning("%s %s failed: %s", api.name, variant.params, error)
        ok = False
    except Exception as error:
        variant.last_error = f"Unexpected error: {error}"[:500]
        log.exception("%s %s failed unexpectedly", api.name, variant.params)
        ok = False
    finally:
        _close(context)
    variant.last_run_at = timezone.now()
    Variant.objects.filter(pk=variant.pk).update(last_run_at=variant.last_run_at, last_error=variant.last_error)
    return ok


# ── helpers ─────────────────────────────────────────────────────────────────


def _read(context, api: Api, url: str) -> Crawl:
    """Read the page, signing in first (or again) when the API needs it."""
    login = api.login
    if login is None:
        return crawl(context, api, url)

    def signed_out(page) -> bool:
        return logins.looks_signed_out(page, login)

    still = "Signed in, but the site still asks to sign in before showing this page."
    just_signed_in = False
    if not logins.session_path(login).exists():
        logins.sign_in(context, login)
        just_signed_in = True
    try:
        found = crawl(context, api, url, signed_out)
    except (SignedOut, NothingMatched) as problem:
        if just_signed_in:
            if isinstance(problem, SignedOut):
                raise CrawlError(still) from problem
            raise
        # The stored session has probably expired: sign in again and retry once.
        log.info("%s: the session of sign-in %s no longer works, signing in again", api.name, login.name)
        logins.sign_in(context, login)
        try:
            found = crawl(context, api, url, signed_out)
        except SignedOut as again:
            raise CrawlError(still) from again
    logins.keep_session(context, login)
    return found


def _may_skip(api: Api) -> bool:
    """Is this a run where "the page did not change" is a reason not to crawl?"""
    if not api.change_check or api.login_id is not None or api.last_error:
        return False
    if api.last_crawl_at is None or not (api.check_etag or api.check_modified or api.check_hash):
        return False
    # Even an unchanged page is read in full now and then.
    return timezone.now() - api.last_crawl_at < timedelta(hours=settings.SITEJANITOR_MAX_SKIP_HOURS)


def _finish(api: Api, changed: list[str]) -> None:
    """Record the end of a run, without overwriting what happened meanwhile."""
    api.running = False
    api.last_run_at = timezone.now()
    values = {name: getattr(api, name) for name in ["running", "last_run_at", *changed]}
    # If a new run was asked for while this one was going (a changed recipe,
    # "run now"), keep that request instead of the schedule's next time.
    if not Api.objects.filter(pk=api.pk, forced=True).exists():
        api.next_run_at = next_run(api, after=api.last_run_at)
        values["next_run_at"] = api.next_run_at
    Api.objects.filter(pk=api.pk).update(**values)


def _close(context) -> None:
    try:
        context.close()
    except Exception:
        pass


def _prune(api: Api) -> None:
    """Keep only the newest few results per API."""
    own = api.results.filter(variant__isnull=True)
    keep = list(own.order_by("-fetched_at").values_list("pk", flat=True)[: settings.SITEJANITOR_KEEP_RESULTS])
    own.exclude(pk__in=keep).delete()


def _write_files(api: Api) -> None:
    """Also leave the latest result on disk, so it can be read without the API."""
    folder = Path(settings.RESULTS_DIR)
    try:
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{api.name}.json").write_text(output.as_json(api), encoding="utf-8")
        (folder / f"{api.name}.csv").write_text(output.as_csv(api), encoding="utf-8", newline="")
    except OSError as error:
        log.warning("%s: could not write result files: %s", api.name, error)
