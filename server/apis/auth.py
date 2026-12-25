"""The API key check, and what each key may do."""

from __future__ import annotations

import secrets
from functools import wraps

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt

ADMIN = "admin"  # everything
FLOW = "flow"  # read everything, write derived datasets; nothing else

READ_METHODS = ("GET", "HEAD")


def key_from(request) -> str:
    """
    The key a request carries. Preferred: the X-API-Key header.
    Also accepted: "Authorization: Bearer <key>", and ?key=<key> for tools
    that cannot set headers, such as feed readers.
    """
    key = request.headers.get("X-API-Key", "")
    if not key:
        scheme, _, value = request.headers.get("Authorization", "").partition(" ")
        if scheme.lower() == "bearer":
            key = value
    return (key or request.GET.get("key", "")).strip()


def _same(candidate: str, secret: str) -> bool:
    # compare_digest takes the same time whether or not the key matches,
    # so a key cannot be guessed one character at a time.
    return bool(candidate) and bool(secret) and secrets.compare_digest(candidate.encode(), secret.encode())


def role_of(candidate: str) -> str | None:
    """Which key is this? ADMIN, FLOW, or None for no valid key."""
    if _same(candidate, settings.SITEJANITOR_API_KEY):
        return ADMIN
    if _same(candidate, settings.SITEJANITOR_FLOW_KEY):
        return FLOW
    return None


def key_ok(candidate: str) -> bool:
    """True for the admin key only (used by the console sign-in)."""
    return role_of(candidate) == ADMIN


def in_console(request) -> bool:
    """True when the browser has signed in to the web console."""
    return request.session.get("console") is True


def _refuse(role: str | None) -> JsonResponse:
    if role == FLOW:
        return JsonResponse(
            {"error": "The flow key can only read data and write derived datasets. Use the admin API key for this."},
            status=403,
        )
    return JsonResponse({"error": "Missing or wrong API key."}, status=401)


def api_key_required(view):
    """
    Management API. The admin key may do anything; the flow key may only read
    (GET). So a flow can look at recipes but never change one or start a crawl.
    """

    @csrf_exempt  # these calls authenticate with a key, not with cookies
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        role = role_of(key_from(request))
        if role == ADMIN or (role == FLOW and request.method in READ_METHODS):
            return view(request, *args, **kwargs)
        return _refuse(role)

    return wrapped


def admin_key_required(view):
    """Sign-ins: the admin key only, for reading too (they hold user names)."""

    @csrf_exempt
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        role = role_of(key_from(request))
        if role == ADMIN:
            return view(request, *args, **kwargs)
        return _refuse(role)

    return wrapped


def flow_or_admin_key_required(view):
    """Derived datasets: either key may read and write."""

    @csrf_exempt
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        role = role_of(key_from(request))
        if role in (ADMIN, FLOW):
            return view(request, *args, **kwargs)
        return _refuse(role)

    return wrapped


def api_key_or_console(view):
    """Reading data: either key, or a signed-in console."""

    @csrf_exempt
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        if request.method in READ_METHODS and (role_of(key_from(request)) or in_console(request)):
            return view(request, *args, **kwargs)
        return _refuse(None)

    return wrapped
