"""
Django settings for the SiteJanitor server.

Everything that differs between machines comes from environment variables
(see .env.example). With none set, the server runs on SQLite so you can try
it without Docker; Docker Compose supplies PostgreSQL.
"""

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def env_flag(name: str, default: bool = False) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


def env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


# ── Folders on disk ─────────────────────────────────────────────────────────
# In Docker these are host folders (server/data/...), so the data is visible
# on the machine that runs Docker.

DATA_DIR = Path(os.environ.get("SITEJANITOR_DATA_DIR", BASE_DIR / "data"))
STATE_DIR = DATA_DIR / "state"  # generated keys, saved logins
RESULTS_DIR = DATA_DIR / "results"  # latest result of every API, as files
DOWNLOADS_DIR = DATA_DIR / "downloads"  # files fetched by "download the links"
SESSIONS_DIR = STATE_DIR / "sessions"
# Holds only the flow key. In Docker, Node-RED can see this folder but not
# STATE_DIR, so the admin key never reaches a flow.
FLOW_DIR = DATA_DIR / "flow"

for folder in (STATE_DIR, RESULTS_DIR, DOWNLOADS_DIR, SESSIONS_DIR, FLOW_DIR):
    folder.mkdir(parents=True, exist_ok=True)


def stored_secret(env_name: str, file_name: str, length: int, folder: Path = STATE_DIR) -> str:
    """Take a secret from the environment, or generate one once and keep it on disk."""
    value = os.environ.get(env_name, "").strip()
    if value:
        return value
    path = folder / file_name
    if path.exists():
        value = path.read_text(encoding="utf-8").strip()
        if value:
            return value
    value = secrets.token_urlsafe(length)
    path.write_text(value + "\n", encoding="utf-8")
    try:
        path.chmod(0o600)
    except OSError:
        pass
    return value


SECRET_KEY = stored_secret("DJANGO_SECRET_KEY", "secret-key.txt", 48)

# The admin key: the add-on and the web console use it. It can do everything.
SITEJANITOR_API_KEY = stored_secret("SITEJANITOR_API_KEY", "api-key.txt", 24)

# The flow key: for Node-RED and other programs that only consume data. It can
# read everything and write derived datasets, but it cannot change recipes or
# start crawls, so a faulty flow cannot damage the setup.
SITEJANITOR_FLOW_KEY = stored_secret("SITEJANITOR_FLOW_KEY", "flow-key.txt", 24, FLOW_DIR)

# Passwords of recorded sign-ins are encrypted in the database with this key.
# It protects a copy of the database (a backup, the data/postgres folder);
# it cannot protect against someone who can also read data/state.
SITEJANITOR_LOGIN_SECRET = stored_secret("SITEJANITOR_LOGIN_SECRET", "login-key.txt", 48)

# ── Events over MQTT (for Node-RED and other listeners) ─────────────────────
# Empty host = switched off.
SITEJANITOR_MQTT_HOST = os.environ.get("SITEJANITOR_MQTT_HOST", "").strip()
SITEJANITOR_MQTT_PORT = env_int("SITEJANITOR_MQTT_PORT", 1883)
SITEJANITOR_MQTT_USER = os.environ.get("SITEJANITOR_MQTT_USER", "").strip()
# With a user name set, the password comes from the environment or is generated
# once (data/state/mqtt-server-password.txt; the broker container reads it there).
SITEJANITOR_MQTT_PASSWORD = (
    stored_secret("SITEJANITOR_MQTT_PASSWORD", "mqtt-server-password.txt", 24) if SITEJANITOR_MQTT_USER else ""
)
SITEJANITOR_MQTT_PREFIX = os.environ.get("SITEJANITOR_MQTT_PREFIX", "sitejanitor").strip("/ ") or "sitejanitor"

# ── Limits ──────────────────────────────────────────────────────────────────

