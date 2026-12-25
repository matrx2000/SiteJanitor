"""
Plain-language schedules.

    parse("every 30 minutes")        -> runs 30 minutes after the previous run
    parse("every day at 8:30")       -> runs daily at 08:30
    parse("weekdays at 7am")         -> Monday to Friday at 07:00
    parse("mondays and thursdays at 18:00")
    parse("twice a day")             -> every 12 hours
    parse("") / parse("on demand")   -> never on its own

Times are in the server's time zone (SITEJANITOR_TIME_ZONE).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta

MIN_INTERVAL = 60  # seconds

UNITS = {
    "minute": 60, "minutes": 60, "min": 60, "mins": 60,
    "hour": 3600, "hours": 3600, "hr": 3600, "hrs": 3600,
    "day": 86400, "days": 86400,
    "week": 604800, "weeks": 604800,
}
DAY_NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
DAY_ALIASES = {name: i for i, name in enumerate(DAY_NAMES)}
DAY_ALIASES.update({name[:3]: i for i, name in enumerate(DAY_NAMES)})
DAY_ALIASES.update({name + "s": i for i, name in enumerate(DAY_NAMES)})
DAY_ALIASES.update({"tues": 1, "thur": 3, "thurs": 3})
COUNT_WORDS = {"once": 1, "twice": 2}
EXAMPLES = 'Try "every 30 minutes", "every day at 08:00" or "weekdays at 7am".'


class ScheduleError(ValueError):
    """The text is not a schedule we understand. The message is for the user."""


@dataclass(frozen=True)
class Schedule:
    kind: str  # "manual" | "interval" | "clock"
    seconds: int = 0  # interval
    at: time | None = None  # clock
    days: tuple[int, ...] = field(default=())  # clock: weekdays, Monday = 0; empty = every day

    def describe(self) -> str:
        if self.kind == "manual":
            return "On demand only"
        if self.kind == "interval":
            for unit, size in (("week", 604800), ("day", 86400), ("hour", 3600), ("minute", 60)):
                if self.seconds % size == 0:
                    n = self.seconds // size
                    return f"Every {unit}" if n == 1 else f"Every {n} {unit}s"
            return f"Every {self.seconds} seconds"
        clock = self.at.strftime("%H:%M")
        if not self.days or len(self.days) == 7:
            return f"Every day at {clock}"
        if self.days == (0, 1, 2, 3, 4):
            return f"Weekdays at {clock}"
        if self.days == (5, 6):
            return f"Weekends at {clock}"
        names = [DAY_NAMES[d].capitalize() + "s" for d in self.days]
        joined = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
        return f"{joined} at {clock}"

    def next_after(self, moment: datetime) -> datetime | None:
        """
        When to run next, given `moment` (an aware datetime in local time):
        the end of the previous run for intervals, "now" for clock times.
        """
        if self.kind == "manual":
            return None
        if self.kind == "interval":
            return moment + timedelta(seconds=self.seconds)
        day = moment.date()
        for _ in range(8):
            candidate = datetime.combine(day, self.at, tzinfo=moment.tzinfo)
            if candidate > moment and (not self.days or candidate.weekday() in self.days):
                return candidate
            day += timedelta(days=1)
        return None


def _parse_time(text: str) -> time:
    text = text.strip()
    if text in ("noon", "midday"):
        return time(12, 0)
    if text == "midnight":
        return time(0, 0)
    match = re.fullmatch(r"(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm)?", text)
    if not match:
        raise ScheduleError(f'"{text}" is not a time I understand. Try "08:30" or "7am".')
    hour, minute, half = int(match[1]), int(match[2] or 0), match[3]
    if half:
        if not 1 <= hour <= 12:
            raise ScheduleError(f'"{text}" is not a valid time.')
        hour = hour % 12 + (12 if half == "pm" else 0)
    if hour > 23 or minute > 59:
        raise ScheduleError(f'"{text}" is not a valid time.')
    return time(hour, minute)


def _parse_days(text: str) -> tuple[int, ...]:
    text = text.strip()
    if text in ("", "day", "daily", "each day", "every day"):
        return ()
    if text in ("weekday", "weekdays"):
        return (0, 1, 2, 3, 4)
    if text in ("weekend", "weekends"):
        return (5, 6)
    days = set()
    for word in re.split(r"[,\s]+|\band\b", text):
        if not word or word == "and":
            continue
        if word not in DAY_ALIASES:
            raise ScheduleError(f'I do not know the day "{word}". {EXAMPLES}')
        days.add(DAY_ALIASES[word])
    return tuple(sorted(days))


def _interval(seconds: float) -> Schedule:
    if seconds < MIN_INTERVAL:
        raise ScheduleError("That is too often. The shortest schedule is every minute.")
    return Schedule("interval", seconds=int(seconds))


def parse(text: str) -> Schedule:
    """Turn what a person typed into a Schedule, or raise ScheduleError."""
    text = re.sub(r"\s+", " ", (text or "").strip().lower()).rstrip(".")
    if text in ("", "manual", "manually", "never", "on demand", "on demand only", "none", "off"):
        return Schedule("manual")

    simple = {"hourly": 3600, "daily": 86400, "weekly": 604800, "every half hour": 1800, "half-hourly": 1800}
    if text in simple:
        return _interval(simple[text])

    # "at 8:30", "every day at 8:30", "weekdays at 7am", "on mondays and fridays at noon"
    match = re.fullmatch(r"(?:(?:every|each|on)\s+)?(.*?)\s*\bat\s+(.+)", text)
    if match:
        return Schedule("clock", at=_parse_time(match[2]), days=_parse_days(match[1]))

    # "every 15 minutes", "every hour", "every other day", "every 2nd hour"
    match = re.fullmatch(r"(?:every|each)\s+(?:(\d+|other)(?:st|nd|rd|th)?\s+)?([a-z]+)", text)
    if match and match[2] in UNITS:
        count = 2 if match[1] == "other" else int(match[1] or 1)
        if count < 1:
            raise ScheduleError("The number has to be at least 1.")
        return _interval(count * UNITS[match[2]])

    # "twice a day", "4 times an hour", "3 times per day"
    match = re.fullmatch(r"(\d+|once|twice)(?:\s+times?)?\s+(?:a|an|per|every)\s+(hour|day|week)", text)
    if match:
        count = COUNT_WORDS.get(match[1]) or int(match[1])
        if count < 1:
            raise ScheduleError("The number has to be at least 1.")
        return _interval(UNITS[match[2]] / count)

    raise ScheduleError(f"I could not read that as a schedule. {EXAMPLES}")
