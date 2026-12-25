"""The flow key, derived datasets, replay and the on-read refresh limit."""

import json
import tempfile
from datetime import timedelta
from pathlib import Path
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone

from apis import events
from apis.models import Api, Derived, Result

ADMIN = "admin-key-123"
FLOW = "flow-key-456"
ROWS = [
    {"text": "Camp Stove", "url": "https://example.com/p/1", "image": ""},
    {"text": "Tent", "url": "https://example.com/p/2", "image": ""},
]


@override_settings(SITEJANITOR_API_KEY=ADMIN, SITEJANITOR_FLOW_KEY=FLOW)
class FlowTestCase(TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        override = override_settings(RESULTS_DIR=Path(self.folder.name))
        override.enable()
        self.addCleanup(override.disable)

        self.admin = {"HTTP_X_API_KEY": ADMIN}
        self.flow = {"HTTP_X_API_KEY": FLOW}
        self.api = Api.objects.create(name="gear", url="https://example.com/gear", selector="a", schedule="hourly")
        Result.objects.create(api=self.api, rows=ROWS, row_count=2)

    def put(self, name, body, auth=None):
        return self.client.put(
            f"/api/derived/{name}", json.dumps(body), content_type="application/json", **(auth or self.flow)
        )


class FlowKeyTests(FlowTestCase):
    def test_flow_key_can_read_everything(self):
        for path in ("/api/apis", "/api/apis/gear", "/api/schedule?text=hourly", "/data/gear.json", "/data/gear.csv"):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path, **self.flow).status_code, 200)
        self.assertEqual(self.client.get(f"/data/gear.rss?key={FLOW}").status_code, 200)

    def test_flow_key_cannot_change_apis_or_start_crawls(self):
        before = Api.objects.values().get()
        recipe = json.dumps({"url": "https://evil.example/", "selector": "a"})
        attempts = [
            self.client.put("/api/apis/gear", recipe, content_type="application/json", **self.flow),
            self.client.put("/api/apis/another", recipe, content_type="application/json", **self.flow),
            self.client.patch("/api/apis/gear", json.dumps({"enabled": False}), content_type="application/json", **self.flow),
            self.client.delete("/api/apis/gear", **self.flow),
            self.client.post("/api/apis/gear/run", **self.flow),
            self.client.post("/api/apis/gear/replay", **self.flow),
        ]
        for response in attempts:
            self.assertEqual(response.status_code, 403)
            self.assertIn("flow key can only read", response.json()["error"])
        self.assertEqual(Api.objects.values().get(), before)
        self.assertEqual(Api.objects.count(), 1)

    def test_flow_key_does_not_open_the_console(self):
        self.client.post("/login", {"key": FLOW})
        page = self.client.get("/").content.decode()
        self.assertIn("Sign in", page)
        self.assertNotIn(ADMIN, page)

    def test_the_two_keys_are_told_apart_and_a_wrong_key_gets_401(self):
        self.assertEqual(self.client.post("/api/apis/gear/run", **self.admin).status_code, 202)
        self.assertEqual(self.client.post("/api/apis/gear/run", HTTP_X_API_KEY="nope").status_code, 401)
        self.assertEqual(self.client.get("/api/derived").status_code, 401)
        self.assertEqual(self.put("x", [], auth={"HTTP_X_API_KEY": "nope"}).status_code, 401)

    def test_an_empty_flow_key_matches_nothing(self):
        with self.settings(SITEJANITOR_FLOW_KEY=""):
            self.assertEqual(self.client.get("/api/apis", HTTP_X_API_KEY="").status_code, 401)
            self.assertEqual(self.client.get("/api/apis").status_code, 401)


