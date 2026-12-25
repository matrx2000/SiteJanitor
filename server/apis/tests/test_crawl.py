"""
Crawls of a small local test site with a real headless browser.

Skipped automatically when the browser is not installed
(python -m playwright install chromium).
"""

import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from django.test import TransactionTestCase, override_settings

from unittest import mock

from apis import events, jobs, logins, output
from apis.models import Api, Download, Job, Login, Variant
from apis.runner import run, run_variant

LAST_PAGE = 3


def listing(page: int) -> str:
    items = "".join(
        f'<li><a class="item" href="/files/doc-{(page - 1) * 4 + n}.pdf">Document {(page - 1) * 4 + n}</a></li>'
        for n in range(1, 5)
    )
    more = f'<a class="next" href="/list?page={page + 1}">Next</a>' if page < LAST_PAGE else ""
    return f"<html><body><h1>Page {page}</h1><ul>{items}</ul><a class='item' href='/about'>About us</a>{more}</body></html>"


SCROLLING = """<html><body style="margin:0"><div id="list"></div><script>
  let batch = 0;
  function add() {
    if (batch >= 4) return;
    batch++;
    for (let i = 1; i <= 5; i++) {
      const p = document.createElement('p'); p.className = 'post'; p.style.height = '400px';
      p.textContent = 'Post ' + ((batch - 1) * 5 + i); document.getElementById('list').append(p);
    }
  }
  add();
  addEventListener('scroll', () => {
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 5) setTimeout(add, 150);
  });
</script></body></html>"""

RENDERED_LATE = """<html><body><div id="app">Loading…</div><script>
  setTimeout(() => { document.getElementById('app').innerHTML =
    '<a class="item" href="/a">Alpha</a><a class="item" href="/b">Beta</a>'; }, 400);
</script></body></html>"""


SHOP = {
    "tents": [("Dome tent", "/p/dome", 19999, "2026-03-01"), ("Tunnel tent", "/p/tunnel", 34950, "2026-03-04")],
    "stoves": [("Gas stove", "/p/gas", 4500, "2026-02-11")],
}


def shop(query: str) -> str:
    items = "".join(
        f'<li class="product" data-sku="SKU-{n}"><a class="name" href="{href}">{name}</a>'
        f'<span class="price" data-cents="{cents}">EUR {cents / 100:.2f}</span>'
        f'<time datetime="{day}">added {day}</time><img src="/img/{n}.jpg" alt=""></li>'
        for n, (name, href, cents, day) in enumerate(SHOP.get(query, []), start=1)
    )
    return f"<html><body><h1>Results for {query}</h1><ul>{items}</ul></body></html>"


SIGN_IN = """<html><body><h1>Sign in</h1>{note}<form method="post" action="/login">
  <label>User <input id="user" name="user"></label>
  <label>Password <input id="pass" name="pass" type="password"></label>
  <button type="submit">Sign in</button></form></body></html>"""

MEMBERS = """<html><body><h1>Members</h1><ul>
  <li><a class="item" href="/m/1">Members report</a></li><li><a class="item" href="/m/2">Members minutes</a></li>
</ul></body></html>"""


