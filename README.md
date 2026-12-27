<p align="center">
  <img src="addon/public/icon/128.png" width="112" height="112" alt="The SiteJanitor icon: a bucket and a broom">
</p>

<h1 align="center">SiteJanitor</h1>

<p align="center">
  <strong>Pull clean data out of messy web pages, and turn it into an API that stays fresh.</strong>
</p>

<p align="center">
  A browser add-on that grabs, tidies and exports what a page holds,<br>
  a server of your own that keeps the data up to date,<br>
  and an assistant that runs on a language model on your own computer.
</p>

<p align="center">
  <a href="#1-install-the-add-on"><strong>Quick start</strong></a> &nbsp;·&nbsp;
  <a href="docs/manual.md"><strong>Manual</strong></a> &nbsp;·&nbsp;
  <a href="docs/use-cases.md"><strong>Use cases</strong></a> &nbsp;·&nbsp;
  <a href="server/nodered/README.md"><strong>Node-RED guide</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Firefox-140%2B-0d9488?logo=firefoxbrowser&logoColor=white" alt="Firefox 140 or newer">
  <img src="https://img.shields.io/badge/Chrome%20%C2%B7%20Edge-116%2B-0d9488?logo=googlechrome&logoColor=white" alt="Chrome and Edge 116 or newer">
  <img src="https://img.shields.io/badge/add--on-Manifest%20V3-334155" alt="Manifest V3 add-on">
  <img src="https://img.shields.io/badge/server-Django%20%C2%B7%20PostgreSQL%20%C2%B7%20Docker-334155" alt="Server: Django, PostgreSQL, Docker">
  <img src="https://img.shields.io/badge/assistant-runs%20on%20your%20own%20computer-334155" alt="The assistant runs on your own computer">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-0d9488" alt="Licence: MIT"></a>
</p>

---

> [!WARNING]
> **You are responsible for what your models do.**
> The assistant, its research, and a model in OpenCode that uses the browser through SiteJanitor all work from your computer. Every search they make and every page they open goes out from your device and under your IP address: to a website, it is you who is visiting.
>
> Watch what they do while they work, and above all when you have let them work without asking. It is up to you to see that they do no damage and do not infringe anybody's rights or property, intellectual property included: copyright, a site's terms of use, other people's data. The authors of SiteJanitor do not answer for what a model does with it, and the software comes [without any warranty](LICENSE).

SiteJanitor has two parts:

| Part | What it does | Folder |
|---|---|---|
| **Browser add-on** (Firefox, Chrome, Edge) | Point at things on a page, filter them, export them, or publish the recipe to the server. Or say what you want to the built-in assistant, which runs on a language model on your own computer. | [addon/](addon/) |
| **Server** (Python, Django, PostgreSQL, Docker) | Re-reads the page on a schedule with a headless browser and serves the rows as JSON, CSV or RSS. Can sign in first, and can download the linked files. | [server/](server/) |
| **Node-RED** (optional, comes with the server) | Your own flows on the collected data: rework rows with JavaScript, combine APIs, get notified, chain crawls. | [server/nodered/](server/nodered/README.md) |

The add-on works on its own. The server is only needed for "Publish as an API". The assistant needs neither the server nor the internet, only a model program such as Ollama on your computer.

This page is the quick start. The [manual](docs/manual.md) explains every control and setting, and the [use cases](docs/use-cases.md) walk through 28 worked examples.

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

A temporary add-on is removed when Firefox restarts. The next section shows how to keep it.

### Firefox: keep it installed

The normal Firefox keeps an add-on only when Mozilla has signed it. Signing your own build is free and takes a few minutes. It does not publish anything: an *unlisted* add-on appears in no catalogue, and you install the signed file yourself.

**Once: get your signing keys**

