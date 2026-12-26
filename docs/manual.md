# SiteJanitor manual

The full guide to the browser add-on and the server. For a quick start, see the [README](../README.md). For worked examples, see the [use cases](use-cases.md). For Node-RED flows, see the [Node-RED guide](../server/nodered/README.md).

**Contents**

1. [How it fits together](#1-how-it-fits-together)
2. [The add-on](#2-the-add-on)
   - [Install and open](#21-install-and-open) · [Page access](#22-page-access) · [Grab](#23-grab-what-do-you-want-from-this-page) · [What a row holds](#24-what-a-row-holds) · [Tidy up](#25-tidy-up) · [The row list](#26-the-row-list) · [Fields](#27-fields) · [Export](#28-export) · [Recipes](#29-recipes) · [Clean page](#210-clean-page) · [Publish as an API](#211-publish-as-an-api) · [Sign-ins](#212-sign-ins) · [What it stores and sends](#213-what-the-add-on-stores-and-sends)
3. [The server](#3-the-server)
   - [Parts](#31-the-parts) · [Install, start, stop, update](#32-install-start-stop-update) · [Settings](#33-settings) · [The two keys](#34-the-two-keys) · [Web console](#35-the-web-console) · [How a crawl runs](#36-how-a-crawl-runs) · [Schedules](#37-schedules) · [Triggers](#38-triggers) · [More pages](#39-more-pages) · [Changing parts of the address](#310-changing-parts-of-the-address) · [Sign-ins](#311-sign-ins-on-the-server) · [Downloads](#312-downloading-linked-files) · [Reading the data](#313-reading-the-data) · [Management API](#314-management-api) · [Events and flows](#315-events-and-flows) · [Queue and workers](#316-queue-and-workers) · [Data, backup, restore](#317-data-on-disk-backup-restore) · [Limits](#318-limits)
4. [Security](#4-security)
5. [Problems and what to do](#5-problems-and-what-to-do)

---

## 1. How it fits together

```
 Your browser                              The server (Docker)
┌──────────────────────────┐          ┌───────────────────────────────────────┐
│ web page                 │          │ app        API + web console          │
│   ▲ pick, outline, erase │  recipe  │ scheduler  decides what is due        │
│ SiteJanitor panel ───────┼─────────▶│ worker(s)  headless browser, crawls   │
│   export: JSON/CSV/list  │  (HTTP)  │ db         PostgreSQL                 │
└──────────────────────────┘          │ mqtt, nodered   events, your flows    │
                                      └───────────────┬───────────────────────┘
                                                      │ /data/<name>.json .csv .rss
                                                      ▼
                                           your scripts, feed readers, flows
```

- The **add-on** works on the page in front of you. You point at things, it finds the others like them, you filter and export. It needs no server for that.
- The **server** repeats the same extraction on its own, on a schedule, in a headless browser, and serves the latest rows as JSON, CSV and RSS.
- The link between them is the **recipe**: the page address, the selector for the items, the fields, the filters, and when to refresh. The add-on sends only that. It never sends your cookies or the page contents.
- The server runs the add-on's own extraction code (`server/apis/extractor.js` is built from `addon/src/lib`). So the server finds the rows the add-on showed you, with one difference: the server visits the page as a signed-out visitor, unless you give it a [sign-in](#311-sign-ins-on-the-server).

**Words used in this manual**

| Word | Meaning |
|---|---|
| Item | One element on the page that matched: a link, a product card, a table row. |
| Row | What an item becomes: its text, its link, its image, and any fields. |
| Field | A named value from inside an item, such as `price`. An extra column. |
| Recipe | A saved "grab this, with these fields, filtered like that". Kept in the browser, or published to the server. |
| API | A recipe published to the server, with a name and a refresh rule. Served at `/data/<name>.json`. |
| Crawl | One reading of an API's page by the server. |
| Sign-in | Recorded steps that sign the server in to a site before it reads a page. |
| Derived dataset | Rows that a Node-RED flow made from crawled results and saved back. |

---

## 2. The add-on

### 2.1 Install and open

**Needs:** Firefox 140 or newer, or Chrome / Edge 116 or newer. Building needs Node.js 20 or newer.

```
cd addon
npm install
npm run build
```

This creates `addon/builds/firefox` and `addon/builds/chrome`.

| Browser | Load it |
|---|---|
| Firefox | `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → `addon/builds/firefox/manifest.json`. A temporary add-on is gone after a restart. To keep it, have Mozilla sign it or use Developer Edition; the [README](../README.md#firefox) has both ways. |
| Chrome, Edge | `chrome://extensions` (`edge://extensions`) → switch on **Developer mode** → **Load unpacked** → folder `addon/builds/chrome`. Pin it from the puzzle-piece menu. After a rebuild, press the reload arrow on its card. |

**Open it:** click the **SiteJanitor** toolbar button, or press `Alt+Shift+J`. The panel opens beside the page (a sidebar in Firefox, a side panel in Chrome and Edge).

**The built-in guide:** the **?** icon in the panel's header opens a guide in a new tab, with a tour of the panel and worked examples. It comes with the add-on and needs no network.

**The panel** has a header with the site name, a shield icon and the **?** icon, and three tabs:

| Tab | For |
|---|---|
| **Extract data** | Grab items, tidy them, add fields, export, publish. |
| **Clean page** | Erase parts of the page and save a cleaned copy of its HTML. |
| **Sign-ins** | Record how you sign in to a site, for the server. |

The panel follows the tab in front. Switch tabs or load another page and it looks at that one. What you grabbed (the selector, fields and filters) is applied to the new page straight away, which is handy when going through several pages of the same site.

### 2.2 Page access

The add-on has no access to any site until you allow it. The shield icon in the header sets how:

| Choice | What happens |
|---|---|
| **Only when I click its toolbar button** (default) | SiteJanitor sees a page only after you click its button while that page is open. On a page it may not see, the panel says *Click the SiteJanitor button to start*. |
| **On every site, automatically** | The browser asks you to confirm. After that the panel works on every page without a click. Useful when working through many pages, and needed to record a sign-in that spans several pages. |

Some pages stay off limits whatever you choose: the browser's own pages (`about:`, `chrome://`), the add-on store and built-in viewers. The panel then says *This page is off limits*.

### 2.3 Grab: "What do you want from this page?"

Four ways to say what the items are. All of them end up as a CSS selector.

**Pick something on the page.** Click the button, then move the mouse over the page. The element under the mouse is outlined, everything that would be grabbed with it lights up, and a label says `12 like this · click to grab them` (or `Only this one · click to grab it`). Click to grab. `Esc` on the page, or *Cancel* in the panel, stops picking. While picking, the page itself does not react to clicks.

After a pick, the row list offers **Fewer** and **More** under *Not quite right?*. SiteJanitor has tried several ways of describing "things like the one you clicked", from the narrowest group to the widest, and starts with the group size most of them agree on. *Fewer* steps to a narrower group, *More* to a wider one.

**Grab all the…** One click each:

| Button | Finds |
|---|---|
| Links | every link (`a[href]`) |
| Images | every image (`img`) |
| Headings | `h1` to `h6` |
| Paragraphs | `p` |
| List items | `li` |
| Table rows | `tr` |

**Use a recipe.** Recipes you saved for this site, or for every site, appear as chips. Click one to apply its selector, fields and filters. The ✕ on a chip deletes the recipe.

**Use a CSS selector.** Open *Use a CSS selector*, type one (for example `article h2 a`) and press *Grab*. An invalid selector is reported under the box.

Starting a new pick, a "grab all" button or a new CSS selector clears the fields you had added, because they belonged to the old items. *Fewer* and *More* keep them.

### 2.4 What a row holds

Every item becomes a row with three built-in values:

| Value | Where it comes from |
|---|---|
| `text` | The text you see in the item, with runs of spaces squeezed into one. For a table row, the cells joined with ` \| `. If there is no text: the image's `alt`, then `aria-label`, then `title`. |
| `url` | The link the item is or sits in, otherwise the first link inside it. Always a full address. `javascript:` links are left out. |
| `image` | The item itself if it is an image, otherwise the first image inside it. Lazy-loading pages are handled (`data-src`, `data-lazy-src`, `data-original`). |

Anything more specific (a price, a date, an author, a second link) is a [field](#27-fields).

### 2.5 Tidy up

| Control | Effect |
|---|---|
| **Keep** | Only rows that match stay. |
| **Drop** | Rows that match go. |
| **No duplicates** (on by default) | Rows that are "the same" are shown once. |
| **Regex** | Keep and Drop are read as regular expressions. |

- Without *Regex*, a pattern means "contains this text", ignoring case. `*` stands for "anything": `report*2026` matches `Report for June 2026`.
- With *Regex*, patterns are JavaScript regular expressions, ignoring case: `\.pdf$`, `^https?://ads\.`.
- A pattern is checked against the row's text, its link, its image address and every field value. A row matches when any of them does.
- **Same row** means: two links to the same address; or two images with the same address; otherwise rows whose text, link and image are all equal. When a duplicate knows something the first row does not (a thumbnail link followed by a titled link to the same page), the text or image is folded into the row that stays.

Filters are part of the recipe: the server applies the same Keep, Drop, Regex and No duplicates on every crawl.

### 2.6 The row list

The heading shows how many rows are left, and "of N" when filters removed some.

| What | Does |
|---|---|
| Hover a row | Highlights the item on the page. |
| Click a row | Scrolls the page to the item. |
| ✕ on a row | Removes that one row. *N removed by hand. Put back* restores them. |
| Refresh icon | Scans the page again, for pages that changed or loaded more. |
| **Erase these from the page** | Deletes the listed items from the page itself. Undo it under *Clean page*. |

Good to know:

- Rows removed by hand with ✕ only affect this export. They are not part of a saved recipe or a published API. To leave rows out for good, use *Drop*.
- The list draws the first 300 rows. *Copy* and *Save* always include all of them.
- On a very large page, SiteJanitor works with the first 5000 matches and says so.

### 2.7 Fields

A field adds one named value from inside each item: every row gets it as an extra column.

1. Click **Add a field, like a price or a date**. The grabbed items stay outlined.
2. Click the value inside one of the outlined items. Clicks outside the items are ignored.
3. Fill in the form and press **Add field**.

| In the form | Meaning |
|---|---|
| **Field name** | The column name. Small letters, digits and `_`, starting with a letter, 30 characters at most. `text`, `url`, `image`, `file`, `key` and `id` are taken. SiteJanitor suggests a name from the element (its `itemprop`, a class, `date` for a `<time>`). |
| **Take** | *Its text*, *Its link*, *Its image*, *An attribute…* or *Its HTML*. |
| **Attribute** | Shown for *An attribute…*. The attributes of the element you clicked are offered: `datetime` of a `<time>`, `title`, `data-price`. Attributes that hold an address (`href`, `src`, `data-src`, …) come out as full addresses. |
| **Only part** | An optional regular expression, ignoring case. The first group is kept, or the whole match when there is no group. `(\d+[.,]\d+)` keeps `129,90` out of `EUR 129,90`. No match gives an empty value. |
| **Where inside the item** | The CSS selector that finds the value inside each item. Filled in from your click. Empty means the item itself. |

Under the form, *In the item you clicked: …* shows what the field gives for that item, so you can adjust *Take* and *Only part* before saving.

- An item that does not have the value gets an empty one. In the row list it shows as `—`.
- Click a field's chip to change it. The ✕ removes it.
- Up to 20 fields per recipe.
- If the list says *The page cannot use one of these fields*, a field's selector or its *Only part* pattern is not valid.

**Advanced: selectors and sample output**, under the rows, shows the exact selector of the items and of every field (each can be copied), and the first three rows as JSON, exactly as an export or a published API gives them:

```json
[
  { "text": "Camp stove Trek 2 EUR 129,90 In stock", "url": "https://shop.example/p/1", "image": "https://shop.example/img/1.jpg", "price": "129,90", "stock": "In stock" }
]
```

### 2.8 Export

The bar at the bottom of *Extract data* exports the rows that are left.

| Format | Contents |
|---|---|
| **JSON** | An object with `page`, `title`, `extractedAt`, `selector`, `count` and `rows`. |
| **CSV** | A header line, then one line per row. Opens in a spreadsheet. |
| **List** | One value per line: the row's link, or its image, or its text. For download tools and scripts. |

- Columns are the built-in ones that hold something (`text`, `url`, `image`), then every field.
- **Copy** puts it on the clipboard. **Save** writes a file into `Downloads/SiteJanitor/`, named after the site and the time: `shop.example-20261226-143007.csv`. An existing file is never overwritten.

### 2.9 Recipes

*Save as recipe* under the row list remembers the selector, the fields and the filters under a name.

- **Offer on every site, not only this one**: tick it for general recipes ("all PDF links"). Otherwise the recipe is offered only on the site you saved it on.
- Recipes live in this browser's add-on storage. They are not synced and not sent anywhere.
- A recipe applied on another page of the same site finds that page's rows straight away.

### 2.10 Clean page

**Erase what you don't want.** Click *Erase by clicking*, then click anything on the page: a banner, a sidebar, an advert. Each click removes one element. Press `Esc` on the page or *Done* in the panel to stop. *Undo* brings back the last thing erased, *Undo all* everything. Only your view changes; reloading the page brings everything back.

**Save a clean copy.** Choose what to leave out of the saved HTML:

| Option | Default | Removes |
|---|---|---|
| Scripts | on | `<script>`, `<noscript>`, script preloads, `on…` attributes, `javascript:` links |
| Comments | on | HTML comments |
| Embedded frames | on | `iframe`, `frame`, `object`, `embed` |
| Styling (CSS) | off | `<style>`, stylesheets, `style` attributes |
| Images and media | off | `img`, `picture`, `svg`, `video`, `audio`, `canvas` |
| Hidden elements | off | Elements that are not displayed |
| Turn relative links into full addresses | on | Nothing: rewrites `href` and `src` so the copy works away from the site |

The panel shows the size before and after (`412 KB → 96 KB · 77% smaller`). *Copy* and *Save* give the clean HTML; saved files go to `Downloads/SiteJanitor/` as `.html`. What you erased is left out too. The live page is not changed by saving.

### 2.11 Publish as an API

Step 4 on the *Extract data* tab hands the recipe to a server. Click **Set up**.

**Connect (first time).** Enter the *Server address* (default `http://127.0.0.1:8787`) and the *API key*. Both are shown at the top of the web console. Use the admin key: the flow key cannot publish. The add-on checks that the address is a SiteJanitor server and that the key works, then remembers both. *Change* reconnects; *Forget this server* removes the stored address and key.

**The form**

| Setting | Meaning |
|---|---|
| **Name** | Becomes the address: `/data/<name>.json`. Small letters, digits and dashes, 60 at most. Publishing under a name that exists replaces that API. |
| **Refresh** | A schedule in plain words. The line under the box shows how the server reads it and when it would run next. Empty, or the *on demand* chip, means never on its own. See [Schedules](#37-schedules). |
| **More pages** | *This page*, *"Next" link* (then pick the link on the page), or *Scrolling*. With either of the last two, *Stop after N pages / loads* (1 to 50, 5 to start with). See [More pages](#39-more-pages). |
| **Also download the files these rows link to** | New files are saved on the server on every run. See [Downloads](#312-downloading-linked-files). |
| **Parts of the address a caller may change** | Shown when the address has a query such as `?q=tents`. Tick a part to let callers supply it. See [Changing parts](#310-changing-parts-of-the-address). |
| **Sign in first** | One of the sign-ins stored on the server, or *No, the page is public*. |
| **More ways to trigger a crawl** | *Slow down while nothing changes*, *Ask the site first whether the page changed*, *Watch a feed*. See [Triggers](#38-triggers). |

**After Publish.** The server reads the page straight away. The panel follows that first crawl and then shows one of:

- **Live. The server found 24 rows.** With *(you see 30 here)* when the numbers differ. A difference usually means the page shows more when you are signed in, or fills itself in later than the server waited.
- **Published, but the first read failed.** With the reason, for example *Nothing on the page matched the selector*.

Below that are the JSON, CSV and RSS addresses with copy buttons, a link to the web console, and *Change and publish again*.

What is sent: the page address, the selector, the fields, the filters, the paging and download choices, the schedule and the triggers. Rows you removed by hand are not sent.

### 2.12 Sign-ins

The *Sign-ins* tab records how you sign in to a site, so the server can do the same before it reads a page that needs an account. It needs a connected server (admin key).

**Record one**

1. Open the site's sign-in page in the tab. Sign out first if you are signed in.
2. Click **Start recording**. A red badge on the page says *SiteJanitor is recording this sign-in*.
3. Sign in as you always do. The panel lists each step: `Type •••••••• into Password`, `Click Sign in`.
4. Click **Stop**.
5. Remove steps that are not part of signing in (the ✕ on a step), such as closing a cookie notice the server will not see again. Give the sign-in a name.
6. Click **Save on the server**.

What gets recorded: what you type into text, e-mail, password, number and similar boxes and into drop-downs; clicks on buttons, links, checkboxes and radio buttons; and `Enter` pressed in a box. Typing into the same box again replaces the earlier step. Boxes your browser filled in by itself are picked up when you send the form. A password always shows as dots. The recording does not interfere with the page.

**After saving,** the server tries the sign-in at once. The list at the top of the tab shows the outcome:

| Status | Meaning |
|---|---|
| *The server is signing in…* | The test is running. |
| *Works. Last signed in …* | Ready to use under *Sign in first*. |
| An error text | Why it failed. See [Sign-ins on the server](#311-sign-ins-on-the-server). |

Each entry also shows which APIs use it, with **Try now** and **Delete**.

Keep in mind:

- **Saving sends the user name and password you typed to your server.** The password is stored encrypted and never shown again, not in the add-on, not in the console and not through the API. Use an account you are happy to automate.
- Sites that ask for a captcha, or a code from your phone, cannot be signed in to this way.
- A sign-in spread over several pages (user name on one, password on the next) needs *On every site, automatically* under the shield icon. Otherwise the recording stops when the next page loads and keeps what you did up to there.
- Saving under an existing name replaces that sign-in and makes the server sign in afresh.

### 2.13 What the add-on stores and sends

| | |
|---|---|
| Stored in the browser | Your recipes, and the server address and API key. |
| Sent to your server | Recipes you publish. Sign-ins you save, including the password you typed. Nothing else. |
| Sent anywhere else | Nothing. The add-on contacts no other address. |
| Browser permissions | `activeTab`, `scripting`, `storage`, `downloads`. Access to all sites only if you choose it under the shield icon. |

---

## 3. The server

### 3.1 The parts

| Container | Job |
|---|---|
| `db` | PostgreSQL: the APIs, their results, sign-ins and the job queue. Has no published port. |
| `app` | The management API, the data addresses and the web console. Prepares the database and generates the keys on first start. |
| `scheduler` | Every few seconds: queues every API that is due, looks at watched feeds, cleans up after workers that died. Exactly one. |
| `worker` | Takes jobs from the queue and crawls with a headless Chromium. One job at a time each. As many as you like. |
| `mqtt` | Mosquitto broker: carries "new result" events. Optional. |
| `nodered` | Node-RED: your own flows on the data. Optional. (`nodered-init` runs once and exits on purpose.) |

`app`, `scheduler` and `worker` are the same image started three ways.

### 3.2 Install, start, stop, update

You need Docker with Docker Compose.

```
cd server
cp .env.example .env          # set at least POSTGRES_PASSWORD and SITEJANITOR_TIME_ZONE
docker compose up -d --build  # the first build downloads a browser and takes a few minutes
docker compose exec app python manage.py apikey   # prints the admin API key
```

Open **http://127.0.0.1:8787** and sign in with that key.

> The Docker setup has not been run end to end yet (see [the status in the README](../README.md#7-status-against-furthergoalstxt)). Everything else was tested without Docker. Expect to adjust small things on the first `docker compose up`.

| Task | Command (in `server/`) |
|---|---|
| Start everything | `docker compose up -d --build` |
| Start without Node-RED and MQTT | `docker compose up -d --build db app scheduler worker` |
| Stop (data stays) | `docker compose down` |
| See what is running | `docker compose ps` |
| Follow the logs | `docker compose logs -f app worker scheduler` |
| More crawling at once | `docker compose up -d --scale worker=3` |
| Print the admin key | `docker compose exec app python manage.py apikey` |
| Print the flow key | `docker compose exec app python manage.py apikey --flow` |
| Apply a changed `.env` | `docker compose up -d` |
| Login for `/admin/` (raw tables) | `docker compose exec app python manage.py createsuperuser` |

**Update to a newer version**

```
git pull
cd addon && npm install && npm run build      # then reload the add-on in the browser
cd ../server && docker compose up -d --build  # database changes are applied when app starts
```

`npm run build` also regenerates `server/apis/extractor.js`, the extraction code the server runs. After changing extraction or filter code in the add-on, always build the add-on first and the server image second.

**Reaching it from other machines.** By default the server listens only on its own machine. Set `SITEJANITOR_BIND=0.0.0.0` (or the server's VPN address) in `.env` and run `docker compose up -d`. This opens the console, Node-RED and the MQTT broker alike. Keep it inside a VPN; see [Security](#4-security).

**On Windows.** Run it inside WSL 2 with the project in the Linux file system, not under `/mnt/c`. The [README](../README.md#on-windows-inside-wsl) has the steps.

**Without Docker** (for working on the code, with SQLite): see the [README](../README.md#server-without-docker).

### 3.3 Settings

All in `server/.env`. Every line is optional. Run `docker compose up -d` after a change.

| Setting | Default | Meaning |
|---|---|---|
| `SITEJANITOR_BIND` | `127.0.0.1` | Where the app, Node-RED and the broker listen. `0.0.0.0` or a VPN address opens them to other machines. |
| `SITEJANITOR_PORT` | `8787` | Port of the console and API. |
| `SITEJANITOR_API_KEY` | generated | The admin key. Empty: generated into `data/state/api-key.txt`. |
| `SITEJANITOR_FLOW_KEY` | generated | The flow key, also the MQTT password of user `flows`. Empty: generated into `data/flow/flow-key.txt`. |
| `SITEJANITOR_LOGIN_SECRET` | generated | Encrypts the passwords of sign-ins. Empty: generated into `data/state/login-key.txt`. Lose it and every sign-in must be recorded again. |
| `SITEJANITOR_TIME_ZONE` | `UTC` | Time zone for schedules such as "every day at 08:00". The example file sets `Europe/Vienna`. |
| `POSTGRES_PASSWORD` | `sitejanitor` | Database password. Set it before the first start. |
| `SITEJANITOR_ALLOWED_HOSTS` | `*` | Host names the server answers to, comma separated. |
| `SITEJANITOR_ADAPTIVE_MAX_FACTOR` | `8` | "Slow down while nothing changes": at most this many times the schedule. |
| `SITEJANITOR_MAX_SKIP_HOURS` | `24` | "Ask the site first": still read the page in full at least this often. |
| `SITEJANITOR_WATCH_SECONDS` | `300` | How often a watched feed or sitemap is looked at. |
| `SITEJANITOR_VARIANT_MAX_AGE` | `3600` | How long the answer for one set of address-part values is reused, in seconds. |
| `SITEJANITOR_JOB_TIMEOUT_SECONDS` | `1800` | A job running longer than this is taken to be stuck. |
| `NODE_RED_PORT`, `MQTT_PORT` | `1880`, `1883` | Ports of the Node-RED editor and the broker. |
| `NODE_RED_PASSWORD` | generated | Password of the editor user `admin`. Empty: generated into `data/nodered/editor-password.txt`. |
| `NODE_RED_ENABLE_PROJECTS` | `false` | Git history for flows. |

**Limits that have no line in `.env`.** The server also reads the settings below, but the Compose file does not pass them on. To change one, add it to the `environment:` block under `x-sitejanitor` in `docker-compose.yml`, for example `SITEJANITOR_MAX_PAGES: "100"`.

| Setting | Default | Meaning |
|---|---|---|
| `SITEJANITOR_MAX_PAGES` | `50` | Highest page limit an API may have. |
| `SITEJANITOR_KEEP_RESULTS` | `10` | Results kept per API in the database. Only the newest is served. |
| `SITEJANITOR_MAX_DOWNLOADS_PER_RUN` | `50` | Files fetched per crawl. The rest follow on the next runs. |
| `SITEJANITOR_MAX_DOWNLOAD_MB` | `200` | Largest file that is downloaded. |
| `SITEJANITOR_MAX_DERIVED_MB` | `10` | Largest derived dataset. |
| `SITEJANITOR_MAX_VARIANTS` | `100` | Sets of address-part values remembered per API. |
| `SITEJANITOR_MIN_REFRESH_SECONDS` | `60` | `?maxAge=` starts a crawl at most this often per API. |

### 3.4 The two keys

Every address except `/api/health` needs a key.

| | Admin key | Flow key |
|---|---|---|
| Print it | `manage.py apikey` | `manage.py apikey --flow` |
| For | The add-on, the console, your management scripts | Node-RED, feed readers, programs that only read |
| Read data (`/data/…`) | yes | yes |
| List APIs, see the queue (`GET /api/…`) | yes | yes |
| Create, change, delete, run an API | yes | no (`403`) |
| Sign-ins (read or write) | yes | no (`403`) |
| Derived datasets (read and write) | yes | yes |
| Sign in to the web console | yes | no |
| MQTT | – | password of user `flows`: listen under `sitejanitor/`, publish under `flows/` |

Send a key in one of three ways:

```
X-API-Key: YOUR_KEY                      preferred
Authorization: Bearer YOUR_KEY
…/data/gear.rss?key=YOUR_KEY             for tools that cannot send headers
```

Give out the flow key wherever reading is enough. A key in an address ends up in logs and saved feed lists, so use the flow key there.

**Changing a key:** set the new value in `.env` and run `docker compose up -d`. After changing the flow key use `docker compose up -d --force-recreate`, so the broker and Node-RED pick it up. Then reconnect the add-on.

### 3.5 The web console

`http://<server>:8787`, signed in with the admin key. The sign-in lasts two weeks. While something is queued or running, the page refreshes itself every few seconds.

**Top sections**

| Section | Shows |
|---|---|
| **Connect the browser add-on** | The server address and the admin key, each with *Copy*. The server's time and time zone, which schedules use. Where results and downloads are written. |
| **Flows (Node-RED)** | Whether events are on, the flow key, and the derived datasets with their links and *Delete*. |
| **Sign-ins** | Shown once there is one. Name, sign-in page, number of steps, status, which APIs use it, **Try now** and **Delete**. |
| **Queue** | Click to open. How many jobs wait and run, and the latest ones: what, why, status, which worker, when. |

**One card per API**

| On the card | Meaning |
|---|---|
| Status pill | **OK**, **Failing** (the latest crawl failed; older rows are still served), **Crawling…**, **Queued**, **Not run yet**, **Paused**. |
| **Run now** | Asks for a full crawl as soon as a worker is free. Works on a paused API too. |
| **Replay to flows** | Sends the latest result to MQTT listeners again without crawling. For building flows. Shown when events are on and there is a result. |
| **Pause** / **Resume** | A paused API is not crawled on schedule and its feed is not watched. Its data stays readable. |
| **Delete** | Removes the API and its stored results. Files it downloaded stay on disk. |
| Facts | Source, selector with keep/drop, fields, changing parts, sign-in, pages, how many rows and how old, crawls skipped by the change check, downloaded files, next run. |
| **Schedule** | Change it and press *Save*. *Read as:* shows how the server understood it. |
| **Triggers and sign-in** | Adaptive frequency, change check, watched feed, sign-in. *Save options*. |
| **Endpoints** | The JSON, CSV and RSS addresses with *Copy* and *Open*. |
| **Code snippets** | Ready-made Python, curl and JavaScript for this API. |
| **First rows** | The first five rows of the latest result. |

What the console cannot change: the selector, fields, filters, the paging mode and the download switch. Publish again from the add-on under the same name for those. The page limit can be changed with `PATCH` in the [management API](#314-management-api).

`/admin/` (*Database admin*) shows the raw tables. It needs its own login, made with `createsuperuser`.

### 3.6 How a crawl runs

1. The scheduler finds the API due and puts a job in the queue. A free worker takes it.
2. If the [change check](#38-triggers) is on and this is an ordinary scheduled run, the worker first asks the site whether the page changed. If not, the crawl is skipped and counted.
3. The worker opens a fresh browser window (1366 × 900), starting from the stored session if the API has a sign-in.
4. It loads the page (30 seconds at most). An answer of 400 or above fails the crawl: *The site answered with error 503.*
5. It gives the page time to finish: up to 8 seconds for the network to go quiet, and up to 8 seconds for the first item to appear. So pages that fill themselves in with JavaScript work.
6. It runs the recipe: selector, fields, Keep, Drop, No duplicates. Then [more pages](#39-more-pages) if set, without repeating rows across pages.
7. If the selector matched nothing at all, the crawl fails: *Nothing on the page matched the selector. The site's layout may have changed.* (Items that matched but were all filtered out are a success with zero rows.)
8. On success: the result is stored, linked files are downloaded if asked, `data/results/<name>.json` and `.csv` are rewritten, and events go out over MQTT.
9. On failure: the reason is stored and shown, an `error` event goes out, and **the last good rows stay served**, marked `"stale": true`.

**Messages you may see**

| Message | Meaning |
|---|---|
| *The page took too long to load.* | No answer within 30 seconds. |
| *The site answered with error N.* | The site refused or is down. |
| *Nothing on the page matched the selector…* | The layout changed, or the server sees a different page than you (signed out, a consent wall, another language). |
| *The selector or a filter pattern is not valid.* | Fix the recipe and publish again. |
| *The site asks to sign in before it shows this page.* / *Signed in, but the site still asks…* | See [Sign-ins](#311-sign-ins-on-the-server). |
| *The crawl was interrupted. It will be tried again.* | Its worker stopped mid-run. |

### 3.7 Schedules

Type the schedule in plain words, in the add-on or the console. Times are in the server's time zone.

| You type | Read as |
|---|---|
| *(empty)*, `on demand`, `manual`, `never`, `off` | On demand only |
| `every 15 minutes`, `every 2 hours`, `every 3 days`, `every week` | Every … |
| `every hour`, `hourly`, `every half hour`, `daily`, `weekly` | Every hour / 30 minutes / day / week |
| `every other day`, `every 2nd hour` | Every 2 days / 2 hours |
| `twice a day`, `4 times an hour`, `3 times per day`, `once a week` | Every 12 hours / 15 minutes / 8 hours / week |
| `every day at 08:00`, `daily at 7am`, `at 8:30` | Every day at that time |
| `weekdays at 7am`, `weekends at noon` | Monday to Friday / Saturday and Sunday |
| `mondays and thursdays at 18:00`, `on mon, wed, fri at 9.30` | Those days |

- Times can be written `8`, `8:30`, `8.30`, `8h30`, `7am`, `7:15pm`, `noon`, `midday`, `midnight`.
- Units: `minute(s)`, `min(s)`, `hour(s)`, `hr(s)`, `day(s)`, `week(s)`.
- The shortest schedule is every minute.
- **"Every …" schedules count from the end of the previous run.** `every hour` means an hour after the last crawl finished, not on the hour. For a fixed time of day, write `… at 08:00`.
- `daily` is "every 24 hours". `every day at 08:00` is a clock time.
- `GET /api/schedule?text=…` tells how a text would be read, without changing anything.

### 3.8 Triggers

What can start a crawl:

| Trigger | Switch it on | Details |
|---|---|---|
| **Scheduled** | *Refresh* when publishing; *Schedule* in the console | See above. |
| **On demand** | *Run now*; `POST /api/apis/<name>/run` | Always a full crawl. |
| **On read, when the data is too old** | `?maxAge=600` on the data address | Answers at once with what there is and crawls in the background if the data is older than 600 seconds. At most one such crawl a minute per API. |
| **Slow down while nothing changes** (adaptive) | *More ways to trigger a crawl*; *Triggers and sign-in* | For "every …" schedules only. |
| **Ask the site first** (change check) | Same places | For scheduled crawls. Not together with a sign-in. |
| **Watch a feed** | Same places | An RSS or Atom feed, or a sitemap. |
| **Chained, condition-based** | Node-RED flows | See the [Node-RED guide](../server/nodered/README.md). |

**Slow down while nothing changes.** Each crawl that finds exactly the same rows as before doubles the wait: `every hour` becomes 2, then 4, then 8 hours, and stays there (8 times the schedule at most). The first crawl that finds a difference brings it straight back to the schedule. The console shows it: *Every hour, slowed to every 4 hours (nothing changed in the last 2 runs)*.

**Ask the site first whether the page changed.** Before a scheduled crawl the server sends one small request, without scripts or cookies. It uses what the site offers ("not modified" answers by `ETag` or `Last-Modified`) and otherwise compares a fingerprint of the page's HTML. If nothing changed, the browser is not started and the console counts a skipped crawl.

- The page is still read in full at least once a day.
- It is not used for *Run now*, a newly published recipe, a `?maxAge=` refresh or a feed change: those always crawl.
- It is not used after a failed crawl, and never with a sign-in.
- If the site cannot be asked, the crawl goes ahead.
- **Leave it off for pages that fill themselves in with JavaScript.** Their HTML can stay the same while the content changes. Leave it off as well for pages whose HTML differs on every load (a timestamp, a token): the check then never skips and only costs a request.

**Watch a feed.** Give the address of an RSS feed, an Atom feed or a sitemap. The server looks at it every 5 minutes. The first look only remembers what is listed; after that, any change in the listed addresses or dates starts a full crawl. This works with any schedule, also *on demand*: the page is then read only when the feed says there is something new. A paused API's feed is not watched.

### 3.9 More pages

| Mode | What the server does |
|---|---|
| **This page** | Reads the one page. |
| **"Next" link** | After each page it follows the link you picked, up to the page limit. |
| **Scrolling** | Scrolls to the bottom again and again until nothing more loads, up to the limit, then reads everything at once. |

- For the "next" link, SiteJanitor stores a selector that describes what the link *is* (`rel="next"`, an id, a label, a class) rather than where it sits, so it still finds the link on page 2.
- Following stops early when the link is gone, hidden or disabled, or when a page brings no new rows.
- With scrolling, each load waits up to 4 seconds for the page to grow.
- The limit is 1 to 50 pages or loads. Rows are not repeated across pages when *No duplicates* is on.

### 3.10 Changing parts of the address

Publish from a page such as `https://shop.example/search?q=tents&sort=price`, tick `q`, and the API takes that part from whoever calls it:

```
/data/shop-search.json            the page as you published it (q=tents)
/data/shop-search.json?q=stoves   the same recipe on the search for "stoves"
```

How it behaves:

| | |
|---|---|
| First call with new values | The server reads that page on the spot and answers when it has it. |
| Waiting | Up to 20 seconds; `?wait=40` waits longer (50 at most). If the crawl takes longer you get status `202`, `{"status": "fetching"}` and a `Retry-After: 5` header: ask again. |
| If that crawl fails | Status `502` with the reason. |
| Reuse | The answer for each set of values is reused for an hour, then read again on the next call. `?maxAge=600` sets another limit for one call. |
| Too many at once | More than 5 unread sets of values waiting for one API: status `429`. Try again in a moment. |
| Remembered | The 100 most recently used sets of values per API. |
| Schedule | Only refreshes the page as you published it. |
| Left out for such reads | Downloads, result files on disk and MQTT events. |
| The answer | Includes `"params"`: the values that were used. |

- `key`, `maxAge` and `wait` mean something to SiteJanitor itself. A part with such a name is offered under another name, like `key_value`. The publish form and the console show the name to use.
- A value can be 300 characters at most.
- The add-on offers the parts of the query (after the `?`). Through the [management API](#314-management-api) any part of the address can be a `{placeholder}`, for example `https://shop.example/category/{slug}`.
- Publishing the API again forgets all stored values.

### 3.11 Sign-ins on the server

A sign-in is recorded in the add-on ([2.12](#212-sign-ins)) and chosen per API under *Sign in first*.

**What the server does with it**

1. Before the first crawl it opens the sign-in page and replays the steps: type, click, press Enter. Each step waits up to 10 seconds for its element.
2. If a password box is still on screen afterwards, signing in failed.
3. Otherwise it keeps the signed-in session (cookies and local storage) in `data/state/sessions/<name>.json` and uses it for every crawl of every API with that sign-in. It does not sign in each time.
4. If a crawl lands on the sign-in page, sees a password box, or finds nothing, the session has probably ended. The server signs in again and retries once.

**Messages**

| Message | What to do |
|---|---|
| *Sign-in step 3: nothing on the page matches "…". The sign-in page may have changed; record the sign-in again.* | Record it again. |
| *The site still shows its sign-in form after the steps ran…* | Wrong user name or password, or the site asks for something extra (a code, a captcha). |
| *The sign-in page answered with error N.* / *The sign-in page took too long.* | The site is down or blocks the server. |
| *The stored password of this sign-in cannot be read (the server's key changed). Record the sign-in again.* | `SITEJANITOR_LOGIN_SECRET` or `data/state/login-key.txt` changed. |
| *Signed in, but the site still asks to sign in before showing this page.* | The account may not have access to that page, or the page itself shows a password box. |

**Good to know**

- Up to 30 steps per sign-in.
- One sign-in can serve many APIs. *Try now* signs in from scratch and replaces the stored session.
- Deleting a sign-in sends the APIs that used it back to reading as a visitor.
- A page that always shows a password box (a "change password" page, or the sign-in page itself) looks signed out to the server and cannot be read with a sign-in.
- The change check is never used together with a sign-in.
- The session files are as good as the password while they last. Protect `data/state`.

### 3.12 Downloading linked files

With *Also download the files these rows link to*, every crawl also fetches the files behind the rows.

- For each row: its link, or failing that its image.
- Each address is fetched once. Later runs fetch only what is new. Failed downloads are tried again on the next run.
- Files go to `data/downloads/<name>/`. Names come from the site, are cleaned up, and get a number if a different file already has that name.
- Ordinary web pages are skipped; only real files are saved. Files over 200 MB are skipped.
- At most 50 files per run. The rest follow on the next runs.
- Files behind the same sign-in are fetched with the crawl's session.
- Each row then carries `"file": "<name>/<file name>"`, the path inside the downloads folder.
- Deleting the API leaves its files in place.

Combine it with *Keep*: `Keep: .pdf` downloads only the PDFs.

### 3.13 Reading the data

| Address | Returns |
|---|---|
| `/data/<name>.json` | The rows plus status |
| `/data/<name>.csv` | The rows as CSV |
| `/data/<name>.rss` | The rows as an RSS feed |
| `/data/derived/<name>.json` (`.csv`, `.rss`) | A derived dataset written by a flow |

```
curl -H "X-API-Key: YOUR_KEY" "http://127.0.0.1:8787/data/gear.json"
```

(In Windows PowerShell write `curl.exe`.)

```json
{
  "name": "gear",
  "source": "https://shop.example/gear",
  "fetchedAt": "2026-12-26T08:00:04+01:00",
  "ageSeconds": 1312,
  "stale": false,
  "lastError": null,
  "pages": 2,
  "count": 24,
  "rows": [
    { "text": "Camp stove Trek 2", "url": "https://shop.example/p/1", "image": "https://shop.example/img/1.jpg", "price": "129,90" }
  ]
}
```

| Key | Meaning |
|---|---|
| `fetchedAt`, `ageSeconds` | When these rows were read, and how long ago. |
| `stale` | `true` when the newest crawl failed and these rows are from an earlier one. |
| `lastError` | Why it failed, or `null`. |
| `pages` | How many pages or loads the rows came from. |
| `rows` | Each with `text`, `url`, `image`, then one key per field, and `file` when downloads are on. |
| `params` | Present when the API has changing address parts: the values used. |

- **CSV**: the columns `text`, `url`, `image` and `file` that hold something, then one column per field.
- **RSS**: one item per row. The title is the row's text, the link its `url` (or image).
- The response header `X-SiteJanitor-Stale` is `1` when the rows are stale. Answers are never cached (`Cache-Control: no-store`).
- `?maxAge=600` asks for a background refresh when the data is older than 600 seconds. You still get the current rows at once.

**Status codes**

| Code | Meaning |
|---|---|
| `200` | The rows. |
| `202` | A read with other address values is still crawling. Ask again. |
| `401` | Missing or wrong key. |
| `404` | No API with that name. |
| `429` | Too many reads with other address values are waiting. |
| `502` | The crawl for these address values failed. |
| `503` | No data yet: the first crawl has not finished, or it failed and there is nothing cached. |

**From a web page.** Scripts on other websites cannot call the server from the browser: it sends no cross-origin permission for web pages, only for the add-on. Read the data from a program (Python, Node.js, a backend), not from page JavaScript on another origin.

**As files.** The latest result of every API is also at `data/results/<name>.json` and `.csv` on the Docker host, and derived datasets under `data/results/derived/`.

**As events.** To be told instead of asking, listen on the MQTT broker; see [3.15](#315-events-and-flows).

### 3.14 Management API

For scripts. Every call needs a key; see [3.4](#34-the-two-keys) for which key may do what. Bodies and answers are JSON. A refused call answers `{"error": "the reason"}`.

| Call | Does | Answers |
|---|---|---|
| `GET /api/health` | Is this a SiteJanitor server? No key needed. | `{"app": "SiteJanitor", "version": "…"}` |
| `GET /api/schedule?text=…` | How a schedule would be read | `description`, `nextRunAt`, `kind` |
| `GET /api/apis` | List all APIs | `{"apis": [...]}` |
| `GET /api/apis/<name>` | The recipe as stored, plus status | see below |
| `PUT /api/apis/<name>` | Create or replace from a recipe, and crawl at once | `201` created, `200` replaced |
| `PATCH /api/apis/<name>` | Change `schedule`, `enabled`, `pageLimit`, `adaptive`, `changeCheck`, `watch`, `login` | the API |
| `DELETE /api/apis/<name>` | Remove it and its results | `{"deleted": "<name>"}` |
| `POST /api/apis/<name>/run` | Crawl now | `202` |
| `POST /api/apis/<name>/replay` | Send the latest result to MQTT listeners again | `409` if events are off or there is no result yet |
| `GET /api/jobs` | The queue: `waiting`, `running`, and the latest 50 jobs | |
| `GET /api/logins`, `GET /api/logins/<name>` | Sign-ins and whether they work. Never the password. | admin key only |
| `PUT /api/logins/<name>` | Create or replace: `{"url": "...", "steps": [...]}`. Tried at once. | admin key only |
| `POST /api/logins/<name>/test` | Try it now | `202`, admin key only |
| `DELETE /api/logins/<name>` | Remove it | admin key only |
| `GET /api/derived`, `GET /api/derived/<name>` | Derived datasets | either key |
| `PUT /api/derived/<name>` | Create or replace: `{"rows": [...], "note": "..."}` or a bare list | either key |
| `DELETE /api/derived/<name>` | Remove one | either key |

**A recipe** (`PUT /api/apis/<name>`). Only `url` and `selector` are required.

```json
{
  "url": "https://shop.example/search?q={q}&sort=price",
  "params": { "q": "tents" },
  "selector": "li.product",
  "fields": [
    { "name": "price", "selector": ".price", "take": "text", "pattern": "(\\d+[.,]\\d+)" },
    { "name": "added", "selector": "time", "take": "attr", "attr": "datetime" }
  ],
  "filter": { "keep": "", "drop": "sold out", "regex": false, "dedupe": true },
  "paging": { "mode": "next", "nextSelector": "a[rel~=\"next\"]" },
  "pageLimit": 5,
  "download": false,
  "schedule": "every 30 minutes",
  "login": "",
  "adaptive": true,
  "changeCheck": false,
  "watch": ""
}
```

| Key | Rules |
|---|---|
| `url` | `http://` or `https://`. May hold `{placeholders}`; each needs a default in `params`. |
| `selector` | CSS selector of the items. |
| `fields` | Up to 20. `take` is `text`, `link`, `image`, `html` or `attr` (then `attr` names the attribute). `selector` empty means the item itself. |
| `filter` | `keep`, `drop`, `regex`, `dedupe`, as in the add-on. |
| `paging.mode` | `none`, `next` (needs `nextSelector`) or `scroll`. `pageLimit` 1 to 50. |
| `schedule` | Plain words; empty for on demand. |
| `login` | Name of a stored sign-in, or empty. |
| `watch` | Address of a feed or sitemap, or empty. |

The easiest way to get a correct recipe is to publish from the add-on and read it back with `GET /api/apis/<name>`.

**What `GET /api/apis/<name>` adds to the recipe**

| Key | Meaning |
|---|---|
| `state` | `running`, `queued`, `failing`, `ok` or `waiting` (not run yet) |
| `enabled` | `false` when paused |
| `scheduleDescription` | The schedule as the server reads it, including any slow-down |
| `nextRunAt`, `lastRunAt`, `lastOkAt` | Times, in the server's time zone |
| `lastError` | Reason of the latest failure, or `null` |
| `rowCount` | Rows in the latest result |
| `skippedRuns` | Crawls skipped by the change check |
| `endpoints` | The `json`, `csv` and `rss` addresses |

**Examples**

```
# crawl now
curl -X POST -H "X-API-Key: ADMIN_KEY" http://127.0.0.1:8787/api/apis/gear/run

# pause, and later resume
curl -X PATCH -H "X-API-Key: ADMIN_KEY" -H "Content-Type: application/json" \
     -d '{"enabled": false}' http://127.0.0.1:8787/api/apis/gear

# new schedule and a higher page limit
curl -X PATCH -H "X-API-Key: ADMIN_KEY" -H "Content-Type: application/json" \
     -d '{"schedule": "weekdays at 7am", "pageLimit": 20}' http://127.0.0.1:8787/api/apis/gear
```

### 3.15 Events and flows

After every crawl the server publishes to the MQTT broker. For an API called `gear`:

| Topic | When | Carries |
|---|---|---|
| `sitejanitor/gear/result` | Every successful crawl. Kept for late joiners. | Everything, the same as `/data/gear.json` |
| `sitejanitor/gear/new` | A crawl found rows it did not have before | Only those rows. A row whose text, link, image or any field changed counts as new. `first` is true on the very first crawl. |
| `sitejanitor/gear/error` | A crawl failed | The reason, and how many cached rows are still served |

Connect with user `flows` and the flow key as password, on port 1883. `sitejanitor/+/new` is the new rows of every API.

No event is sent for a crawl skipped by the change check, for a read with other address values, or for trying a sign-in. Sending events never holds up or fails a crawl.

**Node-RED** (http://127.0.0.1:1880, user `admin`, password in `data/nodered/editor-password.txt`) opens with a starter flow that already listens to these events. Flows read data and save **derived datasets** with the flow key; they cannot change, run or delete an API. Everything about flows, with examples for combining APIs, chaining crawls and alerts, is in the [Node-RED guide](../server/nodered/README.md).

**Replay to flows** in the console sends the latest result again, marked `"replay": true`, so you can build a flow without waiting for a crawl.

### 3.16 Queue and workers

- The scheduler looks every 3 seconds and queues each API that is due. An API is never queued twice.
- Each worker takes the oldest waiting job and runs it. Two workers never get the same job.
- One worker crawls one page at a time. With many APIs or slow sites, run more: `docker compose up -d --scale worker=3`. Run exactly one scheduler.
- Jobs are crawls (scheduled, requested, or a read with other address values) and sign-in tests.
- The console's *Queue* and `GET /api/jobs` show why each job was queued: `schedule` (it was due), `request` (Run now, a new recipe, a `?maxAge=` read, a changed feed), `read` (other address values), `test` (a sign-in).
- A job still running after 30 minutes is taken to be stuck: it is marked failed, and its API runs again at its next scheduled time.
- Finished jobs are kept for 7 days.
- Each worker needs memory for a browser. The Compose file gives it 1 GB of shared memory.

### 3.17 Data on disk, backup, restore

Everything is in plain folders under `server/data/` on the Docker host.

| Folder | Contents | Back up? |
|---|---|---|
| `data/postgres/` | The database: APIs, results, sign-ins, queue | yes |
| `data/state/` | The admin key, the secret that encrypts sign-in passwords, and `sessions/` | yes, together with the database |
| `data/flow/` | The flow key | yes |
| `data/nodered/` | Your flows and the editor password | yes, if you use flows |
| `data/downloads/` | Downloaded files, one folder per API | yes, if you need the files |
| `data/results/` | Latest result of every API as JSON and CSV; `derived/` for datasets from flows | rewritten on every crawl |
| `data/mqtt/` | The broker's stored messages | no |

**Back up:** stop the server and copy the folder.

```
cd server
docker compose down
sudo tar czf sitejanitor-backup.tar.gz data
docker compose up -d
```

`sudo` is needed because `data/postgres` belongs to the database's own user. To back up the database without stopping: `docker compose exec -T db pg_dump -U sitejanitor sitejanitor > sitejanitor.sql`. Keep `data/state/login-key.txt` with it: without that file the stored sign-in passwords cannot be read.

**Restore or move to another machine:** install as in [3.2](#32-install-start-stop-update) but, before the first `docker compose up`, unpack the backup so that `server/data` is in place, and copy your `.env`.

`docker compose down` never deletes data. Deleting an API never deletes its downloaded files.

### 3.18 Limits

| What | Limit |
|---|---|
| API, sign-in and dataset names | Small letters, digits, dashes; 60 characters |
| Fields per recipe | 20; names up to 30 characters |
| Shortest schedule | Every minute |
| Pages or loads per crawl | 50 |
| Page load | 30 seconds |
| Rows the add-on works with on one page | 5000 |
| Results kept per API | 10 (the newest is served) |
| Sets of address-part values per API | 100, each reused for an hour |
| Wait for a first read with other values | 20 seconds, 50 with `?wait=` |
| Steps per sign-in | 30 |
| Downloads | 50 files per run, 200 MB per file |
| Derived dataset | 10 MB |
| `?maxAge=` refresh | Once a minute per API |
| Adaptive slow-down | 8 times the schedule |
| Change check | Full read at least every 24 hours |
| Watched feed | Looked at every 5 minutes; 5 MB at most |
| Stuck job | 30 minutes |

Most of these can be changed; see [Settings](#33-settings).

---

## 4. Security

- **Add-on:** no access to any site until you click its button there or allow every site. It contacts only the server you connect it to.
- **Keys:** every address except `/api/health` needs one. Prefer the flow key wherever reading is enough.
- **Anyone with the admin key can make the server fetch any web address it can reach, including ones inside your network.** Keep the key private and keep the server off the public internet. A VPN is a good fit.
- **Plain `http://`:** fine on one machine or inside a VPN. Across an untrusted network, put the server behind an HTTPS reverse proxy. This matters most when you save a sign-in, because that sends a password.
- **Sign-ins:** passwords are encrypted with a secret kept apart from the database (`data/state/login-key.txt`). They are never sent back. The sessions in `data/state/sessions/` work like the password while they last. Protect `data/state` like a password file, and use accounts made for automation where you can.
- **Node-RED:** the editor needs a sign-in, and gets only the flow key. Anyone who can open the editor can run code in its container.
- **MQTT:** no anonymous access. Only the server may publish under `sitejanitor/`.
- **Network:** the app, Node-RED and the broker listen on `127.0.0.1` unless you change `SITEJANITOR_BIND`. The database has no published port.
- **Extracted data is untrusted.** It comes from web pages. Do not `eval` it, escape it before showing it in HTML, and be careful when opening CSV in a spreadsheet: a cell that starts with `=` can be read as a formula.
- **Be a good guest.** Crawl no more often than you need, use *Slow down while nothing changes* and *Ask the site first* where they fit, and respect the terms of the sites you read.

---

## 5. Problems and what to do

### Add-on

| What you see | Reason and fix |
|---|---|
| *Click the SiteJanitor button to start* | The page has not been unlocked. Click the toolbar button on that page, or choose *On every site* under the shield icon. |
| *This page is off limits* | A browser page, the add-on store or a built-in viewer. Open a regular website. |
| The pick grabs too many or too few | Use *Fewer* / *More*. Or click a different part of the item: the whole card instead of its title. Or type a CSS selector. |
| *Nothing like that on this page* | The selector matches nothing here. Try the refresh icon if the page loads content late. |
| *Nothing left after tidying* | Keep or Drop removed everything. Loosen them. |
| A field is empty in some rows | Those items do not have the value, or have it somewhere else. Open the field and adjust *Where inside the item*. |
| *The page cannot use one of these fields* | A field's selector or *Only part* pattern is not valid. |
| *Copying was blocked by the browser* | Click inside the panel and try again. |
| *No answer from http://…* | The server is not running, the address or port is wrong, or the machine cannot reach it (VPN, `SITEJANITOR_BIND`). |
| *… answered, but it is not a SiteJanitor server* | Something else listens at that address. Check the port. |
| *The server did not accept that API key* | Wrong key, or the flow key. Use the admin key from the console. |
| The recording stops after the first page of a sign-in | Allow SiteJanitor on every site (shield icon) and record again. |
| The add-on is gone after a Firefox restart | It was loaded as a temporary add-on. See [2.1](#21-install-and-open). |

### Server

| What you see | Reason and fix |
|---|---|
| The server finds fewer rows than the add-on | The server is signed out, gets a consent wall or another language, or the page loads its items late. Add a sign-in if the page needs an account. Open the source address in a private window to see what a visitor gets. |
| *Nothing on the page matched the selector* | As above, or the site changed its layout. Pick again on the page and publish under the same name. |
| An API stays **Queued** | No worker is running, or all are busy. `docker compose ps`, `docker compose logs worker`. Open *Queue* in the console. |
| An API is **Failing** but still returns rows | By design: the last good rows are served with `"stale": true`. Fix the cause, then *Run now*. |
| The data is older than the schedule says | *Slow down while nothing changes* has stretched the wait, or the change check skipped crawls. The card shows both. *Run now* forces a full crawl. |
| The change check never skips | The page's HTML differs on every load. Switch the check off. |
| The change check skips although the page changed | The content is filled in by JavaScript. Switch the check off. |
| `503` *No data yet* | The first crawl has not finished or it failed. Look at the card. |
| `202` `{"status": "fetching"}` | A read with other address values is still crawling. Ask again after a few seconds, or add `?wait=40`. |
| `403` with the flow key | That call needs the admin key. |
| A script in a web page cannot fetch the data | Browsers block it; see [3.13](#313-reading-the-data). Fetch it from a program instead. |
| "every day at 08:00" runs at the wrong hour | Set `SITEJANITOR_TIME_ZONE` in `.env`. The console shows the server's time. |
| A sign-in is **Failing** | Read the message; [3.11](#311-sign-ins-on-the-server) lists them. Most often the sign-in page changed: record it again. |
| Console shows *Events off* | The app has no broker address. `docker compose ps` should show `mqtt` running. |
| The `db` container does not start on Windows | The project is on a Windows drive. Move it into the WSL file system. |
| The console is not reachable from another machine | `SITEJANITOR_BIND` is still `127.0.0.1`. |
| Lost the admin key | `docker compose exec app python manage.py apikey` |

For Node-RED and MQTT problems, see [the table in the Node-RED guide](../server/nodered/README.md#10-problems).
