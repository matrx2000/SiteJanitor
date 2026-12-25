"""
Cheap looks at a site, without starting the browser.

Two triggers build on this:

  change check   Before a scheduled crawl, ask the site whether the page
                 changed since last time. If not, the crawl is skipped.
  watched feed   Look at an RSS/Atom feed or a sitemap every few minutes and
                 crawl when it lists something new.

Both are plain HTTP requests: no scripts run, no cookies are sent.
"""

from __future__ import annotations

import hashlib
import logging
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
from urllib.parse import urlsplit

from django.utils import timezone

from .downloads import _HttpOnlyRedirects
from .models import Api
from .services import resolve_url

log = logging.getLogger("sitejanitor")

TIMEOUT_SECONDS = 20
MAX_BYTES = 5 * 1024 * 1024
USER_AGENT = "Mozilla/5.0 (compatible; SiteJanitor)"

# What identifies the entries of a feed or sitemap: their addresses and dates.
ENTRY = re.compile(
    rb"<(loc|link|guid|id|lastmod|pubDate|updated)\b[^>]*>\s*(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?\s*</\1\s*>",
    re.IGNORECASE | re.DOTALL,
)
ATOM_LINK = re.compile(rb"<link\b[^>]*\bhref=[\"']([^\"']+)[\"']", re.IGNORECASE)


class Unreachable(Exception):
    """The cheap look failed. Never fatal: the caller falls back to a full crawl or tries later."""


@dataclass
class Answer:
    status: int
    etag: str = ""
    modified: str = ""
    body: bytes = b""


def fetch(url: str, headers: dict[str, str] | None = None) -> Answer:
    """GET an address. A 304 ("not modified") is an answer, not an error."""
    if urlsplit(url).scheme not in ("http", "https"):
        raise Unreachable("Not a web address")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*", **(headers or {})})
    opener = urllib.request.build_opener(_HttpOnlyRedirects)
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read(MAX_BYTES + 1)
            if len(body) > MAX_BYTES:
                raise Unreachable("The answer is too large")
            return Answer(
                status=response.status,
                etag=(response.headers.get("ETag") or "")[:300],
                modified=(response.headers.get("Last-Modified") or "")[:100],
                body=body,
            )
    except urllib.error.HTTPError as error:
        if error.code == 304:
            return Answer(status=304)
        raise Unreachable(f"The site answered with error {error.code}") from error
    except (OSError, ValueError) as error:
        raise Unreachable(str(error)[:200]) from error


# ── Change check ────────────────────────────────────────────────────────────


@dataclass
class Validators:
    """What we remember about a page to recognise it next time."""

    etag: str = ""
    modified: str = ""
    hash: str = ""

    def store(self, api: Api) -> None:
        api.check_etag, api.check_modified, api.check_hash = self.etag, self.modified, self.hash


def look(api: Api) -> tuple[bool, Validators | None]:
    """
    Has the API's page changed since the validators stored on it?

    Returns (changed, validators to store after a successful crawl). When the
    site cannot be asked, the answer is "changed", so the crawl goes ahead.
    """
    known = Validators(api.check_etag, api.check_modified, api.check_hash)
    headers = {}
    if known.etag:
        headers["If-None-Match"] = known.etag
    if known.modified:
        headers["If-Modified-Since"] = known.modified
    try:
        answer = fetch(resolve_url(api), headers)
    except Unreachable as problem:
        log.info("%s: change check not possible (%s); crawling", api.name, problem)
        return True, None

    if answer.status == 304:
        return False, known
    fresh = Validators(answer.etag, answer.modified, hashlib.sha256(answer.body).hexdigest())
    unchanged = bool(known.hash) and fresh.hash == known.hash
    return not unchanged, fresh


# ── Watched feed or sitemap ─────────────────────────────────────────────────


def feed_signature(body: bytes) -> str:
    """A fingerprint of what a feed or sitemap lists. Order does not matter."""
    entries = {b"=".join((tag.lower(), value.strip())) for tag, value in ENTRY.findall(body)}
    entries.update(b"href=" + href for href in ATOM_LINK.findall(body))
    material = b"\n".join(sorted(entries)) if entries else body
    return hashlib.sha256(material).hexdigest()


def feed_changed(api: Api) -> bool:
    """
    Look at the API's feed. True when it lists something it did not list at
    the previous look. The first look only remembers what is there.
    """
    api.watch_checked_at = timezone.now()
    try:
        signature = feed_signature(fetch(api.watch_url).body)
    except Unreachable as problem:
        log.info("%s: could not read the watched feed: %s", api.name, problem)
        api.save(update_fields=["watch_checked_at"])
        return False
    changed = bool(api.watch_signature) and signature != api.watch_signature
    api.watch_signature = signature
    api.save(update_fields=["watch_checked_at", "watch_signature"])
    return changed
