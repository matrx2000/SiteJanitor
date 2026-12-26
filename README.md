# SiteJanitor

Pull clean data out of messy web pages, and turn it into an API that stays fresh.

SiteJanitor has two parts:

| Part | What it does | Folder |
|---|---|---|
| **Browser add-on** (Firefox, Chrome, Edge) | Point at things on a page, filter them, export them, or publish the recipe to the server. | [addon/](addon/) |
| **Server** (Python, Django, PostgreSQL, Docker) | Re-reads the page on a schedule with a headless browser and serves the rows as JSON, CSV or RSS. Can sign in first, and can download the linked files. | [server/](server/) |
| **Node-RED** (optional, comes with the server) | Your own flows on the collected data: rework rows with JavaScript, combine APIs, get notified, chain crawls. | [server/nodered/](server/nodered/README.md) |

The add-on works on its own. The server is only needed for "Publish as an API".

This page is the quick start. The [manual](docs/manual.md) explains every control and setting, and the [use cases](docs/use-cases.md) walk through 23 worked examples.

```
SiteJanitor/
├─ addon/
│  ├─ src/              source code, shared by all browsers
│  ├─ builds/firefox/   the Firefox add-on, ready to load   (created by the build)
│  ├─ builds/chrome/    the Chrome / Edge add-on, ready to load
│  └─ tests/
├─ server/
│  ├─ apis/             the Django app: models, crawler, API, web console
│  ├─ sitejanitor/      Django project settings
│  ├─ nodered/          Node-RED settings, starter flow, and its own guide
│  ├─ mosquitto/        settings of the MQTT broker
│  ├─ docker-compose.yml, Dockerfile, .env.example
│  └─ data/             everything the server stores   (created on first start)
└─ furtherGoals.txt
```

Firefox and Chrome share one codebase. The build produces a separate, ready-to-load folder for each.

---

## 1. Install the add-on

### Build it (once, and after every code change)

