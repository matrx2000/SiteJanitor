"""
Scheduled link download: fetch the files that an API's rows point to.

Files land in  <downloads folder>/<api name>/  and each address is fetched
once; later runs only fetch what is new.
"""

from __future__ import annotations

import hashlib
import mimetypes
import re
import urllib.error
import urllib.request
from email.message import Message
from pathlib import Path
from urllib.parse import unquote, urlsplit

from django.conf import settings

from .models import Api, Download

CHUNK = 256 * 1024
TIMEOUT_SECONDS = 60


class Skip(Exception):
    """Not something to download (for example, an ordinary web page)."""


class _HttpOnlyRedirects(urllib.request.HTTPRedirectHandler):
    """Follow redirects, but never away from http/https."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(newurl).scheme not in ("http", "https"):
            raise urllib.error.HTTPError(newurl, code, "Redirect to a non-web address refused", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def address_of(row: dict) -> str:
    """What to download for a row: its link, or failing that its image."""
    return row.get("url") or row.get("image") or ""


def url_hash(url: str) -> str:
    return hashlib.sha256(url.encode("utf-8")).hexdigest()


def safe_name(name: str) -> str:
    """A file name that cannot escape its folder or upset any file system."""
    name = re.sub(r"[^A-Za-z0-9._ ()\[\]-]+", "_", name).strip(" .")
    stem, dot, ext = name.rpartition(".")
    if dot and stem:
        name = stem[:140] + "." + ext[:12]
    return name[:160] or "download"


def _file_name(url: str, headers: Message) -> str:
    name = headers.get_filename() or unquote(Path(urlsplit(url).path).name)
    name = safe_name(name)
    if "." not in name:
        name += mimetypes.guess_extension(headers.get_content_type() or "") or ""
    return name


def _free_path(folder: Path, name: str) -> Path:
    """`name` inside `folder`, numbered if a different file already has that name."""
    path = folder / name
    stem, suffix = path.stem, path.suffix
    counter = 2
    while path.exists():
        path = folder / f"{stem}-{counter}{suffix}"
        counter += 1
    return path


def _fetch(url: str, folder: Path, cookies: str, user_agent: str) -> tuple[str, int]:
    """Stream one address into the folder. Returns (file name, size in bytes)."""
    if urlsplit(url).scheme not in ("http", "https"):
        raise Skip("Not a web address")

    request = urllib.request.Request(url, headers={"User-Agent": user_agent, "Accept": "*/*"})
    if cookies:
        request.add_header("Cookie", cookies)
    opener = urllib.request.build_opener(_HttpOnlyRedirects)
    limit = settings.SITEJANITOR_MAX_DOWNLOAD_MB * 1024 * 1024

    with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
        if response.headers.get_content_type() in ("text/html", "application/xhtml+xml"):
            raise Skip("A web page, not a file")
        declared = int(response.headers.get("Content-Length") or 0)
        if declared > limit:
            raise Skip(f"Larger than the {settings.SITEJANITOR_MAX_DOWNLOAD_MB} MB limit")

        target = _free_path(folder, _file_name(response.geturl(), response.headers))
        if folder.resolve() not in target.resolve().parents:
            raise Skip("Unsafe file name")
        partial = target.with_name(target.name + ".part")
        size = 0
        try:
            with open(partial, "wb") as out:
                while chunk := response.read(CHUNK):
                    size += len(chunk)
                    if size > limit:
                        raise Skip(f"Larger than the {settings.SITEJANITOR_MAX_DOWNLOAD_MB} MB limit")
                    out.write(chunk)
            partial.replace(target)
        finally:
            partial.unlink(missing_ok=True)
    return target.name, size


def download_new(api: Api, rows: list[dict], context=None) -> int:
    """
    Download the files behind `rows` that we have not fetched before.
    `context` is the browser context of the crawl; its cookies are reused so
    that files behind the same session can be fetched. Returns how many files
    were saved.
    """
    folder = Path(settings.DOWNLOADS_DIR) / api.name
    folder.mkdir(parents=True, exist_ok=True)

    done = set(
        api.downloads.exclude(status=Download.Status.FAILED).values_list("url_hash", flat=True)
    )
    user_agent = "Mozilla/5.0 (compatible; SiteJanitor)"
    saved = 0
    attempts = 0

    for url in dict.fromkeys(address_of(row) for row in rows):  # unique, in order
        if not url or url_hash(url) in done:
            continue
        if attempts >= settings.SITEJANITOR_MAX_DOWNLOADS_PER_RUN:
            break  # the rest are picked up by the next run
        attempts += 1

        cookies = ""
        if context is not None:
            try:
                cookies = "; ".join(f"{c['name']}={c['value']}" for c in context.cookies(url))
            except Exception:  # cookies are a nicety, never a reason to fail
                cookies = ""

        record = {"url": url, "file_name": "", "size": 0, "detail": ""}
        try:
            record["file_name"], record["size"] = _fetch(url, folder, cookies, user_agent)
            record["status"] = Download.Status.OK
            saved += 1
        except Skip as reason:
            record["status"], record["detail"] = Download.Status.SKIPPED, str(reason)
        except (OSError, ValueError) as error:  # network, HTTP and disk errors
            record["status"], record["detail"] = Download.Status.FAILED, str(error)[:300]
        Download.objects.update_or_create(api=api, url_hash=url_hash(url), defaults=record)

    return saved


def files_by_address(api: Api) -> dict[str, str]:
    """address -> path of the downloaded file, relative to the downloads folder."""
    return {
        d.url: f"{api.name}/{d.file_name}"
        for d in api.downloads.filter(status=Download.Status.OK)
    }
