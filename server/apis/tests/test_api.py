import json
from datetime import timedelta

from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apis.models import Api, Result

KEY = "test-key-123"
RECIPE = {
    "url": "https://example.com/gear",
    "selector": "a.title",
    "filter": {"keep": "camp", "drop": "", "regex": False, "dedupe": True},
    "paging": {"mode": "next", "nextSelector": "a.next"},
    "pageLimit": 3,
    "schedule": "every 30 minutes",
}
ROWS = [
    {"text": "Camp Stove", "url": "https://example.com/p/1", "image": ""},
    {"text": 'Tent, "big"', "url": "https://example.com/p/2", "image": "https://example.com/2.jpg"},
]


@override_settings(SITEJANITOR_API_KEY=KEY)
class ApiTestCase(TestCase):
    def setUp(self):
        self.auth = {"HTTP_X_API_KEY": KEY}

    def put(self, name="gear", recipe=None, **headers):
        return self.client.put(
            f"/api/apis/{name}", json.dumps(recipe or RECIPE), content_type="application/json", **(headers or self.auth)
        )


class AuthTests(ApiTestCase):
    def test_health_needs_no_key_and_reveals_nothing(self):
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["app"], "SiteJanitor")
        self.assertNotIn(KEY, response.content.decode())

    def test_everything_else_needs_the_key(self):
        Api.objects.create(name="gear", url="https://example.com", selector="a")
        for method, path in [
            ("get", "/api/apis"), ("get", "/api/apis/gear"), ("put", "/api/apis/gear"), ("patch", "/api/apis/gear"),
            ("delete", "/api/apis/gear"), ("post", "/api/apis/gear/run"), ("get", "/api/schedule?text=hourly"),
            ("get", "/data/gear.json"), ("get", "/data/gear.csv"), ("get", "/data/gear.rss"),
        ]:
            with self.subTest(f"{method} {path}"):
                self.assertEqual(getattr(self.client, method)(path).status_code, 401)
                self.assertEqual(getattr(self.client, method)(path, HTTP_X_API_KEY="wrong").status_code, 401)
        self.assertTrue(Api.objects.filter(name="gear").exists())

    def test_key_as_bearer_token_or_query_parameter(self):
        self.assertEqual(self.client.get("/api/apis", HTTP_AUTHORIZATION=f"Bearer {KEY}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/apis?key={KEY}").status_code, 200)

    def test_post_with_key_passes_csrf_checks(self):
        Api.objects.create(name="gear", url="https://example.com", selector="a")
        strict = Client(enforce_csrf_checks=True)
        self.assertEqual(strict.post("/api/apis/gear/run", **self.auth).status_code, 202)


