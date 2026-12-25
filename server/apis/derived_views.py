"""
Derived datasets: rows that a flow (Node-RED) has cleaned, combined or
otherwise reworked, written back so your programs can read them like any
other SiteJanitor data.

    GET    /api/derived                        list
    GET    /api/derived/<name>                 details (without the rows)
    PUT    /api/derived/<name>                 create or replace the rows
    DELETE /api/derived/<name>                 remove
    GET    /data/derived/<name>.json|csv|rss   the rows

Both the flow key and the admin key may use all of these. Crawled results are
stored elsewhere, so nothing written here can change or replace them.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path

from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods

from . import output
from .auth import api_key_or_console, flow_or_admin_key_required
from .models import Derived
from .services import NAME_PATTERN

log = logging.getLogger("sitejanitor")


class Refused(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def describe(request, derived: Derived) -> dict:
    return {
        "name": derived.name,
        "note": derived.note or None,
        "rowCount": derived.row_count,
        "updatedAt": timezone.localtime(derived.updated_at).isoformat(),
        "endpoints": {
            fmt: request.build_absolute_uri(f"/data/derived/{derived.name}.{fmt}") for fmt in output.DERIVED_FORMATS
        },
    }


@flow_or_admin_key_required
@require_GET
def derived_list(request):
    return JsonResponse({"derived": [describe(request, item) for item in Derived.objects.all()]})


@flow_or_admin_key_required
@require_http_methods(["GET", "PUT", "DELETE"])
def derived_detail(request, name: str):
    if request.method == "PUT":
        try:
            rows, note = _rows_and_note(request, name)
        except Refused as problem:
            return JsonResponse({"error": str(problem)}, status=problem.status)
        derived, created = Derived.objects.update_or_create(
            name=name, defaults={"rows": rows, "row_count": len(rows), "note": note}
        )
        _write_files(derived)
        return JsonResponse(describe(request, derived), status=201 if created else 200)

    derived = get_object_or_404(Derived, name=name)
    if request.method == "DELETE":
        remove(derived)
        return JsonResponse({"deleted": name})
    return JsonResponse(describe(request, derived))


@api_key_or_console
@require_GET
def derived_data(request, name: str, fmt: str):
    derived = get_object_or_404(Derived, name=name)
    render, content_type = output.DERIVED_FORMATS[fmt]
    response = HttpResponse(render(derived), content_type=content_type)
    response["Cache-Control"] = "no-store"
    return response


def remove(derived: Derived) -> None:
    for extension in ("json", "csv"):
        try:
            (_folder() / f"{derived.name}.{extension}").unlink(missing_ok=True)
        except OSError as error:
            log.warning("derived/%s: could not remove the %s file: %s", derived.name, extension, error)
    derived.delete()


# ── helpers ─────────────────────────────────────────────────────────────────


def _rows_and_note(request, name: str) -> tuple[list[dict], str]:
    if not NAME_PATTERN.match(name):
        raise Refused("A dataset name may only contain lowercase letters, digits and dashes (60 at most).")

    limit = settings.SITEJANITOR_MAX_DERIVED_MB * 1024 * 1024
    too_big = Refused(f"That is more than the {settings.SITEJANITOR_MAX_DERIVED_MB} MB a derived dataset may hold.", 413)
    declared = request.headers.get("Content-Length", "")
    if declared.isdigit() and int(declared) > limit:
        raise too_big
    # Read from the stream ourselves: datasets may be larger than the small
    # limit that protects the rest of the API.
    raw = request.read(limit + 1)
    if len(raw) > limit:
        raise too_big

    try:
        parsed = json.loads(raw or b"null")
    except (ValueError, UnicodeDecodeError) as problem:
        raise Refused("The request body is not valid JSON.") from problem

    note = ""
    if isinstance(parsed, dict):
        note = parsed.get("note") or ""
        parsed = parsed.get("rows")
    if not isinstance(parsed, list):
        raise Refused('Send a list of rows, or an object such as {"rows": [...], "note": "..."}.')
    if not isinstance(note, str):
        raise Refused("The note must be text.")

    # Rows are objects. Anything else (a plain text, a number) becomes {"value": ...}.
    rows = [item if isinstance(item, dict) else {"value": item} for item in parsed]
    return rows, note.strip()[:200]


def _folder() -> Path:
    return Path(settings.RESULTS_DIR) / "derived"


def _write_files(derived: Derived) -> None:
    """Also leave the dataset on disk, next to the crawled results."""
    try:
        _folder().mkdir(parents=True, exist_ok=True)
        (_folder() / f"{derived.name}.json").write_text(output.derived_as_json(derived), encoding="utf-8")
        (_folder() / f"{derived.name}.csv").write_text(output.derived_as_csv(derived), encoding="utf-8", newline="")
    except OSError as error:
        log.warning("derived/%s: could not write files: %s", derived.name, error)
