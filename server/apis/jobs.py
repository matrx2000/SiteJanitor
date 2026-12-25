"""
The queue between the scheduler and the workers.

    scheduler   every few seconds: puts a job in the queue for every API that
                is due, looks at watched feeds, and cleans up after workers
                that died.                                   (tick)
    worker      takes the oldest waiting job and runs it.    (claim, work)

The queue is the Job table. A worker takes a job by flipping its status from
"queued" to "running" in a single UPDATE; the database lets only one worker
succeed, so any number of workers can run side by side.

`python manage.py runworker` does both parts in one process (handy on a small
machine or while developing). In Docker they are separate containers:
`runscheduler` once, `runworker --no-scheduler` as many times as you like.
"""

from __future__ import annotations

import logging
import os
import socket
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from . import logins, runner, services, watch
from .models import Api, Job, Login, Variant

log = logging.getLogger("sitejanitor")

OPEN = (Job.Status.QUEUED, Job.Status.RUNNING)
KEEP_FINISHED_DAYS = 7
MAX_OPEN_READS_PER_API = 5


def worker_name() -> str:
    return f"{socket.gethostname()}-{os.getpid()}"[:100]


# ── Putting jobs in ─────────────────────────────────────────────────────────


def enqueue(*, api: Api | None = None, variant: Variant | None = None, login: Login | None = None, reason: str = "") -> Job:
    """Queue a job, unless the same one is already waiting or running."""
    kind = Job.Kind.LOGIN if api is None else Job.Kind.CRAWL
    same = Job.objects.filter(kind=kind, api=api, variant=variant, status__in=OPEN)
    if kind == Job.Kind.LOGIN:
        same = same.filter(login=login)
    existing = same.first()
    if existing is not None:
        return existing
    return Job.objects.create(kind=kind, api=api, variant=variant, login=login if kind == Job.Kind.LOGIN else None, reason=reason)


def open_reads(api: Api) -> int:
    return Job.objects.filter(api=api, variant__isnull=False, status__in=OPEN).count()


# ── The scheduler's part ────────────────────────────────────────────────────


def tick() -> None:
    """One round of the scheduler."""
    now = timezone.now()
    _recover(now)
    _look_at_feeds(now)  # first, so that what a feed triggers is queued in this same round
    _queue_due(timezone.now())
    Job.objects.exclude(status__in=OPEN).filter(finished_at__lt=now - timedelta(days=KEEP_FINISHED_DAYS)).delete()


def _queue_due(now) -> None:
    busy = set(
        Job.objects.filter(kind=Job.Kind.CRAWL, variant__isnull=True, status__in=OPEN).values_list("api_id", flat=True)
    )
    for api in Api.objects.filter(next_run_at__lte=now).exclude(pk__in=busy).order_by("next_run_at"):
        enqueue(api=api, reason="request" if api.forced else "schedule")


def _look_at_feeds(now) -> None:
    due = now - timedelta(seconds=settings.SITEJANITOR_WATCH_SECONDS)
    watched = Api.objects.filter(enabled=True).exclude(watch_url="")
    for api in watched.filter(watch_checked_at__isnull=True) | watched.filter(watch_checked_at__lte=due):
        if watch.feed_changed(api):
            log.info("%s: its feed lists something new, crawling", api.name)
            services.request_run(api)


def _recover(now) -> None:
    """Jobs whose worker died mid-run would otherwise block their API for good."""
    limit = now - timedelta(seconds=settings.SITEJANITOR_JOB_TIMEOUT_SECONDS)
    for job in Job.objects.filter(status=Job.Status.RUNNING, started_at__lt=limit):
        _abandon(job, now)


def _abandon(job: Job, now) -> None:
    message = "The worker stopped before this finished."
    Job.objects.filter(pk=job.pk).update(status=Job.Status.FAILED, finished_at=now, detail=message)
    if job.kind == Job.Kind.CRAWL and job.api and job.variant is None:
        api = job.api
        api.running, api.last_error = False, "The crawl was interrupted. It will be tried again."
        if not api.forced:
            api.next_run_at = services.next_run(api, after=now)
        api.save(update_fields=["running", "last_error", "next_run_at"])
    log.warning("Job %s (%s) was abandoned by its worker", job.pk, job.target)


def recover_all() -> None:
    """At the start of the only worker there is: whatever was running was cut off by a restart."""
    now = timezone.now()
    for job in Job.objects.filter(status=Job.Status.RUNNING):
        _abandon(job, now)
    Api.objects.filter(running=True).update(running=False)


# ── The worker's part ───────────────────────────────────────────────────────


def claim(name: str | None = None) -> Job | None:
    """Take the oldest waiting job. None when the queue is empty."""
    name = name or worker_name()
    for job in Job.objects.filter(status=Job.Status.QUEUED).order_by("id")[:10]:
        taken = Job.objects.filter(pk=job.pk, status=Job.Status.QUEUED).update(
            status=Job.Status.RUNNING, started_at=timezone.now(), worker=name
        )
        if taken:  # 0 means another worker was faster
            return Job.objects.select_related("api", "variant", "login").get(pk=job.pk)
    return None


def work(job: Job, browser) -> bool:
    """Run a claimed job and record how it went."""
    detail = ""
    try:
        if job.kind == Job.Kind.LOGIN:
            ok = _test_login(job.login, browser)
            detail = job.login.last_error if job.login else ""
        elif job.variant is not None:
            ok = runner.run_variant(job.variant, browser)
            detail = job.variant.last_error
        else:
            ok = runner.run(job.api, browser)
            detail = job.api.last_error
    except Exception as error:  # a bug must not take the worker down
        log.exception("Job %s failed unexpectedly", job.pk)
        ok, detail = False, f"Unexpected error: {error}"
    Job.objects.filter(pk=job.pk).update(
        status=Job.Status.DONE if ok else Job.Status.FAILED, finished_at=timezone.now(), detail=(detail or "")[:300]
    )
    return ok


def _test_login(login: Login | None, browser) -> bool:
    if login is None:
        return False
    try:
        logins.test(login, browser)
        return True
    except logins.LoginError as error:
        log.warning("sign-in %s failed: %s", login.name, error)
        return False
