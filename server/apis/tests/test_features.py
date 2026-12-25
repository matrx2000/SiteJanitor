"""Fields, changing address parts, sign-ins, the queue and the extra triggers: everything that needs no browser."""

import json
from datetime import timedelta
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone

from apis import jobs, logins, services, watch
from apis.models import Api, Job, Login, Result, Variant

ADMIN = "admin-key-123"
FLOW = "flow-key-456"
RECIPE = {"url": "https://example.com/gear", "selector": "li.product", "schedule": "every 30 minutes"}
FIELD = {"name": "price", "selector": ".price", "take": "text"}
ROWS = [{"text": "Tent", "url": "https://example.com/p/1", "image": "", "price": "19.99"}]
LOGIN = {
    "url": "https://example.com/login",
    "steps": [
        {"action": "fill", "selector": "#user", "value": "ada", "label": "User"},
        {"action": "fill", "selector": "#pass", "value": "s3cret!", "secret": True},
        {"action": "click", "selector": "button"},
    ],
}


@override_settings(SITEJANITOR_API_KEY=ADMIN, SITEJANITOR_FLOW_KEY=FLOW)
class Base(TestCase):
    def setUp(self):
        self.admin = {"HTTP_X_API_KEY": ADMIN}
        self.flow = {"HTTP_X_API_KEY": FLOW}

    def put(self, path, body, auth=None):
        return self.client.put(path, json.dumps(body), content_type="application/json", **(auth or self.admin))

    def publish(self, name="gear", **changes):
        return self.put(f"/api/apis/{name}", {**RECIPE, **changes})


class FieldTests(Base):
    def test_fields_are_stored_and_described(self):
        response = self.publish(fields=[FIELD, {"name": "sku", "selector": "", "take": "attr", "attr": "data-sku", "pattern": "\\d+"}])
        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.json()["fields"],
            [
                {"name": "price", "selector": ".price", "take": "text", "attr": "", "pattern": ""},
                {"name": "sku", "selector": "", "take": "attr", "attr": "data-sku", "pattern": "\\d+"},
            ],
        )

    def test_bad_fields_are_refused_with_a_reason(self):
        cases = [
            ([{**FIELD, "name": "Price"}], "not a usable field name"),
            ([{**FIELD, "name": "url"}], "taken by SiteJanitor"),
            ([FIELD, FIELD], "two fields called"),
            ([{**FIELD, "take": "everything"}], '"take" must be one of'),
            ([{"name": "sku", "take": "attr"}], "name the attribute"),
            ([{"name": "sku", "take": "attr", "attr": "on click"}], "name the attribute"),
            ("price", "must be a list"),
            ([FIELD] * 21, "at most 20"),
        ]
        for fields, reason in cases:
            with self.subTest(reason=reason):
                response = self.publish(fields=fields)
                self.assertEqual(response.status_code, 400)
                self.assertIn(reason, response.json()["error"])
        self.assertFalse(Api.objects.exists())

    def test_named_fields_become_columns(self):
        self.publish(fields=[FIELD])
        Result.objects.create(api=Api.objects.get(), rows=ROWS, row_count=1)
        csv = self.client.get("/data/gear.csv", **self.flow).content.decode()
        self.assertEqual(csv, "text,url,price\r\nTent,https://example.com/p/1,19.99\r\n")
        self.assertEqual(self.client.get("/data/gear.json", **self.flow).json()["rows"], ROWS)