SITEJANITOR_MAX_PAGES = env_int("SITEJANITOR_MAX_PAGES", 50)
SITEJANITOR_KEEP_RESULTS = env_int("SITEJANITOR_KEEP_RESULTS", 10)
SITEJANITOR_MAX_DOWNLOADS_PER_RUN = env_int("SITEJANITOR_MAX_DOWNLOADS_PER_RUN", 50)
SITEJANITOR_MAX_DOWNLOAD_MB = env_int("SITEJANITOR_MAX_DOWNLOAD_MB", 200)
SITEJANITOR_MAX_DERIVED_MB = env_int("SITEJANITOR_MAX_DERIVED_MB", 10)

# ── Triggers ────────────────────────────────────────────────────────────────
# Adaptive frequency: an API whose data does not change runs at most this many
# times slower than its schedule says.
SITEJANITOR_ADAPTIVE_MAX_FACTOR = env_int("SITEJANITOR_ADAPTIVE_MAX_FACTOR", 8)
# Change check: read the page in full at least this often, whatever the check says.
SITEJANITOR_MAX_SKIP_HOURS = env_int("SITEJANITOR_MAX_SKIP_HOURS", 24)
# How often a watched feed or sitemap is looked at.
SITEJANITOR_WATCH_SECONDS = env_int("SITEJANITOR_WATCH_SECONDS", 300)

# ── Reads with other values for the changing parts of an address ───────────
# Such a result is served from cache for this long before it is crawled again.
SITEJANITOR_VARIANT_MAX_AGE = env_int("SITEJANITOR_VARIANT_MAX_AGE", 3600)
SITEJANITOR_MAX_VARIANTS = env_int("SITEJANITOR_MAX_VARIANTS", 100)

# ── Queue ───────────────────────────────────────────────────────────────────
# A job still running after this long is taken to have died with its worker.
SITEJANITOR_JOB_TIMEOUT_SECONDS = env_int("SITEJANITOR_JOB_TIMEOUT_SECONDS", 1800)
# "?maxAge=" may start a crawl at most this often per API. Stops a flow that
# reads on every result from crawling in a loop.
SITEJANITOR_MIN_REFRESH_SECONDS = env_int("SITEJANITOR_MIN_REFRESH_SECONDS", 60)

# ── Django ──────────────────────────────────────────────────────────────────

DEBUG = env_flag("SITEJANITOR_DEBUG")

# Host names the server answers to. "*" suits a private network or VPN where
# the address is not known in advance; list names here to tighten it.
ALLOWED_HOSTS = [h.strip() for h in os.environ.get("SITEJANITOR_ALLOWED_HOSTS", "*").split(",") if h.strip()]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "apis",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "apis.middleware.ExtensionCorsMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "sitejanitor.urls"
WSGI_APPLICATION = "sitejanitor.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

if os.environ.get("POSTGRES_HOST"):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "HOST": os.environ["POSTGRES_HOST"],
            "PORT": os.environ.get("POSTGRES_PORT", "5432"),
            "NAME": os.environ.get("POSTGRES_DB", "sitejanitor"),
            "USER": os.environ.get("POSTGRES_USER", "sitejanitor"),
            "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": STATE_DIR / "db.sqlite3",
            # Several writers at once (worker, web requests, flows): wait for
            # each other instead of failing with "database is locked".
            "OPTIONS": {"timeout": 20, "transaction_mode": "IMMEDIATE"},
        }
    }

# Errors go to the console, so "docker compose logs app" shows them.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": "INFO"},
    # Refused requests (401, 403, 404) are answered, not logged; real errors are.
    "loggers": {"django.request": {"level": "ERROR"}},
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
]

LANGUAGE_CODE = "en"
USE_TZ = True
# "every day at 08:00" means 08:00 in this time zone.
TIME_ZONE = os.environ.get("SITEJANITOR_TIME_ZONE", "UTC")

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
try:
    STATIC_ROOT.mkdir(exist_ok=True)
except OSError:
    pass  # a read-only app folder: the styles are served straight from the packages (see below)
WHITENOISE_USE_FINDERS = True  # serve admin styles without a collectstatic step

# The console session lasts two weeks and never travels to other sites.
SESSION_COOKIE_AGE = 14 * 24 * 3600
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_HTTPONLY = True
X_FRAME_OPTIONS = "DENY"

# Recipes are small; refuse anything large.
DATA_UPLOAD_MAX_MEMORY_SIZE = 256 * 1024
