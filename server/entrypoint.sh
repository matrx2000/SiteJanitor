#!/bin/bash
# Starts one part of SiteJanitor. The same image runs every part:
#
#   web        the API and the web console (also prepares the database)
#   scheduler  decides what is due and puts it in the queue
#   worker     takes jobs from the queue and crawls with a headless browser
#   all        everything in one container, for a small setup
#
# docker-compose.yml runs web, scheduler and worker as three containers.
set -e

role="${1:-all}"

# The data folders are mounted from the host; make sure the app user owns them.
mkdir -p /data/state /data/results /data/downloads /data/flow
# (On a folder that lives on a Windows drive the owner cannot be changed; such
# folders are writable for everyone anyway, so carry on.)
chown -R app:app /data/state /data/results /data/downloads /data/flow \
  || echo "Note: could not change the owner of the data folders. Carrying on."

# Everything runs as the ordinary user "app", not as root.
AS_APP=(setpriv --reuid=app --regid=app --init-groups env HOME=/home/app)

# Threads, not only processes: a request for a changing address part may
# wait for its crawl, and must not hold up everyone else meanwhile.
WEB=(gunicorn sitejanitor.wsgi:application --bind 0.0.0.0:8000
  --workers 2 --threads 8 --timeout 90 --access-logfile -)

prepare() {
  "${AS_APP[@]}" python manage.py migrate --noinput
  echo "SiteJanitor is starting. To see the API key: docker compose exec app python manage.py apikey"
}

case "$role" in
  web)
    prepare
    exec "${AS_APP[@]}" "${WEB[@]}"
    ;;
  scheduler)
    exec "${AS_APP[@]}" python manage.py runscheduler
    ;;
  worker)
    exec "${AS_APP[@]}" python manage.py runworker --no-scheduler
    ;;
  all)
    prepare
    # "runworker" without options is scheduler and worker in one process.
    "${AS_APP[@]}" python manage.py runworker &
    worker=$!
    "${AS_APP[@]}" "${WEB[@]}" &
    web=$!
    # If either stops, the container stops and Docker restarts it.
    trap 'kill "$worker" "$web" 2>/dev/null' TERM INT
    wait -n "$worker" "$web"
    kill "$worker" "$web" 2>/dev/null || true
    exit 1
    ;;
  *)
    echo "Unknown part \"$role\". Use: web, scheduler, worker or all." >&2
    exit 2
    ;;
esac