class AddressPartTests(Base):
    def setUp(self):
        super().setUp()
        self.publish(name="search", url="https://example.com/find?q={q}&page={page}", params={"q": "tents", "page": 1})
        self.api = Api.objects.get()
        Result.objects.create(api=self.api, rows=ROWS, row_count=1)
        Api.objects.update(next_run_at=None, forced=False)

    def test_every_changing_part_needs_a_default(self):
        response = self.publish(name="x", url="https://example.com/find?q={q}")
        self.assertIn('default value for "{q}"', response.json()["error"])
        response = self.publish(name="x", url="https://example.com/find?k={key}", params={"key": "1"})
        self.assertIn('cannot be called "key"', response.json()["error"])
        self.assertEqual(self.api.params, {"q": "tents", "page": "1"})

    def test_values_are_put_into_the_address_safely(self):
        self.assertEqual(services.resolve_url(self.api), "https://example.com/find?q=tents&page=1")
        self.assertEqual(
            services.resolve_url(self.api, {"q": "big tents & more/…"}),
            "https://example.com/find?q=big%20tents%20%26%20more%2F%E2%80%A6&page=1",
        )

    def test_default_values_are_the_apis_own_result(self):
        body = self.client.get("/data/search.json?q=tents", **self.flow).json()
        self.assertEqual((body["rows"], body["params"]), (ROWS, {"q": "tents", "page": "1"}))
        self.assertFalse(Variant.objects.exists())
        self.assertFalse(Job.objects.exists())

    def test_other_values_are_crawled_on_demand_and_cached(self):
        response = self.client.get("/data/search.json?q=stoves&wait=0", **self.flow)
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["status"], "fetching")
        variant = Variant.objects.get()
        self.assertEqual(variant.params, {"q": "stoves", "page": "1"})
        job = Job.objects.get()
        self.assertEqual((job.api, job.variant, job.reason, job.status), (self.api, variant, "read", "queued"))

        self.client.get("/data/search.json?q=stoves&wait=0", **self.flow)  # asking again queues nothing new
        self.assertEqual(Job.objects.count(), 1)

        # the worker delivers
        rows = [{"text": "Gas stove", "url": "https://example.com/p/9", "image": ""}]
        Result.objects.create(api=self.api, variant=variant, rows=rows, row_count=1)
        Job.objects.update(status=Job.Status.DONE)
        Variant.objects.update(last_run_at=timezone.now())
        body = self.client.get("/data/search.json?q=stoves", **self.flow).json()
        self.assertEqual((body["rows"], body["params"]["q"]), (rows, "stoves"))
        self.assertEqual(body["source"], "https://example.com/find?q=stoves&page=1")
        self.assertEqual(Job.objects.count(), 1)  # fresh enough: served from cache
        self.assertEqual(self.client.get("/data/search.json", **self.flow).json()["rows"], ROWS)  # own result untouched

    def test_cached_values_are_refreshed_in_the_background_when_old(self):
        variant = Variant.objects.create(api=self.api, key="x", params={"q": "stoves", "page": "1"})
        with mock.patch("apis.api_views.hashlib.sha1") as sha1:
            sha1.return_value.hexdigest.return_value = "x"
            Result.objects.create(api=self.api, variant=variant, rows=ROWS, row_count=1, fetched_at=timezone.now() - timedelta(hours=3))
            response = self.client.get("/data/search.json?q=stoves", **self.flow)
        self.assertEqual(response.status_code, 200)  # answered at once with what there is
        self.assertEqual(Job.objects.get().variant, variant)

    def test_a_failed_read_says_why(self):
        self.client.get("/data/search.json?q=nothing&wait=0", **self.flow)
        Variant.objects.update(last_error="Nothing on the page matched the selector.", last_run_at=timezone.now())
        Job.objects.update(status=Job.Status.FAILED)
        response = self.client.get("/data/search.json?q=nothing&wait=0", **self.flow)
        self.assertEqual(response.status_code, 502)
        self.assertIn("Nothing on the page matched", response.json()["error"])

    def test_a_flow_cannot_flood_the_queue(self):
        for n in range(jobs.MAX_OPEN_READS_PER_API):
            self.assertEqual(self.client.get(f"/data/search.json?q=v{n}&wait=0", **self.flow).status_code, 202)
        self.assertEqual(self.client.get("/data/search.json?q=one-more&wait=0", **self.flow).status_code, 429)
        self.assertEqual(Job.objects.count(), jobs.MAX_OPEN_READS_PER_API)

    def test_only_so_many_value_combinations_are_remembered(self):
        with self.settings(SITEJANITOR_MAX_VARIANTS=3):
            for n in range(5):
                Job.objects.all().delete()
                self.client.get(f"/data/search.json?q=v{n}&wait=0", **self.flow)
        self.assertEqual(sorted(v.params["q"] for v in Variant.objects.all()), ["v2", "v3", "v4"])

    def test_a_changed_recipe_forgets_the_cached_values(self):
        self.client.get("/data/search.json?q=stoves&wait=0", **self.flow)
        self.publish(name="search", url="https://example.com/find?q={q}", params={"q": "tents"})
        self.assertFalse(Variant.objects.exists())


