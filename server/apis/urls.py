from django.urls import path, re_path

from . import api_views, console_views, derived_views

urlpatterns = [
    # Web console (for people)
    path("", console_views.home, name="console"),
    path("login", console_views.login, name="console-login"),
    path("logout", console_views.logout, name="console-logout"),
    path("console/<slug:name>/<slug:action>", console_views.act, name="console-act"),
    path("console/derived/<slug:name>/delete", console_views.delete_derived, name="console-derived-delete"),
    path("console/login/<slug:name>/<slug:action>", console_views.act_on_login, name="console-login-act"),
    # Management API (for the add-on and scripts)
    path("api/health", api_views.health),
    path("api/schedule", api_views.schedule_preview),
    path("api/apis", api_views.api_list),
    path("api/apis/<slug:name>", api_views.api_detail),
    path("api/apis/<slug:name>/run", api_views.api_run),
    path("api/apis/<slug:name>/replay", api_views.api_replay),
    path("api/jobs", api_views.job_list),
    # Sign-ins (admin key only)
    path("api/logins", api_views.login_list),
    path("api/logins/<slug:name>", api_views.login_detail),
    path("api/logins/<slug:name>/test", api_views.login_test),
    # Derived datasets (written by Node-RED flows)
    path("api/derived", derived_views.derived_list),
    path("api/derived/<slug:name>", derived_views.derived_detail),
    # Data (for your programs)
    re_path(r"^data/(?P<name>[a-z0-9-]+)\.(?P<fmt>json|csv|rss)$", api_views.data),
    re_path(r"^data/derived/(?P<name>[a-z0-9-]+)\.(?P<fmt>json|csv|rss)$", derived_views.derived_data),
]
