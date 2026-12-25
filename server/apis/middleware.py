import re

from django.http import HttpResponse

# The add-on's own pages: moz-extension://<id> in Firefox, chrome-extension://<id> in Chrome and Edge.
EXTENSION_ORIGIN = re.compile(r"^(moz-extension|chrome-extension)://[A-Za-z0-9-]+$")


class ExtensionCorsMiddleware:
    """
    Lets the browser add-on call /api/ from its side panel.

    Browsers block cross-origin calls unless the server opts in. We opt in for
    browser extensions only, never for web pages, and every call still needs
    the API key.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        origin = request.headers.get("Origin", "")
        allowed = request.path.startswith("/api/") and bool(EXTENSION_ORIGIN.match(origin))

        if allowed and request.method == "OPTIONS":
            response = HttpResponse(status=204)  # the browser's "may I?" question
        else:
            response = self.get_response(request)

        if allowed:
            response["Access-Control-Allow-Origin"] = origin
            response["Vary"] = "Origin"
            response["Access-Control-Allow-Methods"] = "GET, PUT, PATCH, POST, DELETE, OPTIONS"
            response["Access-Control-Allow-Headers"] = "X-API-Key, Content-Type"
            response["Access-Control-Max-Age"] = "600"
            if request.headers.get("Access-Control-Request-Private-Network"):
                response["Access-Control-Allow-Private-Network"] = "true"
        return response