class LoginApiTests(Base):
    def test_a_sign_in_is_saved_tested_and_never_gives_its_password_back(self):
        response = self.put("/api/logins/members", LOGIN)
        self.assertEqual(response.status_code, 201)
        self.assertNotIn("s3cret!", response.content.decode())
        login = Login.objects.get()
        self.assertNotIn("s3cret!", login.secrets + json.dumps(login.steps))
        self.assertEqual(logins.unseal(login.secrets), {"1": "s3cret!"})
        self.assertEqual(Job.objects.get().kind, Job.Kind.LOGIN)  # tried straight away

        listed = self.client.get("/api/logins", **self.admin)
        self.assertNotIn("s3cret!", listed.content.decode())
        self.assertEqual(listed.json()["logins"][0]["steps"][1], {"action": "fill", "selector": "#pass", "secret": True})
        self.assertTrue(self.client.get("/api/logins/members", **self.admin).json()["testing"])

    def test_the_flow_key_cannot_even_look_at_sign_ins(self):
        self.put("/api/logins/members", LOGIN)
        self.assertEqual(self.client.get("/api/logins", **self.flow).status_code, 403)
        self.assertEqual(self.client.get("/api/logins/members", **self.flow).status_code, 403)
        self.assertEqual(self.put("/api/logins/other", LOGIN, auth=self.flow).status_code, 403)
        self.assertEqual(self.client.post("/api/logins/members/test", **self.flow).status_code, 403)
        self.assertEqual(self.client.get("/api/logins").status_code, 401)

    def test_bad_sign_ins_are_refused(self):
        cases = [
            ({**LOGIN, "url": "javascript:alert(1)"}, "must start with http"),
            ({**LOGIN, "steps": []}, "at least one step"),
            ({**LOGIN, "steps": [{"action": "eval", "selector": "x"}]}, "fill, click or press"),
            ({**LOGIN, "steps": [{"action": "click", "selector": " "}]}, "which element"),
            ({**LOGIN, "steps": [{"action": "fill", "selector": "#p", "secret": True}]}, "without a value"),
            ({**LOGIN, "steps": [{"action": "press", "selector": "#p", "key": "F12"}]}, "can press Enter or Tab"),
            ({**LOGIN, "steps": [LOGIN["steps"][2]] * 31}, "at most 30"),
        ]
        for body, reason in cases:
            with self.subTest(reason=reason):
                response = self.put("/api/logins/members", body)
                self.assertEqual(response.status_code, 400)
                self.assertIn(reason, response.json()["error"])
        self.assertFalse(Login.objects.exists())

    def test_an_api_uses_a_sign_in_by_name(self):
        self.put("/api/logins/members", LOGIN)
        self.assertIn('no sign-in called "nope"', self.publish(login="nope").json()["error"])
        self.assertEqual(self.publish(login="members").json()["login"], "members")
        self.assertEqual(self.client.get("/api/logins", **self.admin).json()["logins"][0]["usedBy"], ["gear"])

        self.assertEqual(self.client.delete("/api/logins/members", **self.admin).status_code, 200)
        self.assertIsNone(self.client.get("/api/apis/gear", **self.admin).json()["login"])  # the API stays

    def test_a_password_sealed_with_another_key_is_reported_not_guessed(self):
        self.put("/api/logins/members", LOGIN)
        with self.settings(SITEJANITOR_LOGIN_SECRET="a different key"):
            with self.assertRaisesMessage(logins.LoginError, "cannot be read"):
                logins.unseal(Login.objects.get().secrets)

    def test_console_lists_sign_ins_without_secrets_and_can_try_and_delete_them(self):
        self.put("/api/logins/members", LOGIN)
        Job.objects.all().delete()
        self.client.post("/console/login/members/delete")  # not signed in: nothing happens
        self.assertTrue(Login.objects.exists())
        self.client.post("/login", {"key": ADMIN})
        page = self.client.get("/").content.decode()
        self.assertIn("members", page)
        self.assertNotIn("s3cret!", page)
        self.client.post("/console/login/members/test")
        self.assertEqual(Job.objects.get().login.name, "members")
        self.client.post("/console/login/members/delete")
        self.assertFalse(Login.objects.exists())