class RecipeTests(ApiTestCase):
    def test_create_then_replace(self):
        response = self.put()
        self.assertEqual(response.status_code, 201)
        body = response.json()
        self.assertEqual(body["scheduleDescription"], "Every 30 minutes")
        self.assertEqual(body["state"], "queued")  # crawled straight away
        self.assertEqual(body["endpoints"]["json"], "http://testserver/data/gear.json")

        api = Api.objects.get(name="gear")
        self.assertEqual((api.selector, api.keep, api.paging, api.next_selector, api.page_limit),
                         ("a.title", "camp", "next", "a.next", 3))
        self.assertLessEqual(api.next_run_at, timezone.now())

        changed = {**RECIPE, "selector": "h2", "paging": {"mode": "none"}, "pageLimit": 9, "schedule": ""}
        self.assertEqual(self.put(recipe=changed).status_code, 200)
        api.refresh_from_db()
        self.assertEqual((api.selector, api.paging, api.page_limit, api.next_selector), ("h2", "none", 1, ""))
        self.assertEqual(Api.objects.count(), 1)

    def test_rejects_bad_recipes_with_a_readable_reason(self):
        bad = {
            "name": ("Bad Name!", RECIPE),
            "address": ("ok", {**RECIPE, "url": "file:///etc/passwd"}),
            "address2": ("ok", {**RECIPE, "url": "javascript:alert(1)"}),
            "selector": ("ok", {**RECIPE, "selector": "  "}),
            "schedule": ("ok", {**RECIPE, "schedule": "whenever"}),
            "too often": ("ok", {**RECIPE, "schedule": "every 5 seconds"}),
            "page limit": ("ok", {**RECIPE, "pageLimit": 9999}),
            "page limit type": ("ok", {**RECIPE, "pageLimit": "3"}),
            "next link": ("ok", {**RECIPE, "paging": {"mode": "next", "nextSelector": ""}}),
            "paging mode": ("ok", {**RECIPE, "paging": {"mode": "teleport"}}),
            "long": ("ok", {**RECIPE, "selector": "a" * 3000}),
            "types": ("ok", {**RECIPE, "selector": ["a"]}),
        }
        for label, (name, recipe) in bad.items():
            with self.subTest(label):
                response = self.put(name=name, recipe=recipe)
                self.assertIn(response.status_code, (400, 404))  # 404: the name is not even a valid address
                if response.status_code == 400:
                    self.assertTrue(response.json()["error"])
        self.assertEqual(Api.objects.count(), 0)

    def test_rejects_broken_json(self):
        response = self.client.put("/api/apis/gear", "{nope", content_type="application/json", **self.auth)
        self.assertEqual(response.status_code, 400)

    def test_list_patch_run_delete(self):
        self.put()
        self.assertEqual([a["name"] for a in self.client.get("/api/apis", **self.auth).json()["apis"]], ["gear"])

        Api.objects.update(next_run_at=None)
        patch = lambda body: self.client.patch(  # noqa: E731
            "/api/apis/gear", json.dumps(body), content_type="application/json", **self.auth)

        response = patch({"schedule": "every day at 08:00"})
        self.assertEqual(response.json()["scheduleDescription"], "Every day at 08:00")
        self.assertIsNotNone(response.json()["nextRunAt"])
        self.assertEqual(patch({"schedule": "gibberish"}).status_code, 400)

        self.assertIsNone(patch({"enabled": False}).json()["nextRunAt"])  # paused: not scheduled
        self.assertIsNotNone(patch({"enabled": True}).json()["nextRunAt"])
        self.assertEqual(patch({"pageLimit": 7}).json()["pageLimit"], 7)

        Api.objects.update(next_run_at=None)
        self.assertEqual(self.client.post("/api/apis/gear/run", **self.auth).status_code, 202)
        self.assertLessEqual(Api.objects.get().next_run_at, timezone.now())

        self.assertEqual(self.client.delete("/api/apis/gear", **self.auth).status_code, 200)
        self.assertEqual(self.client.get("/api/apis/gear", **self.auth).status_code, 404)

    def test_schedule_preview(self):
        ok = self.client.get("/api/schedule", {"text": "weekdays at 7am"}, **self.auth)
        self.assertEqual(ok.json()["description"], "Weekdays at 07:00")
        self.assertTrue(ok.json()["nextRunAt"])
        bad = self.client.get("/api/schedule", {"text": "sometimes"}, **self.auth)
        self.assertEqual(bad.status_code, 400)
        self.assertIn("every 30 minutes", bad.json()["error"])


class DataTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.api = Api.objects.create(name="gear", url="https://example.com/gear", selector="a",
                                      last_ok_at=timezone.now())
        self.result = Result.objects.create(api=self.api, rows=ROWS, row_count=2, pages=1)

    def test_json(self):
        response = self.client.get("/data/gear.json", **self.auth)
        body = response.json()
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual((body["name"], body["count"], body["stale"], body["lastError"]), ("gear", 2, False, None))
        self.assertEqual(body["rows"], ROWS)

    def test_csv(self):
        response = self.client.get("/data/gear.csv", **self.auth)
        self.assertEqual(
            response.content.decode(),
            'text,url,image\r\nCamp Stove,https://example.com/p/1,\r\n'
            '"Tent, ""big""",https://example.com/p/2,https://example.com/2.jpg\r\n',
        )

    def test_rss(self):
        response = self.client.get("/data/gear.rss", **self.auth)
        text = response.content.decode()
        self.assertIn("application/rss+xml", response["Content-Type"])
        self.assertIn("<title>Camp Stove</title><link>https://example.com/p/1</link>", text)
        self.assertIn('Tent, "big"', text)
        import xml.dom.minidom
        xml.dom.minidom.parseString(text)  # well-formed

    def test_rss_escapes_markup(self):
        self.result.rows = [{"text": "<script>x</script> & co", "url": "https://example.com/?a=1&b=2", "image": ""}]
        self.result.save()
        text = self.client.get("/data/gear.rss", **self.auth).content.decode()
        self.assertNotIn("<script>", text)
        self.assertIn("&lt;script&gt;x&lt;/script&gt; &amp; co", text)

    def test_cached_rows_are_served_and_flagged_when_the_source_fails(self):
        Api.objects.filter(pk=self.api.pk).update(last_error="The site answered with error 503.")
        response = self.client.get("/data/gear.json", **self.auth)
        body = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["X-SiteJanitor-Stale"], "1")
        self.assertEqual((body["stale"], body["lastError"], body["count"]),
                         (True, "The site answered with error 503.", 2))

    def test_no_data_yet(self):
        Api.objects.create(name="fresh", url="https://example.com", selector="a")
        self.assertEqual(self.client.get("/data/fresh.json", **self.auth).status_code, 503)
        self.assertEqual(self.client.get("/data/unknown.json", **self.auth).status_code, 404)
        self.assertEqual(self.client.get("/data/gear.xml", **self.auth).status_code, 404)

    def test_max_age_requests_a_refresh_only_when_data_is_old(self):
        Api.objects.filter(pk=self.api.pk).update(next_run_at=None)
        self.client.get("/data/gear.json?maxAge=600", **self.auth)
        self.assertIsNone(Api.objects.get(pk=self.api.pk).next_run_at)

        Result.objects.update(fetched_at=timezone.now() - timedelta(hours=1))
        response = self.client.get("/data/gear.json?maxAge=600", **self.auth)
        self.assertEqual(response.json()["count"], 2)  # answered at once with what we have
        self.assertIsNotNone(Api.objects.get(pk=self.api.pk).next_run_at)


