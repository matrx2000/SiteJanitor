# One image for every part of SiteJanitor: the web server (API + console),
# the scheduler, and the workers with their headless browser.
# entrypoint.sh starts the part named in "command".
FROM python:3.13-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    SITEJANITOR_DATA_DIR=/data

WORKDIR /app

# Python packages, then the headless browser and the system libraries it needs.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/*

# The app runs as an ordinary user, not as root.
RUN useradd --create-home --uid 1000 app

COPY . .
# Tolerate Windows line endings in the start script. The app user may not
# write into /app, except for the folder Django wants for its static files.
RUN sed -i 's/\r$//' entrypoint.sh && chmod +x entrypoint.sh \
    && mkdir -p staticfiles && chown app:app staticfiles

EXPOSE 8000
ENTRYPOINT ["./entrypoint.sh"]
# Without a command: everything in one container.
CMD ["all"]