class QueueTests(Base):
    def setUp(self):
        super().setUp()
        self.api = Api.objects.create(name="gear", url="https://example.com/gear", selector="a", schedule="hourly")

    def test_only_due_apis_are_queued_and_only_once(self):
        Api.objects.create(name="later", url="https://example.com/", selector="a", next_run_at=timezone.now() + timedelta(hours=1))
        Api.objects.create(name="manual", url="https://example.com/", selector="a")
        jobs.tick()
        self.assertFalse(Job.objects.exists())

        Api.objects.filter(name="gear").update(next_run_at=timezone.now())
        jobs.tick()
        jobs.tick()
        job = Job.objects.get()
        self.assertEqual((job.api, job.reason, job.status), (self.api, "schedule", "queued"))

    def test_a_job_goes_to_exactly_one_worker_oldest_first(self):
        other = Api.objects.create(name="other", url="https://example.com/", selector="a")
        first, second = jobs.enqueue(api=self.api, reason="request"), jobs.enqueue(api=other, reason="request")
        self.assertEqual(jobs.enqueue(api=self.api, reason="request"), first)  # already waiting
        self.assertEqual(jobs.claim("w1").pk, first.pk)
        self.assertEqual(jobs.claim("w2").pk, second.pk)
        self.assertIsNone(jobs.claim("w3"))
        self.assertEqual(sorted(Job.objects.values_list("worker", flat=True)), ["w1", "w2"])

    def test_a_job_whose_worker_died_is_given_up_and_its_api_freed(self):
        Api.objects.update(running=True, next_run_at=timezone.now())
        job = jobs.enqueue(api=self.api, reason="schedule")
        jobs.claim("w1")
        jobs.tick()
        self.assertEqual(Job.objects.get().status, Job.Status.RUNNING)  # still within its time

        Job.objects.update(started_at=timezone.now() - timedelta(hours=2))
        jobs.tick()
        job.refresh_from_db()
        self.assertEqual((job.status, job.detail), (Job.Status.FAILED, "The worker stopped before this finished."))
        api = Api.objects.get()
        self.assertFalse(api.running)
        self.assertIn("interrupted", api.last_error)
        self.assertGreater(api.next_run_at, timezone.now())  # back on its schedule

    def test_the_queue_can_be_looked_at(self):
        jobs.enqueue(api=self.api, reason="request")
        body = self.client.get("/api/jobs", **self.flow).json()
        self.assertEqual((body["waiting"], body["running"]), (1, 0))
        self.assertEqual((body["jobs"][0]["target"], body["jobs"][0]["status"]), ("gear", "queued"))

    def test_old_finished_jobs_are_cleared_out(self):
        old = jobs.enqueue(api=self.api)
        Job.objects.filter(pk=old.pk).update(status=Job.Status.DONE, finished_at=timezone.now() - timedelta(days=30))
        jobs.tick()
        self.assertFalse(Job.objects.exists())