class CorsTests(ApiTestCase):
    def test_browser_extensions_may_call_the_api(self):
        for origin in ("moz-extension://0a1b2c3d-1111-2222-3333-444455556666", "chrome-extension://abcdefghijklmnop"):
            with self.subTest(origin):
                preflight = self.client.options("/api/apis/gear", HTTP_ORIGIN=origin,
                                                HTTP_ACCESS_CONTROL_REQUEST_METHOD="PUT")
                self.assertEqual(preflight.status_code, 204)
                self.assertEqual(preflight["Access-Control-Allow-Origin"], origin)
                self.assertIn("X-API-Key", preflight["Access-Control-Allow-Headers"])
                actual = self.client.get("/api/apis", HTTP_ORIGIN=origin, **self.auth)
                self.assertEqual(actual["Access-Control-Allow-Origin"], origin)

    def test_web_pages_may_not(self):
        for origin in ("https://evil.example", "null", "moz-extension://x/../../evil"):
            with self.subTest(origin):
                response = self.client.get("/api/apis", HTTP_ORIGIN=origin, **self.auth)
                self.assertNotIn("Access-Control-Allow-Origin", response)
        # and never for the data endpoints or the console
        response = self.client.get("/data/x.json", HTTP_ORIGIN="chrome-extension://abcdefghijklmnop")
        self.assertNotIn("Access-Control-Allow-Origin", response)


class ConsoleTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        Api.objects.create(name="gear", url="https://example.com/gear", selector="a", schedule="hourly")

    def sign_in(self):
        return self.client.post("/login", {"key": KEY})

    def test_console_is_closed_without_the_key(self):
        page = self.client.get("/").content.decode()
        self.assertIn("Sign in", page)
        self.assertNotIn("gear", page)
        self.assertNotIn(KEY, page)
        self.client.post("/console/gear/delete")
        self.assertTrue(Api.objects.filter(name="gear").exists())

    def test_wrong_key_does_not_sign_in(self):
        with self.settings(SITEJANITOR_API_KEY=KEY):
            import apis.console_views as views
            original, views.time.sleep = views.time.sleep, lambda s: None
            try:
                self.client.post("/login", {"key": "nope"})
            finally:
                views.time.sleep = original
        self.assertIn("Sign in", self.client.get("/").content.decode())

    def test_sign_in_shows_apis_and_buttons_work(self):
        self.sign_in()
        page = self.client.get("/").content.decode()
        self.assertIn("gear", page)
        self.assertIn("Every hour", page)
        self.assertIn("http://testserver/data/gear.json", page)

        self.client.post("/console/gear/schedule", {"schedule": "every day at 06:00"})
        self.assertEqual(Api.objects.get().schedule, "every day at 06:00")
        response = self.client.post("/console/gear/schedule", {"schedule": "nonsense"}, follow=True)
        self.assertIn("could not read that as a schedule", response.content.decode())
        self.assertEqual(Api.objects.get().schedule, "every day at 06:00")

        self.client.post("/console/gear/pause")
        self.assertFalse(Api.objects.get().enabled)
        self.client.post("/console/gear/resume")
        self.assertTrue(Api.objects.get().enabled)
        self.client.post("/console/gear/run")
        self.assertLessEqual(Api.objects.get().next_run_at, timezone.now())

        # a signed-in console may open the data links without the key in the address
        Result.objects.create(api=Api.objects.get(), rows=ROWS, row_count=2)
        self.assertEqual(self.client.get("/data/gear.json").status_code, 200)

        self.client.post("/console/gear/delete")
        self.assertFalse(Api.objects.exists())

    def test_console_buttons_are_protected_against_cross_site_requests(self):
        strict = Client(enforce_csrf_checks=True)
        strict.get("/")  # sets the CSRF cookie
        token = strict.cookies["csrftoken"].value
        strict.post("/login", {"key": KEY, "csrfmiddlewaretoken": token})
        self.assertEqual(strict.post("/console/gear/delete").status_code, 403)  # no token: refused
        self.assertTrue(Api.objects.filter(name="gear").exists())

    def test_sign_out(self):
        self.sign_in()
        self.client.post("/logout")
        self.assertIn("Sign in", self.client.get("/").content.decode())