1. Sign in at [addons.mozilla.org/developers](https://addons.mozilla.org/developers/) with a Mozilla account, and accept the distribution agreement when the site asks.
2. Open [Manage API Keys](https://addons.mozilla.org/developers/addon/api/key/) and generate the credentials. You get two values: the **JWT issuer** (it looks like `user:12345:67`) and the **JWT secret**.

Keep the secret out of the repository. Anyone who has it can sign add-ons in your name.

**For every version you want in your browser**

1. Raise `version` in `addon/package.json`, for example from `0.1.0` to `0.1.1`. Mozilla signs each version number only once.
2. Build it and have it signed. In PowerShell:

   ```
   cd addon
   $env:WEB_EXT_API_KEY = "your JWT issuer"
   $env:WEB_EXT_API_SECRET = "your JWT secret"
   npm run build
   npx web-ext sign --channel=unlisted --source-dir builds/firefox --artifacts-dir builds/signed
   ```

   In other shells set the two variables in that shell's way (`export WEB_EXT_API_KEY=…`), or pass them as `--api-key` and `--api-secret`. The command uploads the build, waits until Mozilla has signed it, and saves the signed `.xpi` file in `addon/builds/signed`.
3. In Firefox, open `about:addons`, click the gear, choose **Install Add-on From File…**, pick the `.xpi` file and click **Add**. Then restart Firefox once if the temporary add-on was still loaded.

The add-on now stays installed. Good to know:

- **Your settings stay.** Recipes, sign-ins and the assistant's memory belong to the add-on's ID, which is the same in every build, so they carry over from one version to the next. What you set up in the temporary add-on is normally kept as well, as long as you do not press **Remove** in `about:debugging`: removing an add-on deletes its data.
- **Updates are by hand.** A signed copy does not update itself. After a code change, repeat the three steps; the new file replaces the old one.
- **The ID belongs to whoever signs it first.** It is `sitejanitor@sitejanitor.local`, set in `addon/wxt.config.ts`. If Mozilla answers that this ID belongs to another account, put in one of your own (for example `sitejanitor@your-name`). Firefox then sees a different add-on, which starts with empty settings.
- **Check before you upload.** `npx web-ext lint --source-dir builds/firefox` runs the same check as Mozilla. Warnings do not stop the signing, errors do. The build has no errors.
- **If the command gives up waiting,** the signing still finishes. Fetch the file from the [Developer Hub](https://addons.mozilla.org/developers/): the add-on, then its version.
- **Source code.** The build is bundled and minified. Mozilla may ask for the readable source; `npx wxt zip -b firefox --mv3` makes `builds/sitejanitor-…-sources.zip`, which you can send along with `--upload-source-code`.
- **Without the command line.** Run `npm run zip`, upload `builds/sitejanitor-…-firefox.zip` at the Developer Hub, choose **On your own** when asked how to distribute it, and download the signed file from there.

**Without signing.** Firefox ESR, Developer Edition and Nightly accept unsigned add-ons: set `xpinstall.signatures.required` to `false` in `about:config`, run `npm run zip`, and install `builds/sitejanitor-…-firefox.zip` with **Install Add-on From File…**. The normal Firefox and Firefox Beta ignore that setting.

### Chrome and Edge

1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Switch on **Developer mode**.
3. Click **Load unpacked** and choose the folder `addon/builds/chrome`.
4. Pin SiteJanitor from the Extensions (puzzle piece) menu so its button is always visible.

It stays installed across restarts, and nothing needs signing. After a rebuild, press the reload arrow on its card.

---

## 2. Use the add-on

1. Open any web page and click the **SiteJanitor** toolbar button (or press `Alt+Shift+J`). The panel opens beside the page.
2. **Grab**: click *Pick something on the page* and click one item; SiteJanitor finds the others like it. Or use a one-click button (Links, Images, Headings, …) or your own CSS selector.
3. **Tidy up**: type in *Keep* or *Drop* to filter (plain text with `*`, or regular expressions). Remove single rows with the ✕.
4. **Fields** (optional): click *Add a field*, then click a value inside one of the outlined items, such as a price or a date. Give it a name. Every row gets that value as an extra column. See [Fields](#fields) below.
5. **Export**: *Copy* or *Save* as JSON, CSV or a plain list. Saved files go to `Downloads/SiteJanitor/`.
6. **Download the files** (optional): when the rows link to PDFs, videos or other files, *Set up* a queue instead of clicking each one. Choose a folder inside Downloads, and whether the files come *All at once*, *A few at a time* or *One by one*. The queue keeps going with the panel closed. Details and limits: [manual](docs/manual.md#29-download-the-files).
7. **Clean page** tab: erase elements by clicking them, stop the page's JavaScript, and save a cleaned copy of the page's HTML.
8. **Sign-ins** tab: record how you sign in to a site, so the server can read pages that need an account. See [Pages that need a sign-in](#pages-that-need-a-sign-in).
9. **Assistant** (optional), to the right of the open tab: say what you want in plain words, and a language model on your own computer sets up the grab, the fields and the filters for you. See [The assistant](#the-assistant) below.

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

### The assistant

The *Assistant* stands to the right of the open tab, so you see it together with whichever tab is open: the rows change on the left while you talk to it on the right. Click its bar to hide it and the strip at the panel's right edge to show it again, and drag the line between the two to give it more or less room. Make the panel wide enough for both: below 560 pixels there is no room for two columns, and the assistant takes the place of the open tab while it shows. It is a conversation about the page in front of you, with a language model that runs on your own computer. SiteJanitor has none built in and uses no internet service: you connect a model program.

1. Install [Ollama](https://ollama.com) (or LM Studio, or llama.cpp) and download a model that can use tools, for example `ollama pull` and the model's name.
2. Go to the **Assistant**, in the lower part of the panel. The address is filled in for Ollama (`http://localhost:11434`; LM Studio: `http://localhost:1234`, llama.cpp: `http://localhost:8080`). Press **Connect**, allow the browser's question, choose the model, press **Use this model**.
3. Say what you want: "all the products with their name, price and rating", "why is the price empty in some rows?", "keep only the PDFs", "remove the cookie bar".

| | |
|---|---|
| **What it sees** | Your selection, its fields and filters, the first rows, and a list of what SiteJanitor itself found wrong with them. The strip at the top of the tab shows the same. |
| **What it can do** | Look at the page, try selectors, select items, add and change fields, set *Keep* and *Drop*, erase parts of the page. It can also change the page itself, as it is loaded in your browser: edit its HTML, stop its JavaScript, and run code of its own inside the page. Every step is listed in the conversation and appears at once. What it sets up in the panel, erases or edits can be undone there; a stop of the JavaScript and code that has run are undone by reloading the page. |
| **Mouse and keyboard** | The assistant has a cursor of its own on the page: a teal arrow that glides to where it goes, so that you can follow it. It points at what it means (a ring is drawn around it), scrolls, and goes back a page without asking. The page does not jump either: it glides to where the assistant scrolls it, by a window's height, by a number of pixels, or straight to an element. Before it clicks, types or presses a key (also a combination such as `Ctrl+A` or `Shift+Tab`), the arrow is already where it would act and you are asked: *Allow*, *Allow, and don't ask again in this chat* (for this site), or *Don't allow*. It reaches what is inside components that keep their inside to themselves (many cookie banners) and inside frames of the same site. After a click the model is told what it did: what left the page, what is new, what says something else now. It never types into password fields. After your *Allow*, the browser may ask whether SiteJanitor may see that site: the access its toolbar button gives ends when a click opens another page. |
| **Screenshots** | A model that takes pictures (a "vision" model) can look at the page as you see it. The picture is of the web page in the tab only: not of the browser's toolbars, the SiteJanitor panel, other tabs or your desktop. It goes to the model you connected, like everything else the assistant reads. Browsers allow such a picture only on a page where you clicked the SiteJanitor button, or when you chose *On every site, automatically* under the shield: choose that when the assistant is to look at pages it opens itself. |
| **Search and new tabs** | When you ask for something the page does not hold, the assistant can search the internet (with the search engine chosen on the *Settings* tab; DuckDuckGo as it comes) or open an address in a new tab. You are shown the search words or the address and asked **every time**; there is no "don't ask again" for these. |
| **Other tabs meanwhile** | While the assistant works on a message, the panel stays on its tab. Go to another tab and use it: the assistant carries on in its own, a tab it opens stays behind yours, and a note in the conversation has *Show its tab*. Only a screenshot needs the tab in front. |
| **Research** | The globe button beside the paperclip researches a question on the internet: the model plans several searches (run on the search engine chosen on the *Settings* tab), picks the pages worth reading, reads them, takes notes on each, looks for what is still missing, and writes a report in which every statement carries the number of its source. Three depths: *Quick* (3 searches, 5 pages), *Standard* (6, 10) and *Deep* (11, 18). No tabs are opened: the pages are fetched in the background as a visitor who is not signed in, and never run. It needs access to every site (the browser asks when you start) and does not ask before each search and page. The list of sources is written by SiteJanitor from the pages that were really read. *Copy* and *Save as Markdown* take the report along. |
| **Settings** | The *Settings* tab is where you let it work without asking: one switch each for running code, mouse and keyboard, searching, and opening tabs (*Ask me* / *Don't ask*), and **YOLO mode** for all four. Switching YOLO off brings back what was set before; *Ask about everything again* brings back every question. A red mark on the assistant's bar shows while any question is off, and every step still appears in the conversation. The same tab sets after how many **steps** on one message the assistant stops (14 as it comes, up to 500, or *No limit*: until it is done or you press *Stop*) and the model's **temperature** (0 steady to 2 varied; unticked, the model program's own). It also holds the **search engine** for the assistant's searches and for research: DuckDuckGo (as it comes), Bing, or another one by its address, such as a SearXNG instance of your own. **Keep your settings** saves everything SiteJanitor keeps in the browser to one file (the model and its key, the switches, the search engine, OpenCode mode, the server, your recipes, the assistant's memory) and brings such a file in again, so that an update or a new installation does not mean setting it up anew. The keys and tokens in it are plain text, and can be left out. |
| **What it cannot do** | Export, download, publish or use a sign-in: it tells you which button to press. It cannot run code on the page, click, type, search or open a tab by itself: you are shown what it wants to do, and it happens only when you allow it, unless you switched that question off on the *Settings* tab. |
| **Pictures and recordings** | Attach them with the paperclip, by pasting or by dropping: a marked-up screenshot, or a voice memo with your request. Models that cannot see or hear are handled safely: the file is turned away before it is sent when the model program says what the model takes (Ollama, llama.cpp), and otherwise taken out of the conversation again if it is rejected. |
| **Long conversations** | A model can read only so much at once. Before that is full, the earlier part of the conversation is summarised by the model and the conversation carries on from the summary. The meter under the message box shows how full it is. |
| **Thinking** | What a reasoning model thinks before it answers is shown in the conversation as a part of its own, written as it comes, which you can hide and show. *Thinking: …* under the message box sets how much the model thinks: Ollama lists the amounts each model takes (off, low, high, …) and those are offered; for other model programs the usual ones are. |
| **Memory** | Say "remember that …" and the assistant keeps a note for later conversations: how you want things done, or how a site is built (kept for that site only). The notes are stored in the browser and given to whichever model you connect. When it only got something right after several failed tries, it analyses what went wrong and asks whether to remember the lesson; nothing is kept without your click. **Memory** under the message box lists and removes notes, saves them to a file outside the browser (Markdown to read, or a JSON backup), and brings a backup in again. |
| **Privacy** | What the assistant reads of a page, screenshots included, goes to the address you connected, and nowhere else. With a model on your own computer, nothing leaves it. The exceptions are a search or an address you allowed (the browser then opens that page, as if you had typed it yourself) and a research you started: its searches go to the search engine you chose (DuckDuckGo as it comes) and each page it reads sees one visit, without cookies. |

A small local model makes mistakes: check the rows. Everything else is in the [manual](docs/manual.md#214-the-assistant).

### OpenCode mode

For those who code with [OpenCode](https://opencode.ai): the model that runs there can use this browser through SiteJanitor to search, open and read pages, click, type, pull out data and run code on a page. SiteJanitor then connects to OpenCode's plugin on this computer (`127.0.0.1`, and nothing else) and carries out what it is sent, in a browser window of its own that leaves your other tabs alone. It is **off** as SiteJanitor comes; switch it on under *OpenCode mode* on the *Settings* tab, with the port and a token both sides hold. The assistant in the panel works as before, beside it. The model there has the same hands as the assistant: a page that glides when it is scrolled (by windowfuls, by pixels, or straight to an element, a text or a place), elements inside components and same-site frames, key combinations, a wait until the page shows something or no longer does, and after each click a report of what it did to the page.

SiteJanitor asks you nothing in this mode: OpenCode does, before a click or code. Use a browser profile without your sign-ins for it, and keep an eye on what the model does there: it works from your device and under your IP address, and what it does is yours to answer for. Details: [manual](docs/manual.md#217-opencode-mode); the messages for whoever writes the plugin: [OpenCode bridge reference](docs/opencode-bridge.md).

### Dictating instead of typing (Firefox, with Blurt)

If the separate add-on **Blurt** is installed (speech to text on your own computer), its microphone button appears in the panel on whichever text box has the cursor: the assistant's message box, a field's name, a filter. Hold the button and talk, or click it to start and again to stop; Blurt's key (`F8` unless you changed it) does the same, and `Esc` throws a recording away. The first time, a SiteJanitor page opens in a tab: press **Allow the microphone** there and leave *Remember this decision* ticked in Firefox's question, then press the microphone button again. SiteJanitor itself never listens; the sound stays inside Blurt. Without Blurt nothing changes. Details: [manual](docs/manual.md#215-dictating-with-blurt).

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

- **Add-on**: no access to any site until you click its button there. It never contacts the network except the SiteJanitor server you connect it to and, if you use the assistant, the model address you connect.
- **Assistant**: the model runs where you point it. An address on the internet would receive parts of the pages you use the assistant on; the panel says which kind of address it is. What the model does is listed in the panel, and what it sets up, erases or edits there can be undone. Code it wants to run on the page is shown to you first and runs only when you allow it: such code can do whatever the page itself can do, in your signed-in session, so read it before you press *Run it*. The same holds for its mouse and keyboard: a click, typed text or a key press happens only after you allowed it (once, or for the rest of the chat on that site), it acts as you with everything you are signed in to, and passwords are never typed. A search on the internet and an address in a new tab are asked about every single time, with the search words or the address shown. On the *Settings* tab you can switch each of these questions off, or all of them (*YOLO mode*), and on again. With a question off, that step happens with nobody looking at it first, on the say-so of a model that a page can mislead, so use it on sites you trust and for work you are watching; a red mark on the assistant's bar shows for as long as any question is off. Screenshots show the web page in the tab and nothing else of your screen, and go only to the model. Web pages, screenshots and search results can contain text meant to mislead a model, so check what it set up and read what it asks to do.
- **OpenCode mode**: off unless you switch it on. Then SiteJanitor connects only to `127.0.0.1`, with a token both sides hold, works in a window of its own, opens only `http` and `https` addresses, never types into a password field or lists what one holds, and does not get around a check for robots. It asks you nothing in this mode: what the model in OpenCode decides is carried out, and OpenCode is where you are asked. Use a browser profile without your sign-ins.
- **Your responsibility**: the assistant and a model in OpenCode act from your device and under your IP address. Watch what they do; seeing that they do no damage and infringe nobody's rights or intellectual property is up to you (see the warning at the top of this page).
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
npm run sbom         # after changing dependencies: the list of libraries under "About" (npm run build does it too)
```

`server/apis/extractor.js` is generated from `addon/src/lib`. The server runs it inside its headless browser, so it finds exactly the rows the add-on shows. After changing extraction or filter code, run `npm run build` and rebuild the server image.

The icon is one drawing, `addon/public/icon/icon.svg`. `npm run icons` makes the toolbar PNGs next to it and copies it to `server/apis/static/apis/icon.svg` for the console. Edit only the file in `addon/`.

| Where | What |
|---|---|
| `src/lib/` | Plain logic with no browser APIs: selectors, extraction, fields, filters, export, HTML cleaning. Unit tested. |
| `src/lib/` (assistant) | `llm.ts` talks to the model program (OpenAI-style chat API). `agent.ts` is the harness: instructions, the loop of model replies and tool calls. `tools.ts` are the tools the model gets, `inspect.ts` what they read from the page, `diagnose.ts` the findings about a selection. `page-tools.ts` are the tools that change the page itself: `page-edit.ts` holds the HTML edits and what is read of the page's scripts, `page-script.ts` the code that is carried into the page's own world to run a script or to stop the page's JavaScript. `pointer-tools.ts` are the tools for the assistant's mouse, keyboard and screenshots, and `pointer.ts` what they do inside the page: aiming at an element or a place (inside components and same-site frames too), the clicks, typing, keys with their combinations and scrolling, and the cursor that is drawn. `smooth-scroll.ts` makes the page glide to where it was scrolled, `page-changes.ts` says what an action did to the page, `page-find.ts` finds an element by its words and says whether the page shows something. `settings-file.ts` is the settings as a file and back. `web-tools.ts` are the search and the new tab, `web.ts` the addresses that may be opened and how a page of search results is read. `conversation.ts` and `compaction.ts` keep the conversation inside the model's context window by summarising it. `attachments.ts` holds the rules for pictures and recordings. `notes.ts` is the assistant's memory: the notes, the `remember` and `forget` tools, the look back at failed tries that offers a lesson, and the notes as a Markdown or backup file and back. `markdown.ts` reads the Markdown of a model's answer into blocks and pieces (tables, lists in lists, links and so on), which the panel's `Markdown` draws as text, never as HTML. `permissions.ts` holds what the assistant may do without asking: the four switches, YOLO mode and the way back, and what the model is told about it. |
| `src/entrypoints/content.ts` | Runs inside the page: picking, outlines, erasing, recording a sign-in, and the assistant's cursor with its clicks, typing and scrolling. |
| `src/entrypoints/sidepanel/` | The panel (React): `Extract`, `Fields`, `Download`, `Publish`, `Clean`, `Logins`, `Assistant`, and on the Settings tab `OpenCode` and `Backup` (the settings to a file and back). `App` lays them out: the tabs above, and below them the assistant in its `Dock`, which can be hidden and resized. `chat.ts` keeps the assistant's conversation and connects its tools to the panel; `consent.tsx` asks you before the assistant runs code on the page, uses its mouse or keyboard, searches the internet or opens a tab, unless you switched that question off: `Settings` is the tab for that and for the model's temperature, and `permissions.ts` keeps the choices in the browser, `search.ts` the search engine that was chosen; `attach.ts` reads attached pictures and recordings, and makes screenshots the size the model gets. |
| `src/lib/blurt.ts`, `src/entrypoints/sidepanel/BlurtMic.tsx` | Dictation with the Blurt add-on (Firefox): the panel shows Blurt's microphone button, a page of Blurt's in a frame, on the text box in use, and types in the text the frame hands over. `blurt.ts` holds the messages the two exchange, the key and the spacing rules. |
| `src/entrypoints/microphone/` | The page (`microphone.html`) on which Firefox is asked to allow SiteJanitor the microphone, for dictation with Blurt. |
| `src/entrypoints/help/` | The built-in guide (`help.html`), opened by the **?** icon. `reference.tsx` and `examples.tsx` hold the text; `mocks.tsx` draws the pictures of the panel from the panel's own styles and icons. |
| `src/entrypoints/background/` | Opens the panel when the toolbar button is clicked (`index.ts`), and runs the download queue (`downloads.ts`; its rules are in `src/lib/downloads.ts`). |
| `public/icon/` | The icon: `icon.svg` (the drawing) and the PNG sizes made from it. |
| `scripts/sbom.mjs` | Makes `src/lib/sbom.json`, the software bill of materials shown in the guide's *About and licences* section. It builds the add-on once with source maps and reads from them which libraries are really inside, then takes versions, licences and licence texts from `node_modules`. A library without a licence file gets its text from `scripts/licences/`. A test fails when the list is out of date or holds a licence that has not been accepted. |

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
- Extra, add-on: a download queue for the files the rows link to; an assistant that runs on a local language model, with tools to look at the page and set up the panel, summarising of long conversations, pictures and sound recordings as attachments, a memory of notes that outlasts the conversation and the model, and the model's thinking shown in the conversation with a choice of how much it thinks.
- Extra, add-on, changing the page itself: stopping the page's JavaScript (a button under *Clean page*), and for the assistant edits to the page's HTML that can be taken back, a look at the page's scripts, and running code inside the page once the user has allowed it.
- Extra, add-on, the assistant's eyes and hands: a cursor on the page that the user sees move, pointing at things, scrolling and going back; clicks, typing and key presses once the user has allowed them; screenshots of the page for models that take pictures; and a search on the internet or an address in a new tab, each asked about every time. The page glides when it is scrolled (also by pixels, and straight to an element), elements inside shadow roots and same-site frames are reached, keys can be combinations, an action reports what it changed on the page, and the assistant keeps to its tab while the user looks at another.
- Extra, add-on: all settings saved to one file and brought in again (with or without keys and tokens), for updates and new installations.
- Extra, add-on, research: a question answered from many pages. The harness plans the searches, runs them, lets the model choose what to read, fetches the pages without opening them, reads their main text, has the model take notes on each, looks for what is missing, and has the model write a report whose statements carry the numbers of their sources. The steps are laid out by the add-on, not left to the model, so that it also works with a small context window: only the notes are kept, not the pages.

"Field naming and collections" is read here as: an API is a collection of rows, each with its named fields.

**Tested**

- Server: its test suite, including real headless-browser crawls of a local test site (fields, changing address parts, sign-ins, change check, adaptive schedule, feed watching, the queue).
- Add-on: unit tests, and a scripted run in a real Chromium against a running server and worker, from picking on a page to reading the published API, including fields, changing address parts and recording a sign-in.
- Add-on in a real Firefox, installed and opened with its actual toolbar button: grabbing, saving a file, publishing, picking a field, and recording a sign-in that the server then used.
- Node-RED: the starter and example flows against a running server, with a stand-in MQTT broker.
- Assistant: unit tests of the harness with a scripted model, and scripted runs in a real Chromium and a real Firefox against Ollama with a small local model: connecting (in Firefox with the real permission question), selecting with fields, repairing a field, erasing page parts, filtering, automatic summarising in an 8k context window, a picture and a spoken recording as attachments, and a model without sound support turning a recording away.
- Assistant's memory: unit tests with a scripted model; the harness against Ollama with a small and a larger local model (remembering on request, a note for one site, using a note in a new chat, forgetting, saving nothing unasked, and writing a lesson after two failed tries); and the panel in a real Chromium with the model's answers scripted (the Memory view, the card for a kept note and taking it back, the question after failed tries, and notes outlasting the panel and a change of model).
- Changing the page itself: unit tests, and scripted runs in a real Chromium and a real Firefox with a scripted stand-in for the model, on local test pages: HTML edits and taking them back, code that runs only after *Run it* (and not after *Don't run* or *Stop*), its result and errors reaching the model, stopping the JavaScript (timers, animation frames, click listeners, code in attributes, a blocked right-click), picking and erasing on a stopped page, and pages with a Content-Security-Policy (one that forbids added code, one that signs its scripts). Also the harness against Ollama with a small and a larger local model choosing the tools themselves, outside the browser: an HTML edit and taking it back, reading the page's scripts, code that ran after it was allowed and not after it was refused, and stopping the JavaScript.
- Assistant's thinking: unit tests, and the panel in a real Chromium against Ollama with two local models, one with amounts of its own and one that only thinks or does not: the amounts offered are the ones Ollama lists for the model, the thinking is written into the conversation as it comes and apart from the answer, hiding and showing it (and new thinking coming as the last was left), and *off* and the highest amount reaching the model program and changing what the model does.
- Assistant's mouse, screenshots, search and tabs: unit tests, and runs in a real Firefox on a local test shop. With a scripted stand-in for the model: a screenshot (of the page only, with the cursor in it) reaching the model, a click at a place taken from the screenshot, pointing, typing with Enter, scrolling, going back, a button, a tick box, the cursor gliding between places, the questions before a click and before typing, and "don't ask again"; a tab that was refused and so not opened, the question coming again for the next one, a `javascript:` address turned away, and a search whose results were read from DuckDuckGo's live page in the new tab. With the build as it is installed, after a click on its toolbar button and with the real sidebar open beside the page: the screenshot showing the page without sidebar and toolbars, the site access asked for with the first *Allow* carrying the assistant over to the next page, and a screenshot there turned away with the reason. With a local vision model in Ollama choosing the tools itself: a screenshot, pointing at the cheapest product, clicks and typing after the questions, and a search on the internet.
- Settings tab: unit tests for the switches, YOLO mode and its way back, and the temperature; and a run in a real Firefox with the build as it is installed, the real sidebar and a scripted stand-in for the model: code asked about and refused, then run without a question once switched off, with the model's instructions saying so; YOLO mode on and off, back to what was set; every question back and asked again; a search and a new tab opened without a question (the search engine's name pointed at the test computer, so nothing went out), the new tab read once every site was allowed; the temperature sent as set and left out when unticked; and the choices kept when the panel is opened again.
- Steps on one message: unit tests, and a run in a real Firefox with a stand-in model that asks for a tool again and again: stopped after 14 steps as it comes, after 5 when set to 5, and with *No limit* not stopped until the model said it was done; the choice kept when the panel is opened again.
- Memory to a file and back: unit tests, and a run in a real Firefox: the Markdown file and the backup saved into the Downloads folder and read from the disk, every note forgotten, the backup brought in (all notes back), brought in a second time (nothing kept twice), and a file that is no backup turned away.
- Research: unit tests for reading a page as text (its main part, encodings, what is no page), for cutting a long page down to what a question is about, and for the whole run with a scripted model, search and pages (a page read once, failed searches and pages, local addresses and redirects to them never used, two pages a site, further rounds, stopping, a small window). A run in a real Chromium with stand-ins for the search, the pages and the model: the card, 5 searches and 10 pages in two rounds, a page that failed and one that said nothing, numbers linked to their pages, the sources listed from what was read, the report saved to Downloads, a question about it afterwards reaching the model with the report, no tab opened. And a real run in a real Firefox, with the add-on's folder as it is installed, the access to every site asked for from the card, the real search, real pages and a model in Ollama: 3 searches, 5 pages read, and a report with a table and linked sources after a minute and a half; the requests carried no cookie, no referrer and no Origin.
- Search engine: unit tests for the built-in engines, the address of another one as it gets typed (and what is refused), what was stored, Bing's results with their wrapped addresses taken off (from a result as Bing sent it), a SearXNG results page, and the assistant's search going to the engine that was chosen. A run in a real Firefox: the card on the Settings tab with each choice, a wrong and a right address, the choice kept in the browser; then, with Bing chosen, a real research with a model in Ollama: 3 searches, all to Bing and none to DuckDuckGo, 5 pages read, a report with linked sources.
- Markdown in the answers: unit tests for the reader (emphasis, links and which addresses may be one, tables, lists in lists, quotes, code, text that is still arriving), and a run in a real Firefox with a scripted stand-in for the model sending its answer in small pieces: a table drawn as a table with bold cells, a wide table scrolled inside the answer while the panel kept its width, lists in lists, tick boxes, a quote, links opening in a new tab, HTML shown as typed, and no picture fetched.
- Gliding scroll, components and frames, key combinations, waiting, the report after a click, and other tabs meanwhile: unit tests (the glide with a clock of its own, shadow roots, change reports, the settings file), and runs in a real Chromium and a real Firefox (the build folder as it is installed) on a local test page with a stand-in for OpenCode's plugin: buttons inside an open and a closed shadow root and inside a same-site frame listed, clicked and typed into; a 200-pixel scroll arriving in some 30 steps and a windowful in under half a second, seen in the page's own scroll events and in a picture taken halfway; an element 5,000 pixels down brought into the window by its text and clicked by the id that came back; a wait met after 1.3 seconds and one that ran out; the banner reported as gone after the click on it; and all of it once more in a tab that was not in front. In Chromium, with a stand-in model: the panel staying on its tab while another was in front, clicking there, opening a tab behind, and the note with *Show its tab*.
- Settings to a file and back: unit tests, and a run in a real Firefox: saved with and without keys and read from the disk, a wrong file turned down, the browser's storage wiped, the file brought in, everything back.

**Not yet run**

- Everything Docker: the Compose file, the images, PostgreSQL, the three-container split, the Mosquitto and Node-RED containers. All of the above was tested without Docker (SQLite, one worker process, a stand-in MQTT broker).
- Several workers at once against PostgreSQL.
- Sign-in recording on real-world sites. It was tested on a local test site with a plain form.
- Live page editing in a browser with a real model choosing the tools (the browser runs above used a scripted stand-in for the model; the real models were run against the harness outside the browser), and on real-world sites.
- The assistant with LM Studio and llama.cpp (only Ollama was run), with a model that has no tool support or takes no pictures (those paths are covered by unit tests only), and on real-world sites: it was tested on a local test shop.
- The assistant's memory in Firefox, and in a browser with a real model answering (the real models were run against the harness outside the browser).
- The assistant's thinking in Firefox, and with LM Studio and llama.cpp: how they send the thinking, and whether they heed or reject the chosen amount, is covered by unit tests only.
- OpenCode's own plugin against the new actions (`show`, `wait`, `pixels`, key combinations, `changes`): the runs used a stand-in for it. The plugin has to pass these on for a model to use them.
- The gliding scroll, components and frames on real-world sites (they were run on a local test page), and other tabs meanwhile in Firefox's real sidebar (that run drove the panel as a tab in Chromium).
- The assistant's mouse, screenshots, search and tabs in Chrome and Edge, with the conversation held in Firefox's real sidebar (the runs drove the panel in a window of its own, and the browser's question about a site was answered by a setting, not by a click), and on real-world sites other than DuckDuckGo's results page. Sites can tell the assistant's clicks and typing from a person's and may ignore them.

---

## 8. Author, licence and third-party software

SiteJanitor was written by Rene Radojčić (<rene.radojcic@atristech.com>).

It is released under the [MIT licence](LICENSE): you may use, copy, change and pass it on, also commercially, as long as the copyright notice and the licence text stay with it. It comes without any warranty.

The add-on contains five third-party libraries, all under the MIT licence: `react`, `react-dom`, `scheduler`, `wxt` and `@wxt-dev/browser`. The exact versions and the full licence texts are in the add-on itself: open the guide with the **?** icon and go to *About and licences*. The same list is in `addon/src/lib/sbom.json`. The server's libraries are named in `server/requirements.txt`.
