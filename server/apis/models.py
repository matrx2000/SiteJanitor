from django.db import models
from django.utils import timezone


class Login(models.Model):
    """
    How to sign in to a site: the sign-in page and the steps recorded in the
    add-on (type this here, click that). APIs that need a signed-in session
    point at one of these.

    Passwords are not kept in `steps`. They are stored encrypted in `secrets`
    and never sent back out by the API.
    """

    name = models.SlugField(max_length=60, unique=True)
    url = models.URLField(max_length=2000, help_text="The sign-in page.")
    steps = models.JSONField(default=list, help_text="Recorded steps, without secret values.")
    secrets = models.TextField(blank=True, help_text="Encrypted values of the secret steps.")

    last_ok_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        verbose_name = "sign-in"

    def __str__(self):
        return self.name


class Api(models.Model):
    """
    One published recipe: a page to read, what to pull out of it, and when.

    The add-on creates these; the worker runs them; the data endpoints serve
    their latest result.
    """

    class Paging(models.TextChoices):
        NONE = "none", "This page only"
        NEXT = "next", 'Follow the "next" link'
        SCROLL = "scroll", "Scroll to load more"

    name = models.SlugField(max_length=60, unique=True)

    # What to read
    # May contain {placeholders}: parts of the address that change per call.
    url = models.CharField(max_length=2000)
    params = models.JSONField(default=dict, blank=True, help_text="Default value of every {placeholder} in the address.")
    selector = models.TextField(help_text="CSS selector for the items to extract.")
    # Named values taken from inside each item: [{name, selector, take, attr, pattern}]
    extra_fields = models.JSONField(default=list, blank=True)
    login = models.ForeignKey(
        Login, null=True, blank=True, on_delete=models.SET_NULL, related_name="apis", help_text="Sign in first."
    )
    keep = models.CharField(max_length=500, blank=True, help_text="Keep only rows matching this.")
    drop = models.CharField(max_length=500, blank=True, help_text="Drop rows matching this.")
    regex = models.BooleanField(default=False, help_text="Keep/drop are regular expressions.")
    dedupe = models.BooleanField(default=True, help_text="Remove duplicate rows.")

    # More than one page
    paging = models.CharField(max_length=10, choices=Paging.choices, default=Paging.NONE)
    next_selector = models.TextField(blank=True, help_text='CSS selector of the "next page" link.')
    page_limit = models.PositiveIntegerField(default=1)

    # Scheduled link download
    download = models.BooleanField(default=False, help_text="Also download the files the rows link to.")

    # When
    schedule = models.CharField(max_length=100, blank=True, help_text='e.g. "every 30 minutes". Empty = on demand only.')
    enabled = models.BooleanField(default=True)
    next_run_at = models.DateTimeField(null=True, blank=True, db_index=True)
    # Set by "run now", a new recipe, a read of old data or a changed feed:
    # the next run reads the page in full, whatever the change check says.
    forced = models.BooleanField(default=False)

    # Adaptive frequency: slow down while nothing changes.
    adaptive = models.BooleanField(default=False)
    unchanged_runs = models.PositiveIntegerField(default=0)

    # Change check: ask the site cheaply whether the page changed before
    # starting the browser.
    change_check = models.BooleanField(default=False)
    check_etag = models.CharField(max_length=300, blank=True)
    check_modified = models.CharField(max_length=100, blank=True)
    check_hash = models.CharField(max_length=64, blank=True)
    skipped_runs = models.PositiveIntegerField(default=0)
    last_crawl_at = models.DateTimeField(null=True, blank=True, help_text="Last time the browser read the page.")

    # Event-driven: crawl when this RSS/Atom feed or sitemap changes.
    watch_url = models.CharField(max_length=2000, blank=True)
    watch_signature = models.CharField(max_length=64, blank=True)
    watch_checked_at = models.DateTimeField(null=True, blank=True)

    # How the last run went
    running = models.BooleanField(default=False)
    last_run_at = models.DateTimeField(null=True, blank=True)
    last_ok_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        verbose_name = "API"

    def __str__(self):
        return self.name

    @property
    def latest(self):
        """The most recent successful result (for the default address), or None."""
        return self.results.filter(variant__isnull=True).order_by("-fetched_at").first()

    @property
    def state(self) -> str:
        if self.running:
            return "running"
        if self.next_run_at and self.next_run_at <= timezone.now():
            return "queued"
        if self.last_error:
            return "failing"
        if self.last_ok_at:
            return "ok"
        return "waiting"


