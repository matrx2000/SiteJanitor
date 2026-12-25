"""
python manage.py runscheduler

Decides what should run, and when: puts a job in the queue for every API that
is due, looks at watched feeds and sitemaps, and cleans up after workers that
died. It never crawls itself; workers (`runworker --no-scheduler`) do.

Run exactly one of these. See jobs.py.
"""

import logging
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from apis import jobs

log = logging.getLogger("sitejanitor")
POLL_SECONDS = 3


class Command(BaseCommand):
    help = "Fills the job queue. Run one, next to the workers."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="One round, then exit.")

    def handle(self, *args, once=False, **options):
        logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
        self.stdout.write("SiteJanitor scheduler started.")
        try:
            while True:
                close_old_connections()  # survive database restarts
                try:
                    jobs.tick()
                except Exception:  # a hiccup (database restarting) must not end the scheduler
                    log.exception("Scheduler round failed")
                if once:
                    return
                time.sleep(POLL_SECONDS)
        except KeyboardInterrupt:
            self.stdout.write("Scheduler stopped.")
