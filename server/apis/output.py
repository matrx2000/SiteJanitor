"""The latest result of an API as JSON, CSV or RSS."""

from __future__ import annotations

import csv
import hashlib
import io
import json
from email.utils import format_datetime
from xml.sax.saxutils import escape

from django.utils import timezone

from .downloads import address_of, files_by_address
from .models import Api, Derived, Variant
from .services import resolve_url

COLUMNS = ["text", "url", "image", "file"]


def _result(api: Api, variant: Variant | None):
    return variant.latest if variant is not None else api.latest


def rows_of(api: Api, variant: Variant | None = None) -> list[dict]:
    """Latest rows, each with the downloaded file added where there is one."""
    latest = _result(api, variant)
    rows = [dict(row) for row in (latest.rows if latest else [])]
    if api.download and variant is None:
        files = files_by_address(api)
        for row in rows:
            file = files.get(address_of(row))
            if file:
                row["file"] = file
    return rows


def _columns(api: Api, rows: list[dict]) -> list[str]:
    """The built-in columns that hold something, then every named field."""
    used = [c for c in COLUMNS if any(row.get(c) for row in rows)]
    return (used or ["text"]) + [field["name"] for field in (api.extra_fields or [])]


def as_dict(api: Api, variant: Variant | None = None) -> dict:
    latest = _result(api, variant)
    rows = rows_of(api, variant)
    fetched = latest.fetched_at if latest else None
    error = variant.last_error if variant is not None else api.last_error
    body = {
        "name": api.name,
        "source": resolve_url(api, variant.params if variant is not None else None),
        "fetchedAt": timezone.localtime(fetched).isoformat() if fetched else None,
        "ageSeconds": int((timezone.now() - fetched).total_seconds()) if fetched else None,
        # True when the newest crawl failed and these rows are from an earlier one.
        "stale": bool(error),
        "lastError": error or None,
        "pages": latest.pages if latest else 0,
        "count": len(rows),
        "rows": rows,
    }
    if api.params:
        # The values used for the changing parts of the address.
        body["params"] = {**api.params, **(variant.params if variant is not None else {})}
    return body


def as_json(api: Api, variant: Variant | None = None) -> str:
    return json.dumps(as_dict(api, variant), ensure_ascii=False, indent=2)


def as_csv(api: Api, variant: Variant | None = None) -> str:
    rows = rows_of(api, variant)
    columns = _columns(api, rows)
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(columns)
    for row in rows:
        writer.writerow([row.get(c, "") for c in columns])
    return buffer.getvalue()


def as_rss(api: Api, variant: Variant | None = None) -> str:
    latest = _result(api, variant)
    when = format_datetime(latest.fetched_at) if latest else format_datetime(timezone.now())
    source = resolve_url(api, variant.params if variant is not None else None)
    items = []
    for row in rows_of(api, variant):
        link = address_of(row)
        title = row.get("text") or link or "(untitled)"
        guid = link or hashlib.sha256(title.encode("utf-8")).hexdigest()
        parts = [f"<title>{escape(title)}</title>"]
        if link:
            parts.append(f"<link>{escape(link)}</link>")
        parts.append(f'<guid isPermaLink="{"true" if link else "false"}">{escape(guid)}</guid>')
        if row.get("image"):
            parts.append(f'<enclosure url="{escape(row["image"], {chr(34): "&quot;"})}" type="image/*" length="0"/>')
        items.append("    <item>" + "".join(parts) + "</item>")
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0">\n  <channel>\n'
        f"    <title>{escape(api.name)}</title>\n"
        f"    <link>{escape(source)}</link>\n"
        f"    <description>{escape('SiteJanitor feed of ' + source)}</description>\n"
        f"    <lastBuildDate>{when}</lastBuildDate>\n" + "\n".join(items) + "\n  </channel>\n</rss>\n"
    )


# ── Derived datasets (written by flows) ─────────────────────────────────────
# Their rows can have any fields, so the columns are whatever the rows contain.


def derived_as_dict(derived: Derived) -> dict:
    return {
        "name": derived.name,
        "note": derived.note or None,
        "updatedAt": timezone.localtime(derived.updated_at).isoformat(),
        "ageSeconds": int((timezone.now() - derived.updated_at).total_seconds()),
        "count": len(derived.rows),
        "rows": derived.rows,
    }


def derived_as_json(derived: Derived) -> str:
    return json.dumps(derived_as_dict(derived), ensure_ascii=False, indent=2)


def _cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


def derived_as_csv(derived: Derived) -> str:
    columns: list[str] = []
    for row in derived.rows:
        for key in row:
            if key not in columns:
                columns.append(key)
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(columns or ["value"])
    for row in derived.rows:
        writer.writerow([_cell(row.get(c)) for c in columns])
    return buffer.getvalue()


def derived_as_rss(derived: Derived) -> str:
    items = []
    for row in derived.rows:
        link = _cell(row.get("link") or row.get("url"))
        if not link.startswith(("http://", "https://")):
            link = ""
        title = _cell(row.get("title") or row.get("text") or row.get("name")) or link or "(untitled)"
        guid = link or hashlib.sha256(json.dumps(row, sort_keys=True, default=str).encode("utf-8")).hexdigest()
        parts = [f"<title>{escape(title)}</title>"]
        if link:
            parts.append(f"<link>{escape(link)}</link>")
        parts.append(f'<guid isPermaLink="{"true" if link else "false"}">{escape(guid)}</guid>')
        items.append("    <item>" + "".join(parts) + "</item>")
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0">\n  <channel>\n'
        f"    <title>{escape(derived.name)}</title>\n"
        f"    <description>{escape(derived.note or 'SiteJanitor derived dataset ' + derived.name)}</description>\n"
        f"    <lastBuildDate>{format_datetime(derived.updated_at)}</lastBuildDate>\n"
        + "\n".join(items)
        + "\n  </channel>\n</rss>\n"
    )


DERIVED_FORMATS = {
    "json": (derived_as_json, "application/json; charset=utf-8"),
    "csv": (derived_as_csv, "text/csv; charset=utf-8"),
    "rss": (derived_as_rss, "application/rss+xml; charset=utf-8"),
}

FORMATS = {
    "json": (as_json, "application/json; charset=utf-8"),
    "csv": (as_csv, "text/csv; charset=utf-8"),
    "rss": (as_rss, "application/rss+xml; charset=utf-8"),
}
