from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.test import SimpleTestCase

from apis.schedule import ScheduleError, parse

VIENNA = ZoneInfo("Europe/Vienna")
# A Wednesday.
NOW = datetime(2026, 12, 23, 10, 15, tzinfo=VIENNA)


class ParseTests(SimpleTestCase):
    def test_on_demand(self):
        for text in ("", "  ", "manual", "On demand", "never"):
            schedule = parse(text)
            self.assertEqual(schedule.kind, "manual")
            self.assertIsNone(schedule.next_after(NOW))
        self.assertEqual(parse("").describe(), "On demand only")

    def test_intervals(self):
        cases = {
            "every 30 minutes": (1800, "Every 30 minutes"),
            "Every 15 min": (900, "Every 15 minutes"),
            "every hour": (3600, "Every hour"),
            "hourly": (3600, "Every hour"),
            "every 2 hours": (7200, "Every 2 hours"),
            "every other day": (172800, "Every 2 days"),
            "daily": (86400, "Every day"),
            "weekly": (604800, "Every week"),
            "every half hour": (1800, "Every 30 minutes"),
            "twice a day": (43200, "Every 12 hours"),
            "4 times an hour": (900, "Every 15 minutes"),
            "every minute.": (60, "Every minute"),
        }
        for text, (seconds, description) in cases.items():
            with self.subTest(text):
                schedule = parse(text)
                self.assertEqual((schedule.kind, schedule.seconds), ("interval", seconds))
                self.assertEqual(schedule.describe(), description)
                self.assertEqual(schedule.next_after(NOW), NOW + timedelta(seconds=seconds))

    def test_clock_times(self):
        cases = {
            "every day at 8:30": (time(8, 30), (), "Every day at 08:30"),
            "daily at 8am": (time(8, 0), (), "Every day at 08:00"),
            "at 18.45": (time(18, 45), (), "Every day at 18:45"),
            "every day at noon": (time(12, 0), (), "Every day at 12:00"),
            "weekdays at 7pm": (time(19, 0), (0, 1, 2, 3, 4), "Weekdays at 19:00"),
            "weekends at 09:00": (time(9, 0), (5, 6), "Weekends at 09:00"),
            "every monday at 9": (time(9, 0), (0,), "Mondays at 09:00"),
            "on mondays and thursdays at 18:00": (time(18, 0), (0, 3), "Mondays and Thursdays at 18:00"),
            "mon, wed, fri at 6:15am": (time(6, 15), (0, 2, 4), "Mondays, Wednesdays and Fridays at 06:15"),
            "every day at 12am": (time(0, 0), (), "Every day at 00:00"),
        }
        for text, (at, days, description) in cases.items():
            with self.subTest(text):
                schedule = parse(text)
                self.assertEqual((schedule.kind, schedule.at, schedule.days), ("clock", at, days))
                self.assertEqual(schedule.describe(), description)

    def test_next_clock_run(self):
        # Later today
        self.assertEqual(parse("every day at 18:00").next_after(NOW), NOW.replace(hour=18, minute=0))
        # Already passed today -> tomorrow
        self.assertEqual(
            parse("every day at 08:00").next_after(NOW), NOW.replace(day=24, hour=8, minute=0)
        )
        # Next Monday (the 28th)
        self.assertEqual(
            parse("mondays at 09:00").next_after(NOW), datetime(2026, 12, 28, 9, 0, tzinfo=VIENNA)
        )
        # Friday evening + weekdays -> Monday
        friday_evening = datetime(2026, 12, 25, 20, 0, tzinfo=VIENNA)
        self.assertEqual(
            parse("weekdays at 7am").next_after(friday_evening), datetime(2026, 12, 28, 7, 0, tzinfo=VIENNA)
        )
        # Exactly at the scheduled minute -> the following day, not the same instant again
        at_eight = NOW.replace(hour=8, minute=0)
        self.assertEqual(parse("every day at 08:00").next_after(at_eight), at_eight + timedelta(days=1))

    def test_rejects_what_it_cannot_read(self):
        for text in ("soon", "every 10 seconds", "every 0 hours", "at 25:00", "at 13pm", "every blursday at 9",
                     "every day at lunchtime", "0 times a day"):
            with self.subTest(text):
                with self.assertRaises(ScheduleError):
                    parse(text)