class Site(BaseHTTPRequestHandler):
    hits: dict = {}
    broken = False
    token = "t1"  # the session the site currently accepts; change it to sign everyone out
    sign_ins = 0
    version = 1  # of /stable, for the change check
    feed_items = 2

    def do_GET(self):
        parts = urlsplit(self.path)
        Site.hits[parts.path] = Site.hits.get(parts.path, 0) + 1
        if Site.broken:
            return self.reply(503, "text/html", b"down for maintenance")
        if parts.path == "/list":
            page = int(parse_qs(parts.query).get("page", ["1"])[0])
            return self.reply(200, "text/html", listing(page).encode())
        if parts.path == "/scroll":
            return self.reply(200, "text/html", SCROLLING.encode())
        if parts.path == "/late":
            return self.reply(200, "text/html", RENDERED_LATE.encode())
        if parts.path == "/shop":
            return self.reply(200, "text/html", shop(parse_qs(parts.query).get("q", [""])[0]).encode())
        if parts.path == "/login":
            return self.reply(200, "text/html", SIGN_IN.format(note="").encode())
        if parts.path == "/private":
            if f"session={Site.token}" not in (self.headers.get("Cookie") or ""):
                return self.redirect("/login")
            return self.reply(200, "text/html", MEMBERS.encode())
        if parts.path == "/stable":
            tag = f'"v{Site.version}"'
            if self.headers.get("If-None-Match") == tag:
                self.send_response(304)
                self.end_headers()
                return None
            body = f"<html><body><a class='item' href='/s/{Site.version}'>Version {Site.version}</a></body></html>"
            return self.reply(200, "text/html", body.encode(), {"ETag": tag})
        if parts.path == "/feed.xml":
            entries = "".join(f"<item><link>http://x.test/{n}</link><guid>{n}</guid></item>" for n in range(Site.feed_items))
            return self.reply(200, "application/rss+xml", f"<rss><channel>{entries}</channel></rss>".encode())
        if parts.path == "/about":
            return self.reply(200, "text/html", b"<html><body>About</body></html>")
        if parts.path.startswith("/files/"):
            return self.reply(200, "application/pdf", b"%PDF-1.4 " + parts.path.encode())
        self.reply(404, "text/plain", b"not found")

    def do_POST(self):
        form = parse_qs(self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode())
        if self.path == "/login" and form.get("user") == ["ada"] and form.get("pass") == ["s3cret!"]:
            Site.sign_ins += 1
            return self.redirect("/private", {"Set-Cookie": f"session={Site.token}; Path=/"})
        return self.reply(200, "text/html", SIGN_IN.format(note="<p>Wrong user name or password.</p>").encode())

    def redirect(self, where, headers=None):
        self.send_response(303)
        self.send_header("Location", where)
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def reply(self, status, content_type, body, headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class CrawlTests(TransactionTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        os.environ["DJANGO_ALLOW_ASYNC_UNSAFE"] = "true"  # see runworker.py
        try:
            from playwright.sync_api import sync_playwright

            cls.playwright = sync_playwright().start()
            cls.browser = cls.playwright.chromium.launch()
        except Exception as error:  # browser not installed
            raise unittest.SkipTest(f"No headless browser available: {error}")
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Site)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.site = f"http://127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.browser.close()
        cls.playwright.stop()
        os.environ.pop("DJANGO_ALLOW_ASYNC_UNSAFE", None)
        super().tearDownClass()

    def setUp(self):
        Site.hits = {}
        Site.broken = False
        Site.token, Site.sign_ins, Site.version, Site.feed_items = "t1", 0, 1, 2
        self.folder = tempfile.TemporaryDirectory()
        root = Path(self.folder.name)
        self.settings_override = override_settings(
            DOWNLOADS_DIR=root / "downloads", RESULTS_DIR=root / "results", SESSIONS_DIR=root / "sessions"
        )
        self.settings_override.enable()

    def tearDown(self):
        self.settings_override.disable()
        self.folder.cleanup()

    def make(self, path="/list", **fields) -> Api:
        return Api.objects.create(name=fields.pop("name", "docs"), url=self.site + path,
                                  selector=fields.pop("selector", "a.item"), **fields)

    def test_single_page(self):
        api = self.make()
        self.assertTrue(run(api, self.browser))
        api.refresh_from_db()
        result = api.latest
        self.assertEqual((result.row_count, result.pages), (5, 1))
        self.assertEqual(result.rows[0], {"text": "Document 1", "url": f"{self.site}/files/doc-1.pdf", "image": ""})
        self.assertEqual((api.last_error, api.running, api.state), ("", False, "ok"))
        self.assertIsNone(api.next_run_at)  # no schedule: on demand only

    def test_filters_run_exactly_like_in_the_add_on(self):
        api = self.make(keep=r"\.pdf$", drop="document 3", regex=True)
        run(api, self.browser)
        self.assertEqual([r["text"] for r in api.latest.rows], ["Document 1", "Document 2", "Document 4"])

    def test_follows_next_link_up_to_the_page_limit(self):
        api = self.make(paging="next", next_selector="a.next", page_limit=2, keep=".pdf")
        run(api, self.browser)
        self.assertEqual((api.latest.row_count, api.latest.pages), (8, 2))

    def test_stops_when_there_is_no_next_link_and_merges_duplicates_across_pages(self):
        api = self.make(paging="next", next_selector="a.next", page_limit=10)
        run(api, self.browser)
        result = api.latest
        # 12 documents, plus the "About us" link that is on every page, once.
        self.assertEqual((result.row_count, result.pages), (13, 3))
        self.assertEqual(sum(1 for r in result.rows if r["text"] == "About us"), 1)

    def test_scrolls_to_load_more(self):
        api = self.make("/scroll", selector="p.post", paging="scroll", page_limit=10)
        run(api, self.browser)
        self.assertEqual(api.latest.row_count, 20)  # everything the page had to give

        limited = self.make("/scroll", name="few", selector="p.post", paging="scroll", page_limit=2)
        run(limited, self.browser)
        self.assertEqual((limited.latest.row_count, limited.latest.pages), (10, 2))

    def test_waits_for_content_rendered_by_scripts(self):
        api = self.make("/late")
        run(api, self.browser)
        self.assertEqual([r["text"] for r in api.latest.rows], ["Alpha", "Beta"])

    def test_schedule_sets_the_next_run(self):
        api = self.make(schedule="every 30 minutes")
        run(api, self.browser)
        api.refresh_from_db()
        minutes = (api.next_run_at - api.last_run_at).total_seconds() / 60
        self.assertAlmostEqual(minutes, 30, places=1)

    def test_a_failing_site_keeps_the_cached_rows(self):
        api = self.make(schedule="hourly")
        run(api, self.browser)
        Site.broken = True
        self.assertFalse(run(api, self.browser))
        api.refresh_from_db()
        self.assertEqual(api.last_error, "The site answered with error 503.")
        self.assertEqual(api.results.count(), 1)
        body = output.as_dict(api)
        self.assertEqual((body["stale"], body["count"]), (True, 5))
        self.assertIsNotNone(api.next_run_at)  # and it will try again on schedule

    def test_reports_when_nothing_matches_or_the_selector_is_broken(self):
        nothing = self.make(name="nothing", selector=".does-not-exist")
        self.assertFalse(run(nothing, self.browser))
        self.assertIn("Nothing on the page matched", Api.objects.get(name="nothing").last_error)

        broken = self.make(name="broken", selector="a[[")
        self.assertFalse(run(broken, self.browser))
        self.assertIn("not valid", Api.objects.get(name="broken").last_error)

        unreachable = Api.objects.create(name="unreachable", url="http://127.0.0.1:9/", selector="a")
        self.assertFalse(run(unreachable, self.browser))
        self.assertTrue(Api.objects.get(name="unreachable").last_error)

    def test_writes_the_latest_result_to_disk(self):
        from django.conf import settings

        api = self.make()
        run(api, self.browser)
        on_disk = json.loads((Path(settings.RESULTS_DIR) / "docs.json").read_text(encoding="utf-8"))
        self.assertEqual(on_disk["count"], 5)
        self.assertTrue((Path(settings.RESULTS_DIR) / "docs.csv").read_text(encoding="utf-8").startswith("text,url"))

    def test_downloads_linked_files_once(self):
        from django.conf import settings

        api = self.make(download=True)
        run(api, self.browser)
        folder = Path(settings.DOWNLOADS_DIR) / "docs"
        self.assertEqual(sorted(p.name for p in folder.iterdir()),
                         ["doc-1.pdf", "doc-2.pdf", "doc-3.pdf", "doc-4.pdf"])
        self.assertEqual((folder / "doc-2.pdf").read_bytes(), b"%PDF-1.4 /files/doc-2.pdf")
        # the "About us" link is a web page, not a file
        skipped = Download.objects.get(status=Download.Status.SKIPPED)
        self.assertTrue(skipped.url.endswith("/about"))

        rows = output.rows_of(api)
        self.assertEqual(rows[0]["file"], "docs/doc-1.pdf")
        self.assertNotIn("file", rows[-1])
        self.assertIn("file", output.as_csv(api).splitlines()[0])

        # A second run fetches nothing again.
        before = dict(Site.hits)
        run(api, self.browser)
        self.assertEqual(Site.hits["/files/doc-1.pdf"], before["/files/doc-1.pdf"])
        self.assertEqual(len(list(folder.iterdir())), 4)

    def test_download_limit_per_run_then_continues_next_run(self):
        from django.conf import settings

        api = self.make(download=True, keep=".pdf")
        with self.settings(SITEJANITOR_MAX_DOWNLOADS_PER_RUN=3):
            run(api, self.browser)
            folder = Path(settings.DOWNLOADS_DIR) / "docs"
            self.assertEqual(len(list(folder.iterdir())), 3)
            run(api, self.browser)
            self.assertEqual(len(list(folder.iterdir())), 4)

    # ── events for flows ────────────────────────────────────────────────────

    def crawl_with_events(self, api, broker_down=False):
        """Run a crawl with a stand-in MQTT broker; returns {topic ending: payload}."""
        sent = {}

        def publish(messages):
            if broker_down:
                raise ConnectionRefusedError("broker is down")
            for message in messages:
                sent[message["topic"]] = (json.loads(message["payload"]), message["retain"])

        with override_settings(SITEJANITOR_MQTT_HOST="broker"), mock.patch.object(events, "_publish", publish):
            ok = run(api, self.browser)
        return ok, sent

    def test_events_carry_all_rows_and_only_the_new_rows(self):
        api = self.make()
        ok, sent = self.crawl_with_events(api)
        self.assertTrue(ok)
        result, retained = sent["sitejanitor/docs/result"]
        self.assertEqual((result["count"], retained), (5, True))
        new, retained = sent["sitejanitor/docs/new"]
        self.assertEqual((new["count"], new["first"], new["replay"], retained), (5, True, False, False))

        # second crawl reaches one page further: 4 more documents
        api.paging, api.next_selector, api.page_limit = "next", "a.next", 2
        api.save()
        ok, sent = self.crawl_with_events(api)
        self.assertEqual(sent["sitejanitor/docs/result"][0]["count"], 9)
        new = sent["sitejanitor/docs/new"][0]
        self.assertEqual((new["count"], new["first"]), (4, False))
        self.assertEqual([row["text"] for row in new["rows"]], ["Document 5", "Document 6", "Document 7", "Document 8"])

        # third crawl finds nothing new: a result event, but no "new" event
        ok, sent = self.crawl_with_events(api)
        self.assertEqual(list(sent), ["sitejanitor/docs/result"])

    def test_a_failed_crawl_sends_an_error_event(self):
        api = self.make()
        run(api, self.browser)
        Site.broken = True
        ok, sent = self.crawl_with_events(api)
        self.assertFalse(ok)
        error = sent["sitejanitor/docs/error"][0]
        self.assertEqual((error["error"], error["cachedRows"]), ("The site answered with error 503.", 5))
        self.assertEqual(list(sent), ["sitejanitor/docs/error"])

    def test_a_broker_that_is_down_does_not_fail_the_crawl(self):
        api = self.make()
        with self.assertLogs("sitejanitor", level="WARNING") as logs:
            ok, sent = self.crawl_with_events(api, broker_down=True)
        self.assertTrue(ok)
        self.assertEqual(sent, {})
        self.assertEqual(api.latest.row_count, 5)
        self.assertIn("broker is down", " ".join(logs.output))

    # ── named fields and attributes ─────────────────────────────────────────

    FIELDS = [
        {"name": "price", "selector": ".price", "take": "text", "attr": "", "pattern": ""},
        {"name": "cents", "selector": ".price", "take": "attr", "attr": "data-cents", "pattern": ""},
        {"name": "euros", "selector": ".price", "take": "text", "attr": "", "pattern": "([0-9]+)\\."},
        {"name": "added", "selector": "time", "take": "attr", "attr": "datetime", "pattern": ""},
        {"name": "sku", "selector": "", "take": "attr", "attr": "data-sku", "pattern": ""},
        {"name": "picture", "selector": "img", "take": "image", "attr": "", "pattern": ""},
        {"name": "page", "selector": ".name", "take": "link", "attr": "", "pattern": ""},
        {"name": "missing", "selector": ".nope", "take": "text", "attr": "", "pattern": ""},
    ]

    def test_fields_take_text_attributes_links_and_parts_of_text(self):
        api = self.make("/shop?q=tents", selector="li.product", extra_fields=self.FIELDS)
        self.assertTrue(run(api, self.browser))
        first = api.latest.rows[0]
        self.assertEqual(first["price"], "EUR 199.99")
        self.assertEqual((first["cents"], first["euros"], first["added"], first["sku"]), ("19999", "199", "2026-03-01", "SKU-1"))
        self.assertEqual((first["picture"], first["page"]), (self.site + "/img/1.jpg", self.site + "/p/dome"))
        self.assertEqual(first["missing"], "")
        self.assertEqual(first["url"], self.site + "/p/dome")  # the built-in columns are still there

        csv = output.as_csv(api).splitlines()
        self.assertEqual(csv[0], "text,url,image,price,cents,euros,added,sku,picture,page,missing")
        self.assertEqual(len(csv), 3)
        self.assertEqual(output.as_dict(api)["rows"][1]["cents"], "34950")

    def test_filters_also_look_at_fields(self):
        api = self.make("/shop?q=tents", selector="li.product", extra_fields=self.FIELDS, keep="SKU-2")
        run(api, self.browser)
        self.assertEqual([row["sku"] for row in api.latest.rows], ["SKU-2"])

    def test_a_broken_field_is_reported(self):
        for fields in (
            [{"name": "x", "selector": "a[", "take": "text", "attr": "", "pattern": ""}],
            [{"name": "x", "selector": "", "take": "text", "attr": "", "pattern": "("}],
        ):
            api = self.make("/shop?q=tents", name=f"bad{len(Api.objects.all())}", selector="li.product", extra_fields=fields)
            self.assertFalse(run(api, self.browser))
            api.refresh_from_db()
            self.assertEqual(api.last_error, "The selector or a filter pattern is not valid.")

    def test_a_changed_field_value_counts_as_a_new_row(self):
        api = self.make("/shop?q=stoves", selector="li.product", extra_fields=self.FIELDS[:1])
        self.crawl_with_events(api)
        SHOP["stoves"][0] = ("Gas stove", "/p/gas", 3900, "2026-02-11")  # the price drops
        try:
            ok, sent = self.crawl_with_events(api)
        finally:
            SHOP["stoves"][0] = ("Gas stove", "/p/gas", 4500, "2026-02-11")
        new = sent["sitejanitor/docs/new"][0]
        self.assertEqual((new["count"], new["rows"][0]["price"]), (1, "EUR 39.00"))

    # ── changing parts of the address ───────────────────────────────────────

    def test_the_address_is_read_with_the_default_and_with_other_values(self):
        api = self.make("/shop?q={q}", selector="li.product a.name", params={"q": "tents"})
        self.assertTrue(run(api, self.browser))
        self.assertEqual([row["text"] for row in api.latest.rows], ["Dome tent", "Tunnel tent"])
        self.assertEqual(output.as_dict(api)["source"], self.site + "/shop?q=tents")

        variant = Variant.objects.create(api=api, key="k", params={"q": "stoves"})
        self.assertTrue(run_variant(variant, self.browser))
        body = output.as_dict(api, variant)
        self.assertEqual(([row["text"] for row in body["rows"]], body["params"]), (["Gas stove"], {"q": "stoves"}))
        self.assertEqual(body["source"], self.site + "/shop?q=stoves")
        # the API's own result is untouched
        self.assertEqual(api.latest.row_count, 2)
        self.assertEqual(len(output.as_dict(api)["rows"]), 2)

    def test_a_value_cannot_break_out_of_its_place_in_the_address(self):
        api = self.make("/shop?q={q}", selector="li.product a.name", params={"q": "tents"})
        variant = Variant.objects.create(api=api, key="k", params={"q": "stoves&q=tents#x"})
        self.assertFalse(run_variant(variant, self.browser))  # read as one odd search term: nothing found
        self.assertIn("Nothing on the page matched", variant.last_error)

    # ── signing in ──────────────────────────────────────────────────────────

    def login(self, password="s3cret!") -> Login:
        login, _ = logins.save_login(
            "members",
            {
                "url": self.site + "/login",
                "steps": [
                    {"action": "fill", "selector": "#user", "value": "ada"},
                    {"action": "fill", "selector": "#pass", "value": password, "secret": True},
                    {"action": "click", "selector": "button[type=submit]"},
                ],
            },
        )
        return login

    def test_signs_in_then_reuses_the_session(self):
        login = self.login()
        api = self.make("/private", login=login)
        self.assertTrue(run(api, self.browser))
        self.assertEqual([row["text"] for row in api.latest.rows], ["Members report", "Members minutes"])
        self.assertEqual(Site.sign_ins, 1)
        self.assertTrue(logins.session_path(login).exists())

        self.assertTrue(run(api, self.browser))
        self.assertEqual(Site.sign_ins, 1)  # no second sign-in: the stored session was used
        login.refresh_from_db()
        self.assertEqual(login.last_error, "")
        self.assertIsNotNone(login.last_ok_at)

    def test_signs_in_again_when_the_site_has_signed_us_out(self):
        api = self.make("/private", login=self.login())
        run(api, self.browser)
        Site.token = "t2"  # the site forgets every session
        self.assertTrue(run(api, self.browser))
        self.assertEqual(Site.sign_ins, 2)
        self.assertEqual(api.latest.row_count, 2)

    def test_a_wrong_password_is_reported_and_old_rows_stay(self):
        api = self.make("/private", login=self.login())
        run(api, self.browser)
        Site.token = "t2"
        logins.save_login(
            "members",
            {
                "url": self.site + "/login",
                "steps": [
                    {"action": "fill", "selector": "#user", "value": "ada"},
                    {"action": "fill", "selector": "#pass", "value": "wrong", "secret": True},
                    {"action": "press", "selector": "#pass", "key": "Enter"},
                ],
            },
        )
        api.refresh_from_db()
        self.assertFalse(run(api, self.browser))
        api.refresh_from_db()
        self.assertIn("still shows its sign-in form", api.last_error)
        self.assertEqual(api.latest.row_count, 2)
        self.assertEqual(Login.objects.get().last_error, api.last_error)

    def test_a_step_that_no_longer_fits_the_page_says_so(self):
        login = self.login()
        login.steps[2]["selector"] = "#gone"
        login.save()
        api = self.make("/private", login=login)
        self.assertFalse(run(api, self.browser))
        api.refresh_from_db()
        self.assertIn('Sign-in step 3: nothing on the page matches "#gone"', api.last_error)

    def test_without_a_sign_in_the_private_page_cannot_be_read(self):
        api = self.make("/private")
        self.assertFalse(run(api, self.browser))

    def test_the_password_is_stored_encrypted_and_never_described(self):
        login = self.login()
        self.assertNotIn("s3cret!", login.secrets)
        self.assertNotIn("s3cret!", json.dumps(login.steps))
        self.assertNotIn("s3cret!", json.dumps(logins.describe(login)))
        self.assertEqual(logins.unseal(login.secrets), {"1": "s3cret!"})

    def test_trying_a_sign_in_from_the_queue(self):
        login = self.login()
        job = jobs.enqueue(login=login, reason="test")
        self.assertTrue(jobs.work(jobs.claim("w1"), self.browser))
        job.refresh_from_db()
        self.assertEqual((job.status, Site.sign_ins), (Job.Status.DONE, 1))

        bad = self.login(password="nope")
        jobs.enqueue(login=bad, reason="test")
        self.assertFalse(jobs.work(jobs.claim("w1"), self.browser))
        self.assertIn("still shows its sign-in form", Job.objects.first().detail)

    # ── change check and adaptive frequency ─────────────────────────────────

    def test_change_check_skips_the_crawl_while_the_page_is_unchanged(self):
        api = self.make("/stable", change_check=True, schedule="every 10 minutes", forced=True)
        self.assertTrue(run(api, self.browser))  # first run: always in full
        api.refresh_from_db()
        self.assertEqual((api.results.count(), api.check_etag), (1, '"v1"'))

        self.assertTrue(run(api, self.browser))  # scheduled run, nothing changed
        api.refresh_from_db()
        self.assertEqual((api.results.count(), api.skipped_runs), (1, 1))
        self.assertIsNotNone(api.next_run_at)

        Site.version = 2  # the page changes
        self.assertTrue(run(api, self.browser))
        api.refresh_from_db()
        self.assertEqual((api.results.count(), api.skipped_runs, api.check_etag), (2, 1, '"v2"'))
        self.assertEqual(api.latest.rows[0]["text"], "Version 2")

    def test_run_now_ignores_the_change_check(self):
        api = self.make("/stable", change_check=True, forced=True)
        run(api, self.browser)
        api.refresh_from_db()
        api.forced = True  # what "Run now" sets
        run(api, self.browser)
        api.refresh_from_db()
        self.assertEqual((api.results.count(), api.skipped_runs), (2, 0))

    def test_change_check_without_validators_from_the_site_compares_the_page_itself(self):
        api = self.make("/about", selector="body", change_check=True, forced=True)
        run(api, self.browser)
        api.refresh_from_db()
        self.assertEqual((api.check_etag, len(api.check_hash)), ("", 64))
        run(api, self.browser)
        api.refresh_from_db()
        self.assertEqual(api.skipped_runs, 1)

    def test_adaptive_frequency_slows_down_and_recovers(self):
        api = self.make("/stable", adaptive=True, schedule="every 10 minutes")

        def gap():
            run(api, self.browser)
            api.refresh_from_db()
            return round((api.next_run_at - api.last_run_at).total_seconds() / 60)

        self.assertEqual(gap(), 10)  # first result
        self.assertEqual(gap(), 20)  # same rows again
        self.assertEqual(gap(), 40)
        self.assertEqual(gap(), 80)
        self.assertEqual(gap(), 80)  # never more than 8 times slower
        Site.version = 2
        self.assertEqual(gap(), 10)  # something changed: back to the schedule

    # ── the queue ───────────────────────────────────────────────────────────

    def test_scheduler_queues_what_is_due_and_a_worker_runs_it(self):
        from django.utils import timezone

        api = self.make(schedule="hourly", next_run_at=timezone.now(), forced=True)
        jobs.tick()
        jobs.tick()  # a second round does not queue it twice
        self.assertEqual(Job.objects.count(), 1)
        self.assertEqual(Job.objects.get().reason, "request")

        job = jobs.claim("w1")
        self.assertIsNone(jobs.claim("w2"))  # taken: no second worker gets it
        self.assertTrue(jobs.work(job, self.browser))
        job.refresh_from_db()
        self.assertEqual((job.status, job.worker), (Job.Status.DONE, "w1"))
        api.refresh_from_db()
        self.assertEqual(api.latest.row_count, 5)
        jobs.tick()
        self.assertEqual(Job.objects.count(), 1)  # not due again for an hour

    def test_a_watched_feed_triggers_a_crawl_when_it_lists_something_new(self):
        api = self.make(watch_url=self.site + "/feed.xml")
        jobs.tick()  # first look: only remembers what the feed lists
        self.assertEqual(Job.objects.count(), 0)
        with override_settings(SITEJANITOR_WATCH_SECONDS=0):
            jobs.tick()  # nothing new
            self.assertEqual(Job.objects.count(), 0)
            Site.feed_items = 3
            jobs.tick()
        self.assertEqual(Job.objects.get().api, api)
        self.assertTrue(jobs.work(jobs.claim(), self.browser))