You need [Node.js](https://nodejs.org) 20 or newer.

```
cd addon
npm install
npm run build
```

This creates `addon/builds/firefox` and `addon/builds/chrome`.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**
3. Choose `addon/builds/firefox/manifest.json`.

The SiteJanitor button appears in the toolbar and the sidebar opens.

A temporary add-on is removed when Firefox restarts. To keep it installed, either:

- have Mozilla sign it (free, and it can stay unlisted): run `npm run zip` in `addon/`, then upload `builds/sitejanitor-…-firefox.zip` at [addons.mozilla.org/developers](https://addons.mozilla.org/developers/) and install the signed file you get back, or
- use Firefox Developer Edition, set `xpinstall.signatures.required` to `false` in `about:config`, and install the zip from `about:addons`.

### Chrome and Edge

1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Switch on **Developer mode**.
3. Click **Load unpacked** and choose the folder `addon/builds/chrome`.
4. Pin SiteJanitor from the Extensions (puzzle piece) menu so its button is always visible.

It stays installed across restarts. After a rebuild, press the reload arrow on its card.

---

## 2. Use the add-on

1. Open any web page and click the **SiteJanitor** toolbar button (or press `Alt+Shift+J`). The panel opens beside the page.
2. **Grab**: click *Pick something on the page* and click one item; SiteJanitor finds the others like it. Or use a one-click button (Links, Images, Headings, …) or your own CSS selector.
3. **Tidy up**: type in *Keep* or *Drop* to filter (plain text with `*`, or regular expressions). Remove single rows with the ✕.
4. **Fields** (optional): click *Add a field*, then click a value inside one of the outlined items, such as a price or a date. Give it a name. Every row gets that value as an extra column. See [Fields](#fields) below.
5. **Export**: *Copy* or *Save* as JSON, CSV or a plain list. Saved files go to `Downloads/SiteJanitor/`.
6. **Clean page** tab: erase elements by clicking them, and save a cleaned copy of the page's HTML.
7. **Sign-ins** tab: record how you sign in to a site, so the server can read pages that need an account. See [Pages that need a sign-in](#pages-that-need-a-sign-in).

*Save as recipe* remembers a setup for next time, fields included.

The **?** icon in the panel's header opens the built-in guide in a new tab: a tour of the panel and 15 worked examples, with pictures of what to click. It is part of the add-on and works offline.

### Fields

Without fields, a row is the item's text, its link and its image. A field adds one named value from inside the item.

| In the form | Meaning |
|---|---|
| **Field name** | The column name: small letters, digits and `_`. `text`, `url`, `image`, `file`, `key` and `id` are taken. |
| **Take** | The element's text, its link, its image, its HTML, or one of its attributes (for example `datetime` of a `<time>`, or `data-price`). |
| **Only part** | An optional regular expression. The first group is kept, or the whole match when there is no group. `(\d+[.,]\d+)` keeps `129,90` out of `EUR 129,90`. |
| **Where inside the item** | The CSS selector that finds the value inside each item. Filled in from your click; empty means the item itself. |

An item that does not have the value gets an empty one. *Keep* and *Drop* also look at field values. Up to 20 fields per recipe.

**Advanced: selectors and sample output**, under the rows, shows the exact selectors in use and the first rows as JSON, the way an export or a published API gives them.

SiteJanitor can only see a page after you click its toolbar button on that page. The shield icon in the panel lets you allow it on every site instead.

---

## 3. Install the server

You need [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

```
cd server
cp .env.example .env          # then open .env and set at least POSTGRES_PASSWORD and the time zone
docker compose up -d --build  # the first build downloads a browser and takes a few minutes
```

Then:

```
docker compose exec app python manage.py apikey   # prints the API key
```

Open **http://127.0.0.1:8787** and sign in with that key. This is the web console.

The same command starts Node-RED (http://127.0.0.1:1880) and an MQTT broker (port 1883) for building your own flows on the data. See the [Node-RED guide](server/nodered/README.md). To run without them: `docker compose up -d --build db app scheduler worker`.

### The containers

| Container | Job |
|---|---|
| `db` | PostgreSQL: the APIs, their results and the job queue |
| `app` | The API and the web console |
| `scheduler` | Decides what is due and puts it in the queue. Exactly one. |
| `worker` | Takes jobs from the queue and crawls with a headless browser. As many as you like. |
| `mqtt`, `nodered` | Events and your own flows (optional) |

`app`, `scheduler` and `worker` are the same image started three ways. To crawl several pages at the same time, run more workers:

```
docker compose up -d --scale worker=3
```

The web console shows the queue: what is waiting, what is running and which worker has it. A job whose worker died is put back in the queue after 30 minutes.

### On Windows, inside WSL

Docker runs well inside WSL 2. Two things make it go smoothly:

1. **Keep the project inside the Linux file system**, not under `/mnt/c/...`. On a Windows drive, PostgreSQL cannot set up its data folder and everything is slower. Copy it once, leaving out what Linux has to build for itself:

   ```
   mkdir -p ~/SiteJanitor
   rsync -a --exclude node_modules --exclude .venv --exclude 'server/data' --exclude 'addon/builds' --exclude .wxt \
     /mnt/c/Users/YOUR_NAME/Desktop/SiteJanitor/ ~/SiteJanitor/
   cd ~/SiteJanitor/server
   cp .env.example .env
   docker compose up -d --build
   ```

2. **Docker itself**: either Docker Desktop on Windows with "WSL integration" switched on for your distribution, or Docker Engine installed inside the distribution ([instructions](https://docs.docker.com/engine/install/ubuntu/)). With Docker Engine, add yourself to the `docker` group (`sudo usermod -aG docker $USER`, then open a new terminal).

The browser and the add-on stay on Windows. `http://127.0.0.1:8787` normally reaches the server inside WSL. If it does not, set `SITEJANITOR_BIND=0.0.0.0` in `.env`, run `docker compose up -d` again, and use the address that `hostname -I` prints inside WSL.

The data is then in `~/SiteJanitor/server/data`. From Windows, look at it under `\\wsl$` in the Explorer. `data/postgres` belongs to the database's own user, so reading it needs `sudo`.

To check a start: `docker compose ps` should show `db`, `app`, `scheduler`, `worker`, `mqtt` and `nodered` as running (`nodered-init` exits on purpose), and `docker compose logs -f app worker` shows what they are doing.

### Reaching it from other machines (VPN)

By default the server only listens on the machine it runs on. To reach it over your VPN, set this in `server/.env` and run `docker compose up -d` again:

```
SITEJANITOR_BIND=0.0.0.0        # or the server's VPN address, to listen on the VPN only
```

This opens the web console, Node-RED and the MQTT broker alike. All three ask for a key or password.

### Where the data is

Everything is stored in plain folders under `server/data/` on the Docker host:

| Folder | Contents |
|---|---|
| `data/results/` | The latest result of every API, as `<name>.json` and `<name>.csv`. `derived/` holds the datasets that flows wrote. |
| `data/downloads/` | Files fetched by APIs with "download the linked files" on, one folder per API |
| `data/state/` | The generated keys, and in `sessions/` the signed-in browser sessions of your sign-ins |
| `data/flow/` | The flow key: the only key Node-RED gets to see |
| `data/postgres/` | The PostgreSQL database files |
| `data/nodered/` | Your Node-RED flows and the editor password |
| `data/mqtt/` | The MQTT broker's stored messages |

`docker compose down` keeps all of it. Deleting an API never deletes the files it downloaded.

PostgreSQL can refuse a data folder on a Windows drive (Docker Desktop with the project on `C:`, or `/mnt/c` inside WSL). If the `db` container fails to start there, move the project into the Linux file system as described above, or replace `./data/postgres` in `docker-compose.yml` with a named volume.

### Optional: Django admin

`http://127.0.0.1:8787/admin/` shows the raw database tables. Create a login for it with:

```
docker compose exec app python manage.py createsuperuser
```

---

## 4. Publish a recipe as an API

1. In the add-on, grab and tidy what you want.
2. Scroll to **Publish as an API** and click *Set up*.
3. First time only: enter the server address (for example `http://127.0.0.1:8787`) and the API key. Both are shown at the top of the web console.
4. Choose:
   - **Name**: becomes the address, `/data/<name>.json`.
   - **Refresh**: a schedule in plain words. `every 30 minutes`, `every day at 08:00`, `weekdays at 7am`, `mondays and thursdays at 18:00`, `twice a day`. Leave empty for on demand only.
   - **More pages**: this page only, follow a "next" link (pick it on the page), or scroll to load more, up to a page limit.
   - **Also download the files these rows link to**: saves new files into `data/downloads/<name>/` on every run.
   - **Parts of the address a caller may change**: shown when the address has a query, like `?q=tents`. See [Addresses with changing parts](#addresses-with-changing-parts).
   - **Sign in first**: one of the sign-ins stored on the server, for pages that need an account.
   - **More ways to trigger a crawl**: see [Triggers](#triggers).
5. Click **Publish**. The server reads the page straight away and the panel shows how many rows it found.

Only the recipe is sent to the server: the page address, what to grab, the fields and when. Your cookies and the page contents are never sent. So the server sees the page as a signed-out visitor, unless you choose a sign-in.

### Addresses with changing parts

Publish from a page like `https://shop.example/search?q=tents&sort=price` and tick `q`. The API then takes that part from whoever calls it:

```
/data/shop-search.json            the page as you published it (q=tents)
/data/shop-search.json?q=stoves   the same recipe on the search for "stoves"
```

- The first call for a new value makes the server read that page on the spot. The answer comes when the crawl is done. If that takes longer than 20 seconds you get status `202` and `{"status": "fetching"}`: ask again. `?wait=40` waits longer (50 at most).
- The answer for each set of values is reused for an hour (`SITEJANITOR_VARIANT_MAX_AGE`), then read again on the next call.
- The schedule only refreshes the page as you published it. The server keeps the 100 most recently used sets of values per API.
- `key`, `maxAge` and `wait` mean something to SiteJanitor itself, so a part with such a name is offered under another name, like `key_value`.

### Pages that need a sign-in

1. Open the site's sign-in page. Sign out first if you are signed in.
2. In the add-on, open the **Sign-ins** tab and click *Start recording*.
3. Sign in as you always do. The panel lists what you type and click. The password shows as dots.
4. Click *Stop*, remove steps that do not belong to signing in, give it a name, and click *Save on the server*.

The server tries the sign-in straight away and the panel shows whether it worked. After that, choose it under *Sign in first* when you publish. The web console lists the sign-ins, with *Try now* and *Delete*.

- The server signs in once and keeps the signed-in browser session in `data/state/sessions/`. It signs in again by itself when the site has signed it out.
- **Saving a sign-in sends the user name and password you typed to your server.** The password is stored encrypted and is never shown again, not in the add-on, not in the console and not through the API. Use an account you are happy to automate.
- Sites that ask for a captcha, or for a code from your phone, cannot be signed in to this way.
- A sign-in spread over several pages (user name on one, password on the next): first allow SiteJanitor on every site with the shield icon. Otherwise the recording ends when the next page loads, and keeps what you did up to there. A sign-in on one page needs nothing extra.

### Triggers

| Trigger | How to switch it on |
|---|---|
| **Scheduled** | *Refresh* when publishing, or in the web console |
| **On demand** | *Run now* in the console, or `POST /api/apis/<name>/run` |
| **On read, when the data is too old** | `?maxAge=600` on the data address |
| **Slow down while nothing changes** | *More ways to trigger a crawl*. For "every …" schedules. Each crawl that finds the same rows doubles the wait, up to 8 times the schedule. A change brings it back. |
| **Ask the site first whether the page changed** | Same place. Before a scheduled crawl the server asks the site with a small request. If the site says "not changed", the crawl is skipped. The page is still read in full at least once a day. Leave it off for pages that fill themselves in with JavaScript, and it cannot be combined with a sign-in. |
| **Watch a feed** | Same place. Give the address of an RSS or Atom feed or a sitemap. The server looks at it every 5 minutes and crawls as soon as it shows something new. |
| **Chained and condition-based** | With Node-RED flows: [guide](server/nodered/README.md) |

The last three can also be changed later in the web console, under *Triggers and sign-in*.

### Read the data

```python
import requests

data = requests.get(
    "http://127.0.0.1:8787/data/my-api.json",
    headers={"X-API-Key": "YOUR_API_KEY"},
    timeout=30,
).json()

for row in data["rows"]:
    print(row["text"], row["url"])
```

| Address | Returns |
|---|---|
| `/data/<name>.json` | Rows plus `fetchedAt`, `stale`, `lastError` |
| `/data/<name>.csv` | The rows as CSV |
| `/data/<name>.rss` | The rows as an RSS feed |

Every row has `text`, `url` and `image`, then one key per field: `row["price"]`. In CSV each field is a column.

- Send the key as an `X-API-Key` header. For tools that cannot send headers (feed readers), add `?key=YOUR_API_KEY` to the address.
- If the source site is down, you still get the last good rows, with `"stale": true` and the reason in `lastError`.
- Add `?maxAge=600` to ask for a fresh crawl in the background whenever the data is older than 600 seconds. The server starts such a crawl at most once a minute per API.
- Datasets made by Node-RED flows are read the same way, at `/data/derived/<name>.json` (`.csv`, `.rss`).

To be told about new results instead of asking for them, listen on the MQTT broker: `sitejanitor/<name>/new` carries only the rows that are new since the last crawl. The [Node-RED guide](server/nodered/README.md#8-listening-from-python) has a Python example.

The web console lists every API with its status, lets you run, pause, delete and reschedule it, and shows ready-made snippets for Python, curl and JavaScript.

### Management API

For scripts. Every call needs the `X-API-Key` header.

There are two keys. The **admin key** (`manage.py apikey`) may do everything. The **flow key** (`manage.py apikey --flow`) is for Node-RED and for programs that only consume data: it may use every `GET` below and write derived datasets, and gets `403` for the rest.

| Call | Does |
|---|---|
| `GET /api/apis` | List all APIs |
| `GET /api/apis/<name>` | Details and status |
| `PUT /api/apis/<name>` | Create or replace from a recipe |
| `PATCH /api/apis/<name>` | Change `schedule`, `enabled`, `pageLimit`, `adaptive`, `changeCheck`, `watch` or `login` |
| `DELETE /api/apis/<name>` | Remove |
| `POST /api/apis/<name>/run` | Crawl now |
| `POST /api/apis/<name>/replay` | Send the latest result to MQTT listeners again, without crawling |
| `GET /api/schedule?text=…` | How a schedule would be read |
| `GET /api/derived`, `GET /api/derived/<name>` | List derived datasets |
| `PUT /api/derived/<name>` | Create or replace one: `{"rows": [...], "note": "..."}` (either key) |
| `DELETE /api/derived/<name>` | Remove one (either key) |
| `GET /api/jobs` | The queue: what is waiting, running and recently finished |
| `GET /api/logins`, `GET /api/logins/<name>` | Stored sign-ins and whether they work. Never the password. Admin key only. |
| `PUT /api/logins/<name>` | Create or replace a sign-in: `{"url": "...", "steps": [...]}`. Admin key only. |
| `POST /api/logins/<name>/test` | Try the sign-in now. Admin key only. |
| `DELETE /api/logins/<name>` | Remove it. APIs that used it go back to reading as a visitor. Admin key only. |

A recipe (`PUT /api/apis/<name>`) may also carry `fields`, `params` (the default value of each `{placeholder}` in `url`), `login`, `adaptive`, `changeCheck` and `watch`. The easiest way to see one is to publish from the add-on and then ask for `GET /api/apis/<name>`, which returns the recipe as it is stored.

---

## 5. Security

- **Add-on**: no access to any site until you click its button there. It never contacts the network except the SiteJanitor server you connect it to.
- **API key**: required for every server endpoint except `/api/health`. Generated on first start, or set `SITEJANITOR_API_KEY` in `.env`.
- **Flow key**: a second, weaker key for Node-RED and read-only programs. It cannot change, delete or run an API, and it cannot see or change sign-ins. Node-RED is never given the admin key.
- **Sign-ins**: the passwords are encrypted with a secret that is kept apart from the database, in `data/state/login-key.txt` (or `SITEJANITOR_LOGIN_SECRET`). They are never sent back. The signed-in sessions in `data/state/sessions/` are as good as the password while they last: protect the `data/state` folder like a password file.
- **Node-RED**: the editor needs a sign-in (user `admin`, generated password). Flows only listen and read; they are not part of crawling. Details: [what a flow can and cannot break](server/nodered/README.md#7-what-a-flow-can-and-cannot-break).
- **MQTT broker**: no anonymous access. Only the server may publish results; everyone else can only listen to them.
- **Network**: the server, Node-RED and the broker listen on `127.0.0.1` unless you change `SITEJANITOR_BIND`. The database has no published port.
- **Containers**: the app, the scheduler and the workers run as an ordinary user, not root.
- **Input**: recipes are validated; only `http://` and `https://` pages are crawled or downloaded; downloads have a size limit and a per-run limit; file names are sanitised.
- **Extracted data is untrusted**: it comes from web pages. Do not `eval` it, and be careful when opening CSV exports in a spreadsheet.

Anyone with the API key can make the server fetch any web address it can reach, including ones inside your network. Keep the key private, and keep the server off the public internet (a VPN is a good fit).

The connection between the add-on and the server is plain `http://`. That is fine on one machine or inside a VPN. To use it across an untrusted network, put it behind an HTTPS reverse proxy. This matters most when you save a sign-in, because that sends a password.

---

## 6. Development

### Add-on

```
cd addon
npm run dev          # Firefox with live reload
npm run dev:chrome   # Chrome with live reload
npm test             # unit tests
npm run typecheck
npm run build        # builds/firefox, builds/chrome, and server/apis/extractor.js
npm run icons        # after changing the icon: the PNG sizes and the server's copy
```

`server/apis/extractor.js` is generated from `addon/src/lib`. The server runs it inside its headless browser, so it finds exactly the rows the add-on shows. After changing extraction or filter code, run `npm run build` and rebuild the server image.

The icon is one drawing, `addon/public/icon/icon.svg`. `npm run icons` makes the toolbar PNGs next to it and copies it to `server/apis/static/apis/icon.svg` for the console. Edit only the file in `addon/`.

| Where | What |
|---|---|
| `src/lib/` | Plain logic with no browser APIs: selectors, extraction, fields, filters, export, HTML cleaning. Unit tested. |
| `src/entrypoints/content.ts` | Runs inside the page: picking, outlines, erasing, recording a sign-in. |
| `src/entrypoints/sidepanel/` | The panel (React): `Extract`, `Fields`, `Publish`, `Clean`, `Logins`. |
| `src/entrypoints/help/` | The built-in guide (`help.html`), opened by the **?** icon. `reference.tsx` and `examples.tsx` hold the text; `mocks.tsx` draws the pictures of the panel from the panel's own styles and icons. |
| `src/entrypoints/background.ts` | Opens the panel when the toolbar button is clicked. |
| `public/icon/` | The icon: `icon.svg` (the drawing) and the PNG sizes made from it. |

### Server without Docker

Handy for working on the code. It uses a SQLite file instead of PostgreSQL.

```
cd server
python -m venv .venv
.venv\Scripts\activate            # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
python -m playwright install chromium
python manage.py migrate
python manage.py runserver 8787   # terminal 1: web console and API
python manage.py runworker        # terminal 2: scheduler and crawler in one
python manage.py test apis        # tests
```

`runworker` does both jobs in one process. To run them apart, as the containers do: `python manage.py runscheduler` once, and `python manage.py runworker --no-scheduler` as often as you like.

| Where | What |
|---|---|
| `apis/models.py` | `Api`, `Result`, `Variant`, `Login`, `Job`, `Download`, `Derived` |
| `apis/schedule.py` | Plain-language schedules |
| `apis/crawl.py` | Headless browser: load, paginate, scroll, extract |
| `apis/downloads.py` | Scheduled file downloads |
| `apis/runner.py` | One run from start to finish: change check, sign-in, crawl, store |
| `apis/jobs.py` | The queue: what the scheduler puts in and how workers take from it |
| `apis/logins.py` | Stored sign-ins: encryption, replaying the steps, sessions |
| `apis/watch.py` | Change check, and watching feeds and sitemaps |
| `apis/management/commands/` | `runworker`, `runscheduler`, `apikey` |
| `apis/api_views.py`, `apis/console_views.py` | Management API, data endpoints, web console |
| `apis/auth.py` | The two keys and what each may do |
| `apis/events.py` | Events over MQTT after each crawl |
| `apis/derived_views.py` | Derived datasets written by flows |
| `apis/services.py` | The rules for creating and changing APIs |

---

## 7. Status against furtherGoals.txt

**Built: every item on the list**

- Add-on: point-and-click selection, suggestion of similar items, capture of attributes, field naming, CSS selectors and regular expressions, advanced view with sample output, pagination setup, infinite scroll setup, sign-in step recording, API name / schedule / page limit, plain-language schedules, server address setting, sending the recipe to the server.
- Docker: app container, database container, Compose file, data folders on the host, local-only port by default, and separate scheduler, workers and queue.
- Triggers: scheduled, on demand, adaptive frequency, change check before a full crawl, feed and sitemap events, on read when the data is too old. Chained and condition-based triggers through Node-RED flows.
- Crawling: headless browser, pagination up to the page limit, infinite scroll, sign-in and session handling, changing parts of the address per call, extraction with selectors and regex. JavaScript transform and combining several APIs through Node-RED flows ([guide](server/nodered/README.md)), on the stored results after the crawl.
- Output and management: storage of recipes and results, cached results when the source is down, JSON / CSV / RSS, API key check, web console with schedule editing, management API, code snippets.
- Extra: scheduled download of linked files; events over MQTT (new rows, full result, errors); a restricted flow key; derived datasets.

"Field naming and collections" is read here as: an API is a collection of rows, each with its named fields.

**Tested**

- Server: its test suite, including real headless-browser crawls of a local test site (fields, changing address parts, sign-ins, change check, adaptive schedule, feed watching, the queue).
- Add-on: unit tests, and a scripted run in a real Chromium against a running server and worker, from picking on a page to reading the published API, including fields, changing address parts and recording a sign-in.
- Add-on in a real Firefox, installed and opened with its actual toolbar button: grabbing, saving a file, publishing, picking a field, and recording a sign-in that the server then used.
- Node-RED: the starter and example flows against a running server, with a stand-in MQTT broker.

**Not yet run**

- Everything Docker: the Compose file, the images, PostgreSQL, the three-container split, the Mosquitto and Node-RED containers. All of the above was tested without Docker (SQLite, one worker process, a stand-in MQTT broker).
- Several workers at once against PostgreSQL.
- Sign-in recording on real-world sites. It was tested on a local test site with a plain form.
