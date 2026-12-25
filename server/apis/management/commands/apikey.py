"""
python manage.py apikey          print the admin API key (add-on, console, scripts)
python manage.py apikey --flow   print the flow key (Node-RED, read-only programs)
"""

from django.conf import settings
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Prints the SiteJanitor admin API key, or with --flow the flow key."

    def add_arguments(self, parser):
        parser.add_argument("--flow", action="store_true", help="print the flow key instead")

    def handle(self, *args, **options):
        self.stdout.write(settings.SITEJANITOR_FLOW_KEY if options["flow"] else settings.SITEJANITOR_API_KEY)