class DerivedTests(FlowTestCase):
    def test_a_flow_writes_and_reads_a_derived_dataset(self):
        rows = [{"title": "Camp Stove", "link": "https://example.com/p/1", "price": 49.5, "tags": ["new", "sale"]}]
        response = self.put("cheap-gear", {"rows": rows, "note": "gear under 50"})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["rowCount"], 1)
        self.assertEqual(response.json()["endpoints"]["json"], "http://testserver/data/derived/cheap-gear.json")

        body = self.client.get("/data/derived/cheap-gear.json", **self.flow).json()
        self.assertEqual((body["name"], body["note"], body["count"], body["rows"]), ("cheap-gear", "gear under 50", 1, rows))

        csv = self.client.get("/data/derived/cheap-gear.csv", **self.flow).content.decode()
        self.assertEqual(csv, 'title,link,price,tags\r\nCamp Stove,https://example.com/p/1,49.5,"[""new"", ""sale""]"\r\n')

        rss = self.client.get(f"/data/derived/cheap-gear.rss?key={FLOW}").content.decode()
        self.assertIn("<title>Camp Stove</title><link>https://example.com/p/1</link>", rss)

        listed = self.client.get("/api/derived", **self.flow).json()["derived"]
        self.assertEqual([item["name"] for item in listed], ["cheap-gear"])
        self.assertNotIn("rows", listed[0])
        self.assertEqual(self.client.get("/api/derived/cheap-gear", **self.flow).json()["rowCount"], 1)

    def test_writing_again_replaces_the_rows(self):
        self.put("picks", [{"a": 1}, {"a": 2}])
        response = self.put("picks", [{"a": 3}])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Derived.objects.get().rows, [{"a": 3}])
        self.assertEqual(Derived.objects.get().row_count, 1)

    def test_a_bare_list_and_plain_values_are_accepted(self):
        self.assertEqual(self.put("words", ["alpha", 2, {"x": 1}]).status_code, 201)
        self.assertEqual(Derived.objects.get().rows, [{"value": "alpha"}, {"value": 2}, {"x": 1}])
        csv = self.client.get("/data/derived/words.csv", **self.flow).content.decode()
        self.assertEqual(csv, "value,x\r\nalpha,\r\n2,\r\n,1\r\n")

    def test_bad_input_is_refused_with_a_reason(self):
        cases = [
            ("Bad_Name", [], "lowercase letters"),
            ("ok", {"rows": "nope"}, "list of rows"),
            ("ok", {"note": "no rows"}, "list of rows"),
            ("ok", "just text", "list of rows"),
            ("ok", {"rows": [], "note": 5}, "note must be text"),
        ]
        for name, body, reason in cases:
            with self.subTest(body=body):
                response = self.put(name, body)
                self.assertEqual(response.status_code, 400)
                self.assertIn(reason, response.json()["error"])
        broken = self.client.put("/api/derived/ok", "{not json", content_type="application/json", **self.flow)
        self.assertEqual(broken.status_code, 400)
        self.assertFalse(Derived.objects.exists())

    def test_larger_than_the_usual_request_limit_is_fine_but_not_unlimited(self):
        rows = [{"text": "x" * 1000} for _ in range(400)]  # about 400 KB; other endpoints stop at 256 KB
        self.assertEqual(self.put("big", rows).status_code, 201)
        self.assertEqual(Derived.objects.get().row_count, 400)
        with self.settings(SITEJANITOR_MAX_DERIVED_MB=0):
            response = self.put("too-big", rows)
        self.assertEqual(response.status_code, 413)
        self.assertFalse(Derived.objects.filter(name="too-big").exists())

    def test_a_derived_dataset_cannot_touch_crawled_results(self):
        self.put("gear", [{"text": "overwritten?"}])  # same name as the API
        self.assertEqual(self.client.get("/data/gear.json", **self.flow).json()["rows"], ROWS)
        self.assertEqual(self.client.get("/data/derived/gear.json", **self.flow).json()["rows"], [{"text": "overwritten?"}])
        self.assertEqual(Result.objects.get().rows, ROWS)

    def test_files_on_disk_follow_the_dataset(self):
        self.put("picks", [{"a": 1}])
        folder = Path(self.folder.name) / "derived"
        self.assertEqual(json.loads((folder / "picks.json").read_text(encoding="utf-8"))["rows"], [{"a": 1}])
        self.assertTrue((folder / "picks.csv").exists())
        self.assertEqual(self.client.delete("/api/derived/picks", **self.flow).status_code, 200)
        self.assertFalse((folder / "picks.json").exists())
        self.assertFalse(Derived.objects.exists())
        self.assertEqual(self.client.delete("/api/derived/picks", **self.flow).status_code, 404)

    def test_console_shows_flow_key_and_derived_datasets_and_can_delete_them(self):
        self.put("picks", [{"a": 1}], auth=self.admin)
        self.client.post("/console/derived/picks/delete")  # not signed in: nothing happens
        self.assertTrue(Derived.objects.exists())

        self.client.post("/login", {"key": ADMIN})
        page = self.client.get("/").content.decode()
        self.assertIn(FLOW, page)
        self.assertIn("http://testserver/data/derived/picks.json", page)
        self.assertIn("Events off", page)
        self.assertEqual(self.client.get("/data/derived/picks.json").status_code, 200)  # console session is enough
        self.client.post("/console/derived/picks/delete")
        self.assertFalse(Derived.objects.exists())


class FakeBroker:
    """Stands in for paho's Client: records what the server would send."""

    def __init__(self, accept=True, reachable=True):
        self.accept, self.reachable = accept, reachable
        self.messages, self.login, self.address, self.closed = [], None, None, False

    def __call__(self, *args, **kwargs):  # used in place of the Client class
        return self

    def username_pw_set(self, username, password=None):
        self.login = (username, password)

    def connect(self, host, port, keepalive=60):
        if not self.reachable:
            raise OSError("no route to host")
        self.address = (host, port)

    def loop_start(self):
        code = mock.Mock(is_failure=not self.accept)
        code.__str__ = lambda _: "Not authorized"
        self.on_connect(self, None, None, code, None)

    def publish(self, topic, payload, qos=0, retain=False):
        self.messages.append({"topic": topic, "payload": json.loads(payload), "qos": qos, "retain": retain})
        return mock.Mock(is_published=lambda: True)

    def disconnect(self):
        self.closed = True

    def loop_stop(self):
        pass


