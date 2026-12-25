"""
python manage.py runworker                  scheduler and worker in one process
python manage.py runworker --no-scheduler   a worker only (run `runscheduler` next to it)

A worker takes jobs from the queue and runs them one at a time with a
headless browser. Start several to crawl several sites at once. See jobs.py.
"""

import logging
import os
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections
from playwright.sync_api import sync_playwright

from apis import jobs

log = logging.getLogger("sitejanitor")
POLL_SECONDS = 3


class Command(BaseCommand):
    help = "Runs queued crawls. Keep it running next to the web server."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Run everything that is due, then exit.")
        parser.add_argument(
            "--no-scheduler", action="store_true", help="Only take jobs from the queue; runscheduler fills it."
        )

    def handle(self, *args, once=False, no_scheduler=False, **options):
        # The browser library keeps an event loop running in this thread, which
        # makes Django refuse database calls unless told this is intended.
        os.environ.setdefault("DJANGO_ALLOW_ASYNC_UNSAFE", "true")
        logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
        name = jobs.worker_name()
        if not no_scheduler:
            jobs.recover_all()  # this is the only worker, so nothing can still be running
        self.stdout.write(f"SiteJanitor worker {name} started{'' if no_scheduler else ' (with scheduler)'}.")

        with sync_playwright() as playwright:
            browser = None
            try:
                while True:
                    close_old_connections()  # survive database restarts
                    if not no_scheduler:
                        jobs.tick()
                    job = jobs.claim(name)
                    if job is None:
                        if once:
                            return
                        time.sleep(POLL_SECONDS)
                        continue
                    if browser is None or not browser.is_connected():
                        browser = playwright.chromium.launch(args=["--disable-dev-shm-usage"])
                    jobs.work(job, browser)
            except KeyboardInterrupt:
                self.stdout.write("Worker stopped.")
            finally:
                if browser is not None and browser.is_connected():
                    browser.close()