class Variant(models.Model):
    """
    One API read with other values for the changing parts of its address,
    for example  /data/search.json?q=tents . Each combination of values is
    crawled when it is asked for, and its result cached here.
    """

    api = models.ForeignKey(Api, on_delete=models.CASCADE, related_name="variants")
    key = models.CharField(max_length=40)  # sha1 of the values, so it can be indexed
    params = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(default=timezone.now)
    last_run_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["api", "key"], name="one_variant_per_values")]

    def __str__(self):
        return f"{self.api.name} {self.params}"

    @property
    def latest(self):
        return self.results.order_by("-fetched_at").first()


class Result(models.Model):
    """The rows one successful crawl produced."""

    api = models.ForeignKey(Api, on_delete=models.CASCADE, related_name="results")
    # Empty for the API's own address; set for a read with other values.
    variant = models.ForeignKey(Variant, null=True, blank=True, on_delete=models.CASCADE, related_name="results")
    fetched_at = models.DateTimeField(default=timezone.now, db_index=True)
    rows = models.JSONField(default=list)
    row_count = models.PositiveIntegerField(default=0)
    pages = models.PositiveIntegerField(default=1)

    class Meta:
        ordering = ["-fetched_at"]

    def __str__(self):
        return f"{self.api.name} @ {self.fetched_at:%Y-%m-%d %H:%M} ({self.row_count} rows)"


class Derived(models.Model):
    """
    A dataset written back by a flow (Node-RED): cleaned, combined or
    otherwise reworked rows. Kept apart from the crawled results, which a
    flow can never overwrite.
    """

    name = models.SlugField(max_length=60, unique=True)
    rows = models.JSONField(default=list)
    row_count = models.PositiveIntegerField(default=0)
    note = models.CharField(max_length=200, blank=True, help_text="Where this came from, in your own words.")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        verbose_name = "derived dataset"

    def __str__(self):
        return self.name


class Download(models.Model):
    """A file fetched for an API with "download" switched on. One per address."""

    class Status(models.TextChoices):
        OK = "ok", "Downloaded"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped"

    api = models.ForeignKey(Api, on_delete=models.CASCADE, related_name="downloads")
    url = models.TextField()
    url_hash = models.CharField(max_length=64)  # sha256 of url, so it can be indexed
    file_name = models.CharField(max_length=255, blank=True)
    size = models.BigIntegerField(default=0)
    status = models.CharField(max_length=10, choices=Status.choices)
    detail = models.CharField(max_length=300, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["api", "url_hash"], name="one_download_per_address")]
        ordering = ["-updated_at"]

    def __str__(self):
        return f"{self.api.name}: {self.file_name or self.url}"


class Job(models.Model):
    """
    One piece of work in the queue. The scheduler (and the API) put jobs in;
    workers take them out, one at a time each.
    """

    class Kind(models.TextChoices):
        CRAWL = "crawl", "Crawl"
        LOGIN = "login", "Test a sign-in"

    class Status(models.TextChoices):
        QUEUED = "queued", "Waiting"
        RUNNING = "running", "Running"
        DONE = "done", "Done"
        FAILED = "failed", "Failed"

    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.CRAWL)
    api = models.ForeignKey(Api, null=True, blank=True, on_delete=models.CASCADE, related_name="jobs")
    variant = models.ForeignKey(Variant, null=True, blank=True, on_delete=models.CASCADE, related_name="jobs")
    login = models.ForeignKey(Login, null=True, blank=True, on_delete=models.CASCADE, related_name="jobs")
    # Why it was queued: schedule, request, read, feed, test.
    reason = models.CharField(max_length=20, blank=True)

    status = models.CharField(max_length=10, choices=Status.choices, default=Status.QUEUED, db_index=True)
    worker = models.CharField(max_length=100, blank=True)
    detail = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]

    def __str__(self):
        target = self.login.name if self.kind == self.Kind.LOGIN and self.login else (self.api.name if self.api else "?")
        return f"{self.get_kind_display()} {target} ({self.get_status_display()})"

    @property
    def target(self) -> str:
        if self.kind == self.Kind.LOGIN:
            return self.login.name if self.login else "?"
        name = self.api.name if self.api else "?"
        if self.variant:
            name += " " + " ".join(f"{k}={v}" for k, v in self.variant.params.items())
        return name