@override_settings(SITEJANITOR_MQTT_HOST="broker", SITEJANITOR_MQTT_USER="sitejanitor", SITEJANITOR_MQTT_PASSWORD="pw")
class ReplayTests(FlowTestCase):
    def broker(self, **kwargs):
        fake = FakeBroker(**kwargs)
        patcher = mock.patch("paho.mqtt.client.Client", fake)
        patcher.start()
        self.addCleanup(patcher.stop)
        return fake

    def test_replay_sends_the_latest_result_again(self):
        broker = self.broker()
        response = self.client.post("/api/apis/gear/replay", **self.admin)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"replayed": "gear", "rows": 2})

        self.assertEqual([m["topic"] for m in broker.messages], ["sitejanitor/gear/result", "sitejanitor/gear/new"])
        self.assertEqual([(m["retain"], m["qos"]) for m in broker.messages], [(True, 1), (False, 1)])
        new = broker.messages[1]["payload"]
        self.assertEqual((new["replay"], new["first"], new["count"]), (True, False, 2))
        self.assertEqual(broker.messages[0]["payload"]["rows"], ROWS)
        self.assertEqual((broker.address, broker.login), (("broker", 1883), ("sitejanitor", "pw")))
        self.assertTrue(broker.closed)

    def test_replay_reports_what_is_wrong(self):
        self.broker(reachable=False)
        with self.assertLogs("sitejanitor", "WARNING") as logs:
            self.assertEqual(self.client.post("/api/apis/gear/replay", **self.admin).status_code, 502)
        self.assertIn("no route to host", logs.output[0])

        Result.objects.all().delete()
        self.assertEqual(self.client.post("/api/apis/gear/replay", **self.admin).status_code, 409)
        with self.settings(SITEJANITOR_MQTT_HOST=""):
            response = self.client.post("/api/apis/gear/replay", **self.admin)
        self.assertEqual(response.status_code, 409)
        self.assertIn("switched off", response.json()["error"])

    def test_a_wrong_broker_password_is_reported_and_the_connection_closed(self):
        broker = self.broker(accept=False)
        with self.assertLogs("sitejanitor", "WARNING") as logs:
            self.assertFalse(events.replay(self.api))
        self.assertIn("refused the connection (Not authorized)", logs.output[0])
        self.assertEqual(broker.messages, [])
        self.assertTrue(broker.closed)

    def test_replay_button_in_the_console(self):
        broker = self.broker()
        self.client.post("/login", {"key": ADMIN})
        page = self.client.get("/").content.decode()
        self.assertIn("Events on", page)
        self.assertIn("/console/gear/replay", page)
        response = self.client.post("/console/gear/replay", follow=True)
        self.assertEqual(len(broker.messages), 2)
        self.assertIn("sent to flows again", response.content.decode())

    def test_custom_topic_prefix(self):
        with self.settings(SITEJANITOR_MQTT_PREFIX="home/scrapes"):
            self.assertEqual(events.topic(self.api, "new"), "home/scrapes/gear/new")

    def test_events_are_silent_when_no_broker_is_set(self):
        broker = self.broker()
        with self.settings(SITEJANITOR_MQTT_HOST=""):
            self.assertFalse(events.publish_result(self.api, None))
            self.assertFalse(events.publish_error(self.api))
        self.assertEqual((broker.messages, broker.address), ([], None))


class RefreshLimitTests(FlowTestCase):
    def old_result(self):
        Result.objects.update(fetched_at=timezone.now() - timedelta(hours=2))
        Api.objects.update(next_run_at=None)

    def queued(self) -> bool:
        return Api.objects.get().next_run_at is not None

    def test_old_data_is_refreshed_on_read(self):
        self.old_result()
        self.assertEqual(self.client.get("/data/gear.json?maxAge=600", **self.flow).status_code, 200)
        self.assertTrue(self.queued())

    def test_but_not_when_a_crawl_just_ran(self):
        # e.g. the site is failing: every read would otherwise start another crawl
        self.old_result()
        Api.objects.update(last_run_at=timezone.now() - timedelta(seconds=20), last_error="The site answered with error 503.")
        self.assertEqual(self.client.get("/data/gear.json?maxAge=600", **self.flow).status_code, 200)
        self.assertFalse(self.queued())

        Api.objects.update(last_run_at=timezone.now() - timedelta(seconds=90))
        self.client.get("/data/gear.json?maxAge=600", **self.flow)
        self.assertTrue(self.queued())