class TriggerTests(Base):
    def setUp(self):
        super().setUp()
        self.publish(schedule="every 10 minutes", adaptive=True, changeCheck=True, watch="https://example.com/feed.xml")
        self.api = Api.objects.get()

    def test_trigger_options_are_stored_and_described(self):
        body = self.client.get("/api/apis/gear", **self.flow).json()
        self.assertEqual((body["adaptive"], body["changeCheck"], body["watch"]), (True, True, "https://example.com/feed.xml"))
        self.assertEqual(body["scheduleDescription"], "Every 10 minutes")

        patch = json.dumps({"adaptive": False, "changeCheck": False, "watch": ""})
        body = self.client.patch("/api/apis/gear", patch, content_type="application/json", **self.admin).json()
        self.assertEqual((body["adaptive"], body["changeCheck"], body["watch"]), (False, False, None))
        self.assertIn("must start with http", self.publish(watch="ftp://example.com/feed").json()["error"])

    def test_adaptive_pace_doubles_up_to_a_limit(self):
        now = timezone.now()
        for runs, minutes in ((0, 10), (1, 20), (2, 40), (3, 80), (9, 80)):
            self.api.unchanged_runs = runs
            self.assertEqual(round((services.next_run(self.api, after=now) - now).total_seconds() / 60), minutes)
        self.assertEqual(
            services.describe_schedule(self.api),
            "Every 10 minutes, slowed to every 80 minutes (nothing changed in the last 9 runs)",
        )

    def test_adaptive_leaves_clock_schedules_alone(self):
        self.api.schedule, self.api.unchanged_runs = "every day at 08:00", 5
        self.assertEqual(services.pace(self.api), 1)
        self.assertEqual(services.describe_schedule(self.api), "Every day at 08:00")

    def test_console_options_form(self):
        self.put("/api/logins/members", LOGIN)
        self.client.post("/login", {"key": ADMIN})
        self.client.post("/console/gear/options", {"adaptive": "on", "watch": "", "login": "members"})
        api = Api.objects.get()
        self.assertEqual((api.adaptive, api.change_check, api.watch_url, api.login.name), (True, False, "", "members"))
        page = self.client.get("/").content.decode()
        self.assertIn("Triggers and sign-in", page)

    def test_a_feed_is_recognised_by_what_it_lists_not_by_its_bytes(self):
        feed = b"<rss><channel><lastBuildDate>Mon</lastBuildDate><item><link>http://x/1</link><guid>1</guid></item><item><link>http://x/2</link></item></channel></rss>"
        same = b"<rss><channel><lastBuildDate>Tue</lastBuildDate>\n<item><link>http://x/2</link></item>\n<item><link> http://x/1 </link><guid>1</guid></item></channel></rss>"
        more = feed.replace(b"</channel>", b"<item><link>http://x/3</link></item></channel>")
        self.assertEqual(watch.feed_signature(feed), watch.feed_signature(same))
        self.assertNotEqual(watch.feed_signature(feed), watch.feed_signature(more))

        sitemap = b"<urlset><url><loc>http://x/a</loc><lastmod>2026-01-01</lastmod></url></urlset>"
        self.assertNotEqual(watch.feed_signature(sitemap), watch.feed_signature(sitemap.replace(b"01-01", b"01-02")))
        atom = b'<feed><entry><id>1</id><link href="http://x/1"/></entry></feed>'
        self.assertNotEqual(watch.feed_signature(atom), watch.feed_signature(atom.replace(b"x/1", b"x/2")))

    def test_a_feed_that_cannot_be_read_never_triggers(self):
        with mock.patch.object(watch, "fetch", side_effect=watch.Unreachable("down")):
            self.assertFalse(watch.feed_changed(self.api))
        self.assertIsNotNone(self.api.watch_checked_at)

    def test_only_web_addresses_are_looked_at(self):
        with self.assertRaises(watch.Unreachable):
            watch.fetch("file:///etc/passwd")

    def test_a_paused_api_is_not_triggered_by_its_feed(self):
        Api.objects.update(enabled=False, next_run_at=None, forced=False)
        with mock.patch.object(watch, "feed_changed", return_value=True) as look:
            jobs.tick()
        self.assertEqual(look.call_count, 0)
        self.assertFalse(Job.objects.exists())
