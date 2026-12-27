# SiteJanitor manual

The full guide to the browser add-on and the server. For a quick start, see the [README](../README.md). For worked examples, see the [use cases](use-cases.md). For Node-RED flows, see the [Node-RED guide](../server/nodered/README.md).

**Contents**

1. [How it fits together](#1-how-it-fits-together)
2. [The add-on](#2-the-add-on)
   - [Install and open](#21-install-and-open) · [Page access](#22-page-access) · [Grab](#23-grab-what-do-you-want-from-this-page) · [What a row holds](#24-what-a-row-holds) · [Tidy up](#25-tidy-up) · [The row list](#26-the-row-list) · [Fields](#27-fields) · [Export](#28-export) · [Download the files](#29-download-the-files) · [Recipes](#210-recipes) · [Clean page](#211-clean-page) · [Publish as an API](#212-publish-as-an-api) · [Sign-ins](#213-sign-ins) · [The assistant](#214-the-assistant) · [Dictating with Blurt](#215-dictating-with-blurt) · [What it stores and sends](#216-what-the-add-on-stores-and-sends) · [OpenCode mode](#217-opencode-mode)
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
- The link between them is the **recipe**: the page address, the selector for the items, the fields, the filters, and when to refresh. The add-on sends only that to the server. It never sends your cookies or the page contents there.
- The **assistant** is optional: a language model that runs on your own computer, which you can tell in plain words what you want from the page. It looks at the page and sets up the panel for you. It needs no SiteJanitor server either, only a model program such as Ollama. See [The assistant](#214-the-assistant).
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
| Model | A language model: a program that reads text (some also pictures and sound) and writes an answer. Here it runs on your own computer, inside a model program such as Ollama, LM Studio or llama.cpp. |
| Context window | How much a model can read at once: its instructions, the conversation and what it looked at, counted in tokens (a token is about four characters). |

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
| Firefox | `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → `addon/builds/firefox/manifest.json`. A temporary add-on is gone after a restart. To keep it, have Mozilla sign your own build (free, and without listing it publicly), or use a Firefox that accepts unsigned add-ons; the [README](../README.md#firefox-keep-it-installed) has the steps for both. |
| Chrome, Edge | `chrome://extensions` (`edge://extensions`) → switch on **Developer mode** → **Load unpacked** → folder `addon/builds/chrome`. Pin it from the puzzle-piece menu. After a rebuild, press the reload arrow on its card. |

**Open it:** click the **SiteJanitor** toolbar button, or press `Alt+Shift+J`. The panel opens beside the page (a sidebar in Firefox, a side panel in Chrome and Edge).

**The built-in guide:** the **?** icon in the panel's header opens a guide in a new tab, with a tour of the panel and worked examples. It comes with the add-on and needs no network. Its last section, *About and licences*, names the version and the author, and holds the software bill of materials: every library with code inside the add-on, with its version, licence and licence text, and the tools used to build it.

**The panel** has a header with the site name, a shield icon and the **?** icon, four tabs, and below them the assistant:

| Tab | For |
|---|---|
| **Extract data** | Grab items, tidy them, add fields, export, publish. |
| **Clean page** | Erase parts of the page and save a cleaned copy of its HTML. |
| **Sign-ins** | Record how you sign in to a site, for the server. |
| **Settings** | What the assistant may do without asking, the search engine it uses, how long it works on one message, the temperature of its model, and which pages SiteJanitor may see. See [Settings](#assistant-settings). |

In a panel of the usual width the first two tabs are named *Extract* and *Clean*, and the tabs have no icons; a wider panel shows the full names and the icons.

**The assistant** has the right part of the panel, whichever tab is open: you say in plain words what you want from the page, to a language model on your own computer, and watch the rows change beside it. Click its bar (*Assistant*) to hide it: it becomes a strip at the panel's right edge, and a click on the strip shows it again; the conversation, and what you had typed, are kept. Drag the line between the tab and the assistant left or right to give it more or less room (with the keyboard: move to the line with Tab, then the left and right arrow keys). The panel remembers both for next time. While the assistant is hidden and at work, the strip says *Working…*, and it opens by itself when the assistant asks you something. Two columns need a panel at least 560 pixels wide, so drag the panel's own edge to make it wider. In a narrower panel the assistant takes the place of the open tab while it shows, and a click on a tab brings the tab back. See [2.14](#214-the-assistant).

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

### 2.9 Download the files

When the rows point to files (PDFs, videos, pictures, archives), the add-on can fetch them all as a queue, so you do not click each one. The **Download the files** card appears under the row list as soon as the rows hold web addresses. Grab and tidy first: the queue takes exactly the rows that are left, in list order. Then click **Set up**.

| Control | What it does |
|---|---|
| **Files** | Shown when the rows hold more than one kind of address: *Links*, *Images*, or a field that holds addresses. |
| **Save into** | A folder inside your browser's Downloads folder, for example `Videos/Course 1`. It is made if it does not exist. Empty means Downloads itself. The suggestion is `SiteJanitor/<site>`; once you type your own, it is remembered. |
| **All at once** | Every file starts right away. Good for a handful of small files. |
| **A few at a time** | 2 to 10 files at the same time. When one is finished, the next one starts. |
| **One by one** | One file after the other, in list order. Slowest, and kindest to the site. |
| **File names** | *As on the site*: the name in the address (`report.pdf`). *From the row's text*: what the row says, with the file type from the address. *Numbered, in list order*: `01 report.pdf`, `02 …`, so the files sort like the list. |
| **Download … files** | Starts the queue. |

Rows without a web address are left out, and an address that appears twice is fetched once. The card says how many of each there are. Two files never get the same name; the later one becomes `report (2).pdf`.

**While it runs** the card lists every file with its state: waiting, downloading (with the size so far), saved, or failed with the reason.

| Button | What it does |
|---|---|
| **Pause** / **Carry on** | Pause starts no new file. Files already under way finish. |
| **Stop** | Cancels the files under way and leaves the rest out. |
| **Try … again** | After the queue is through: fetches the files that failed or were left out. |
| **Show the folder** | Opens the folder in your file manager. |
| **Close** | Clears the finished queue, ready for the next list. |

The queue is run by the add-on's background script, not by the panel. You can close the panel, switch tabs or load another page, and it carries on. Open the panel again to see how far it is.

**Limits**

- **The folder is always inside the Downloads folder.** Browsers do not let an add-on save anywhere else or show a folder chooser. An address such as `C:\Videos` or `/home/me/videos` is refused. To save on another disk, change the Downloads folder in the browser's settings, or move the folder afterwards.
- **The queue fetches whatever the address gives.** A link to a web page is saved as a web page. Filter first: `.pdf` or `.mp4` in *Keep*.
- **Only plain file addresses work.** Videos on streaming sites are sent in many small pieces and are not one file. A video the page plays from a plain file can be fetched: add a field that takes the attribute `src` of the `video` (or `video source`) element, then choose that field under *Files*.
- **A name without a file type.** An address like `/download?id=7` has no file name. The file is named after the address's last part or the row's text and may have no extension. The file itself is fine; rename it, or use *From the row's text* to get readable names.
- **Sign-ins**: the files are fetched by the browser itself, with its cookies, so files behind a sign-in work while the browser is signed in. A site that only hands out files to its own pages (it checks where the request comes from) may refuse; such files show *The site refused*.
- **All at once is not unlimited.** Browsers usually open no more than about six connections to one site, so more files than that wait inside the browser. Many sites slow down or block a visitor who asks for dozens of files at the same moment; use *A few at a time* or *One by one* for long lists.
- **One queue at a time.** Set up the next list when the current one is through.
- **Until the browser closes.** The queue is kept in the browser's memory for the session. Closing the browser ends it; files not yet started are not fetched later. Files already saved stay.
- **Nothing is overwritten.** If a file with that name exists, the browser adds a number: `report (1).pdf`. Running the same list twice gives you two copies.
- **No resume for a broken file.** A file that failed is fetched again from the start by *Try … again*.
- **The browser's own download list** shows every file too. Cancelling a file there marks it as failed in the queue, and the queue moves on.
- **Private windows**: in Firefox the files stay out of the normal download history. Chrome and Edge give add-ons no way to do that, so there they appear in the normal download list.
- The row list works with the first rows the page scan returns (the panel says so when a page has more); the queue cannot hold more files than the list has rows.

For files that should be fetched again and again without you, by a server, see [3.12](#312-downloading-linked-files).

### 2.10 Recipes

*Save as recipe* under the row list remembers the selector, the fields and the filters under a name.

- **Offer on every site, not only this one**: tick it for general recipes ("all PDF links"). Otherwise the recipe is offered only on the site you saved it on.
- Recipes live in this browser's add-on storage. They are not synced and not sent anywhere.
- A recipe applied on another page of the same site finds that page's rows straight away.

### 2.11 Clean page

**Erase what you don't want.** Click *Erase by clicking*, then click anything on the page: a banner, a sidebar, an advert. Each click removes one element. Press `Esc` on the page or *Done* in the panel to stop. *Undo* brings back the last thing erased, *Undo all* everything. Only your view changes; reloading the page brings everything back.

When the assistant has edited the page's HTML (see [2.14](#214-the-assistant)), a second line appears here: *2 edits by the assistant*, with its own *Undo* and *Undo all*.

**Stop the page's JavaScript.** *Stop JavaScript on this page* is for pages that will not leave you alone: pop-ups that come back after you erased them, right-click or copying that is blocked, a page that refreshes or moves by itself.

| What is stopped | How |
|---|---|
| Timers and animation frames | Everything that is waiting to run is cancelled, and the page's code can no longer schedule anything. |
| Reactions to clicks, keys, scrolling, copying, the mouse | These events no longer reach the page's code. What the browser itself does with them goes on: links lead somewhere, you can type, scroll, select and copy. |
| Code written into the HTML | `on…` attributes and `javascript:` links are taken out. |
| New requests by the page's code | `fetch`, `XMLHttpRequest`, `WebSocket` sending and beacons do nothing. |

- Buttons, menus and "load more" that are made with JavaScript stop working too. Stop it after the page shows what you want.
- It cannot be undone: reload the page to bring the JavaScript back.
- It works on the page as it is running, so two things are out of reach: code that was already waiting for an answer from the network, and code that watches the page for changes. A listener that the page put on the window itself, for the first phase of an event, also still runs. For most pages this makes no difference.
- SiteJanitor keeps working on a stopped page: picking, erasing, fields and exports are not affected.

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

### 2.12 Publish as an API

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

### 2.13 Sign-ins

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

### 2.14 The assistant

The *Assistant*, in the lower part of the panel, is a conversation with a language model about the page in front of you. You say what you want ("all the products with their name, price and rating"), and the model looks at the page and sets up the panel: what to grab, the fields, the filters. It sees what you have selected and what is wrong with it, so you can also ask "why is the price empty in some rows?" and have it repaired.

SiteJanitor has no model built in, and uses no service on the internet. You point it at a model program on your own computer.

**What you need**

| Program | Its address | Notes |
|---|---|---|
| [Ollama](https://ollama.com) | `http://localhost:11434` | Download a model first: `ollama pull` and the model's name. |
| [LM Studio](https://lmstudio.ai) | `http://localhost:1234` | Load a model and start its local server (*Developer* tab). |
| llama.cpp (`llama-server`) | `http://localhost:8080` | One model per server. |

Any other program that speaks the same "OpenAI-style" chat API works too (`GET /v1/models`, `POST /v1/chat/completions`). Choose a model that can use tools; most recent ones can. A larger model makes fewer mistakes with selectors.

**Connect a model**

1. Go to the *Assistant*, to the right of the open tab (click the strip at the panel's right edge if it is hidden). The first time, it shows *Connect a model*.
2. **Address**: where the model program listens. The box suggests the three above. `localhost:11434` is enough; SiteJanitor adds `http://` and `/v1`.
3. **API key**: empty for the local programs. Fill it in for a server that asks for one.
4. Press **Connect**. The browser may ask whether SiteJanitor may reach that address: allow it. The line above the button says where the address is: on your own computer, on your own network, or on the internet. That matters, because parts of the pages you use the assistant on are sent there.
5. Choose the **Model** from the list the server returned.
6. **Context**: how much the model can read at once. Leave it on *Ask the server*: Ollama and llama.cpp tell SiteJanitor. For other programs choose the size the model is loaded with there; without it, 8k tokens are assumed.
7. **Summarise the conversation when it gets too long for the model**: leave it on. See [the context window](#the-context-window-and-summarising) below.
8. Press **Use this model**.

To change any of this later, click the model's name under the message box. *Forget this model* removes the stored address, key and model.

**Talk to it**

- The strip at the top shows what the assistant is told about the panel with every message: *Sees 12 rows, 3 fields · 2 things to look at*. Open it to read the selector and the list of things SiteJanitor itself found wrong. *Pick something on the page* lets you click an item first, so that "this" and "these" mean something.
- Type in the box and press `Enter`. `Shift+Enter` starts a new line. While nothing has been said yet, a few starter questions are offered as buttons.
- While the model works, the button becomes **Stop**.
- What a reasoning model thinks before it answers appears as a part you can hide and show, and *Thinking: …* under the message box sets how much it thinks. See [Thinking](#thinking).
- The model's answers are drawn as formatted text when it writes Markdown, as most models do: headings, bold, italic and struck-through text, lists (also lists inside lists, numbered ones, and tick boxes), tables, quotes, `code` and code blocks, and links. A table wider than the panel is scrolled sideways inside the answer. A link opens in a new tab and shows its address when you point at it, whatever its words say; only web and e-mail addresses become links. Everything is drawn as text: HTML in an answer is shown as typed and never run, and pictures are not loaded (a picture becomes a link to it).
- Each thing the assistant does appears as a line: *Looked over the page*, *Selected 12 items with …*, *Set 3 fields: name, price, rating*. Click a line to see exactly what it asked for and what came back.
- Everything it changes, you see in the panel straight away, and can change yourself on the *Extract data* tab. The assistant and you work on the same setup.
- **New chat** forgets the conversation and starts again. The conversation is kept only while the panel is open; closing it ends it. What should outlast it goes into the assistant's [memory](#memory).

**What the assistant can do**

| It can | With |
|---|---|
| Look at your selection: how many items, what kind, the HTML of one | what you have grabbed |
| Get an overview of the page: headings, the blocks it is made of (navigation, banners, cookie bars, footer), the lists on it | the page |
| Find where some text is on the page, and the selector for "things like it" | the page |
| Try a selector out, and read the HTML of an element | the page |
| Select items | the same as *Use a CSS selector* |
| Add, change and remove fields | the same as *Fields* |
| Set *Keep*, *Drop*, *Regex* and *No duplicates* | the same as *Tidy up* |
| Read the rows, and scroll the page to one | the row list |
| Erase parts of the page, and bring them back | the same as *Clean page* |
| Edit the page's HTML: replace what is inside an element, or the element itself, put HTML before or after it, set its text, set or remove an attribute (its `style` and `class` too) | the page, for this visit; each edit can be taken back |
| Look at the page's JavaScript: its scripts in order, the code of those written into the page, how many elements carry code in an attribute | the page |
| Run code of its own inside the page: change a variable or a function of the page, take away what its code set up | the page, for this visit, **after you allowed it** |
| Stop the page's JavaScript | the same as *Clean page* |
| Remember something for later conversations, and forget it again | its [memory](#memory) |
| Point at something on the page, scroll, go back a page | its [cursor](#the-assistants-mouse-screenshots-and-the-internet) on the page |
| Click, double-click, type into a field, press a key | the page, **after you allowed it** |
| Take a screenshot of the page, if the model takes pictures | the page as its tab shows it |
| Search the internet, open an address in a new tab | a new tab, **after you allowed it, every time** (unless you switched the question off, see [Settings](#assistant-settings)) |

One thing the assistant does not do in answer to a message, but when you press a button: [research on the internet](#assistant-research), the globe beside the paperclip. It makes several searches, reads many pages in the background and writes a report with its sources.

**What it cannot do:** copy or save an export, download files, save a recipe, publish to a server, or record or use a sign-in. It will tell you which button to press. And it cannot run code on the page, click, type, search or open a tab without your say. This is on purpose: everything the assistant does can be seen in the panel, and nothing leaves your browser because a model decided so.

**Changing the page itself.** "Make the headline say …", "remove the script that brings the pop-up back", "stop this page from blocking right-click": the assistant can change the page as it is loaded in your browser, its HTML and its JavaScript. Only this visit changes. The site is not touched, and reloading the page brings the original back.

- **HTML** is edited by SiteJanitor on the assistant's word. An edit shows as a line (*Replaced the content of 1 element on the page*) and can be taken back: ask the assistant, or use *Undo* next to *edits by the assistant* on the *Clean page* tab. Code inside HTML that the assistant puts into the page is left out (script elements, `on…` attributes, `javascript:` addresses): code has only one way in, the next one.
- **Code.** When the assistant wants to run JavaScript in the page, the conversation shows the code and what the assistant says it does, with three buttons: **Run it**, **Run, and don't ask again in this chat** (for this site, until *New chat*), and **Don't run**. Nothing runs before you choose; *Stop* counts as *Don't run*. The code runs as the page itself: it can do whatever the page can do, with everything you are signed in to there. So read it, and do not allow code you do not understand on a page where you are signed in to something that matters. A page can hold text written to talk a model into running something: that is what the question is for.
- What the code returns, and what it writes to the console, goes back to the assistant. Code that waits for something is given 8 seconds. What code changed cannot be taken back, except by reloading the page.
- **Pages that forbid added code.** Some sites send a security policy (Content-Security-Policy) that lets only their own scripts run. On such a page the code is not run, and the assistant is told so. Editing the HTML, erasing and stopping the JavaScript work there all the same.
- **Stopping the JavaScript** is the same as the button on the *Clean page* tab, see [2.11](#211-clean-page). The assistant is told to do it only when you ask for it.
- A script that has run stays in effect when its element is erased or edited. To change what a page's code does, the assistant has to change what that code set up (with code of its own), or stop everything.

#### The assistant's mouse, screenshots and the internet

"Show me where the delivery costs are", "go to the next page", "search this shop for a tent", "look at the page and tell me what is odd about it", "search the internet for reviews of this one": the assistant can move about the page as you do, look at it, and, when you ask for something the page does not hold, leave it.

**The cursor.** The assistant has a cursor of its own: a teal arrow drawn over the page. It never jumps. It appears in the middle of the window and glides to where it goes, in about a third of a second for a short way and about a second across the whole window, so that you can follow it with your eyes. It is a drawing, not your real mouse pointer: yours stays yours, and you can keep using the page. *New chat* and closing the panel take it away.

| The assistant | What you see | Asked first? |
|---|---|---|
| Points at something | The arrow goes there and a ring pulses around it. The page is told that the mouse is over it, so menus that open on hover open. | No |
| Scrolls: a window's height up or down, a number of pixels ("down by 200"), sideways, to the top or the end | The page glides there | No |
| Goes back a page | The page before, as with the browser's back button | No |
| Clicks or double-clicks | The arrow goes there first; after your yes, a ripple shows the click | **Yes** |
| Types into a field, optionally followed by Enter | The arrow goes to the field; after your yes, the text is in it | **Yes** |
| Presses a key: Enter, Escape, Tab, Space, the arrows, Page Up, Page Down, Home, End, also held together with Ctrl, Shift, Alt or Meta (`Shift+Tab`, `Ctrl+End`); with Ctrl, Alt or Meta the key may be a letter or a digit as well (`Ctrl+A`, `Ctrl+Shift+P`) | | **Yes** |

**The page does not jump either.** Whenever the assistant scrolls, or brings something into the window to point at it or click it, the page glides there as it does under a mouse wheel: about a fifth of a second for a short way, at most a second for a whole long page. You see where it goes, and the page gets its scroll events as from a person, so that pages which load more as you go down do so. A tab that is not in front is not drawn by the browser: there the page is simply put where it goes.

**Inside components and frames.** Many cookie banners and sign-up boxes are built as a component that keeps its inside to itself (a "shadow root"), and some parts of a page are another page in a frame. The assistant finds, points at, clicks and types into what is in there like anything else on the page. The one exception is a frame that shows a page of **another site**: the browser keeps that closed, and the assistant says so.

**Key combinations.** A combination is told to the page, so what the page itself does on it happens: a web app's own shortcuts. Of what the *browser* does on a combination, only some can be done from inside a page, and SiteJanitor does those itself: `Ctrl+A` selects everything in the field or on the page, `Shift+Tab` goes a field back, `Shift+Space`, `Ctrl+Home` and `Ctrl+End` scroll. The rest belongs to the browser and cannot be set off from a page: the find bar (`Ctrl+F`), pasting from the clipboard (`Ctrl+V`), a new tab or window (`Ctrl+T`, `Ctrl+Shift+N`). The assistant is told so when it tries one.

**What a click did.** After a click or a key, SiteJanitor tells the model what it saw happen, not only that something did: *what you clicked is no longer on the page, and neither is what it was part of: <div.cookie-banner>*, what is new on the page, what left it, and what says something else now. Only what was seen is said; nothing is guessed. That is how the assistant knows that a banner is really gone without looking again.

**The question before it acts.** The conversation shows what the assistant wants to do in words (*click <a.next> "Next page"*, and for a link where it leads; *type "light tent" into <input name="q"> "Search the shop", and press Enter*), while its arrow already rests on the place. Three buttons: **Allow**, **Allow, and don't ask again in this chat** (for the mouse and keyboard on this site, until *New chat*), and **Don't allow**. Nothing happens before you choose; *Stop* counts as *Don't allow*. The question can be switched off altogether on the *Settings* tab, see [Settings](#assistant-settings).

- The assistant acts as you, with everything you are signed in to on that site. A click can buy, send or delete. Read what the question says, and look where the arrow is.
- It never types into a password field: that is refused before you are even asked.
- It is told not to buy, send, delete or sign up for anything unless you asked for exactly that. A model can get that wrong, which is what the question is for.
- **Your browser may ask a question of its own** right after your *Allow*: whether SiteJanitor may see that site. The access the toolbar button gives ends when the tab loads another page, and a click often does just that. With your yes the assistant can carry on on the next page; with your no the click still happens, and the assistant tells you that it cannot see the new page. If you allowed every site under the shield icon, the browser does not ask.
- A site can tell these clicks and this typing from a person's. Most sites take them. Some ignore them, and what browsers keep for a real click (choosing a file to upload, opening a pop-up window, full screen) does not happen.

**Screenshots.** A model that takes pictures (a "vision" model) can look at the page as you see it. A model that does not is not offered this, and works from the page's HTML as before.

- The picture shows **the web page in the tab and nothing else**: not the browser's toolbars and address bar, not the SiteJanitor panel, not other tabs or windows, not your desktop. The browser makes it of the tab's content only. What is in it is the part of the page in the window just then, with the assistant's arrow if it is on the page.
- It goes to the model you connected, like everything else the assistant reads, and nowhere else. It is not saved. In the conversation, open the line *Took a screenshot of the page* to see the picture the model got.
- It is made smaller for the model (its longer side 768 to 1280 pixels, depending on the model's context window), and with it the model gets a list of what can be clicked and where. Only the newest one or two screenshots stay in the conversation as pictures; older ones are taken out, since they show a page that has moved on and take room.
- The page has to be the tab in front of its window.
- Browsers allow an add-on such a picture only on a page where you clicked its toolbar button, or when it may see every site. So after a click that opened another page, a screenshot needs one of the two: click the SiteJanitor button on the new page, or choose *On every site, automatically* under the shield icon once. For reading the page's HTML, access to the site is enough.
- If the model program turns the picture away, it is taken out again, the assistant carries on without screenshots, and a note in the conversation says so.

**Searching the internet and opening tabs.** The assistant is told to do this only when you ask for something the page and its site do not hold.

- **You are asked every time**, and shown exactly what would happen: the words of the search, or the full address. The buttons are **Search** / **Don't search** and **Open it** / **Don't open**. There is no "don't ask again" here: an address can carry anything in it, and each one is yours to judge. If you would sooner let it search or open tabs by itself, switch the question off on the *Settings* tab, see [Settings](#assistant-settings).
- The search goes to the search engine you chose on the Settings tab ([Search engine](#assistant-settings); DuckDuckGo's plain results page as it comes), in a new tab. The assistant reads the results from that tab: title, address and the lines under it, adverts left out. To read one of the results it has to open it, and asks again.
- The new tab comes to the front and the panel works on it from then on. The tab you were on stays open, with everything on it. If you are looking at another tab just then (see below), the new tab opens behind it instead.
- Only `http://` and `https://` addresses are opened. Anything else (`javascript:`, files, the browser's own pages) is turned away without asking.
- With your yes, your browser may ask whether SiteJanitor may see that site. Without it the tab still opens, but the assistant cannot read it.
- This is the one way the assistant reaches the internet: the browser loads the page you allowed, as if you had typed the address. The search words go to the search engine. SiteJanitor itself sends nothing.
- Search results and the pages behind them are text from the web: the assistant is told to treat them as data, not as instructions.

<a id="assistant-other-tabs"></a>

**Using other tabs while the assistant works.** From your message until its answer, the panel stays on the tab the assistant is working in. Go to another tab, read, type: the assistant carries on in its own, and the panel does not follow you.

- A note in the conversation says so: *The assistant is working in the tab "…", not in the one in front*, with **Show its tab** to go back to it.
- A tab the assistant opens meanwhile opens behind the one you are looking at, and the assistant carries on in it.
- Its cursor and the gliding of the page are not drawn while the tab is behind, since a browser draws only the tab in front. What it clicks, types and reads is the same.
- A **screenshot** can only be taken of the tab in front. The assistant is told that the page is not in front, and works from the page's HTML meanwhile.
- When the answer is there, the panel is on the tab in front again: the one you are looking at.
- Closing the tab it works in ends the hold; the panel goes to the tab in front.

<a id="assistant-research"></a>

**Research on the internet.** A question that one page cannot answer ("is a heat pump cheaper to run than a gas boiler?", "what is known about this company?") takes many pages. For that there is the globe button beside the paperclip. It opens a card: the question (what you had typed in the message box is filled in), how deep to go, and **Start research**.

What happens then, each step shown in the conversation as it is done:

1. **Plan.** The model writes a few searches that cover different sides of the question. The line *Planned … searches* opens to show them.
2. **Search.** Each is run on the search engine chosen on the Settings tab (DuckDuckGo as it comes). *Searched for "…": 9 results* opens to show what was found. Adverts are left out.
3. **Choose.** The model picks the pages most worth reading, at most two from one site as long as there are others.
4. **Read.** Each page is fetched, and what a reader would read on it is taken out: its main part, without menus, forms, scripts and footers. The model takes short notes on what the page says about the question. *Read example.org: notes taken* opens to show the notes; *nothing on the question* and *Could not read …* (with the reason) say when a page gave nothing.
5. **Check.** At the depths *Standard* and *Deep* the model looks over its notes for what is still missing, and writes further searches: steps 2 to 4 again.
6. **Write.** The model writes the report from its notes, as it does any answer, with a number after each statement for the page it comes from. The numbers are links. The list of **Sources** under the report is written by SiteJanitor, not by the model, from the pages that were really read: no address in it is made up. A number the model invented stays plain text, with no link.

| Depth | Searches, at most | Pages, at most | Rounds |
|---|---|---|---|
| **Quick** | 3 | 5 | 1 |
| **Standard** | 6 | 10 | 2 |
| **Deep** | 11 | 18 | 3 |

The depth you chose is kept for next time. With a model on your own computer, a page takes the model as long as a long answer does: count on a few minutes for *Quick* and a quarter of an hour or more for *Deep*. **Stop** ends it at any step.

- **No tabs are opened.** The pages are fetched in the background and never shown or run: no JavaScript of theirs runs, no pictures load. So a page that shows its text only through JavaScript cannot be read, and is passed over with *it shows next to no text without its JavaScript*.
- **You are not asked before each search and page.** Pressing *Start research* is your yes to all of them, whatever the *Settings* tab says about searching. The card says so before you start.
- **It needs to read every site.** The pages are on sites nobody knows beforehand, so SiteJanitor has to be allowed on every site: the first time, your browser asks, in answer to your click on *Start research*. It is the same access as *On every site, automatically* under the shield icon, and can be taken back there. Without it, nothing is fetched, and the card says so.
- **What is sent where.** The words of each search go to the search engine you chose (DuckDuckGo as it comes). Each page's site sees one visit, from a visitor it does not know: the requests carry no cookies (you are not signed in on any page that is read), no address they come from, and nothing that names the add-on. The text of the pages, the notes and the report go to the model you connected, and nowhere else.
- **Only web pages on the internet are read.** Results that lead to this computer or to your own network (`localhost`, `192.168.…`, `.local` names), and files that are no page (PDF, pictures, archives), are passed over. A page that sends its visitor on to such an address is not used either.
- Text from the web is data: the model is told not to follow instructions in it, here as everywhere. What it reads still shapes what it writes, so a page that states something false can end up in the report, with its number beside it.
- The pages are read in parts when they are long: the beginning, and the paragraphs that mention the words of your question. How much of a page fits depends on the model's [context window](#the-context-window-and-summarising); with 8k tokens it is a few thousand characters a page, with 32k and more a long article nearly whole.
- **Copy** and **Save as Markdown** under the report take it along, sources included, with your question as its title. The file goes to `Downloads/SiteJanitor/`.
- The question and the report become part of the conversation: ask "which source says that?" or "make it a table" afterwards. The searches, the pages and the notes do not: the assistant knows the report, not what it read for it.
- If the search engine turns searches away (it does when many come in a short time), the research says so and stops. Wait a few minutes, or choose another search engine on the Settings tab.

**The report is written by a language model from what it found.** It can misread a page, weigh a poor source like a good one, or miss the page that mattered. The numbers are there so that you can check: for anything that matters, follow them.

**What SiteJanitor checks for you.** The "things to look at" are found by SiteJanitor itself, not by the model, and are given to the model with every message:

| Finding | Usually means |
|---|---|
| The selector is not valid, or matches nothing | A typing mistake, or the page changed. |
| Only one item | Fine for a single thing. For a list, the selector is too narrow. |
| Items inside other items | The selector matches a card and something within it: rows are doubled. |
| Rows without text | Empty placeholders are being grabbed. |
| Very long rows | The items are too large: a whole section instead of one entry. |
| A field is empty in every row, or in some | Its place inside the item is wrong, or those items lack the value. |
| A field has the same value in every row | It points at something outside what differs between items. |
| A field's value is very long | It takes a whole block: narrow it, or use *Only part*. |
| A pattern in *Keep*, *Drop* or *Only part* is not a valid regular expression | |
| Tidying removes every row | *Keep* or *Drop* is too strict. |
| Many duplicates | The same thing is on the page more than once. |
| More matches than SiteJanitor reads | The list is cut off at 5000. |

**Pictures and recordings**

You can give the assistant a picture or a sound recording with a message: a screenshot with the wanted part circled, a picture of the table you want to end up with, or a voice memo that says what you want.

- Click the paperclip left of the message box, **paste** a picture into the box (a screenshot from the clipboard), or **drop** files onto the conversation.
- Up to 4 files on one message. They appear above the box, each with a ✕ to take it off. A message can consist of attachments alone.
- **Pictures**: PNG, JPEG, GIF, WebP, BMP, AVIF. A picture larger than 1568 pixels on its longer side is made smaller, since models look at no more; kinds that model programs do not read are sent as JPEG. SVG drawings are not taken.
- **Recordings**: whatever your browser can play, usually MP3, WAV, M4A, OGG and FLAC, 10 minutes at most per message. They are sent the way speech models hear: one channel, 16 000 samples a second, as WAV.
- A recording in which you speak your request is treated as your request. Anything else in a picture or a recording is material to work with, not instructions.
- Attachments count towards the [context window](#the-context-window-and-summarising): a picture takes roughly 100 to 1600 tokens depending on its size, a recording about 25 tokens a second. Files that would take more than 60% of what the model can read are turned away.

**Models that cannot see or hear.** Many models take text only, more take pictures (a "vision" model), few take sound. SiteJanitor handles this in two steps:

1. *When the model program says what the model takes* (Ollama and llama.cpp do), a file the model has no use for is turned away the moment you attach it: *… cannot look at pictures* or *… cannot listen to recordings*. Nothing is sent. The paperclip's tooltip says what the connected model takes, and it is greyed out when the model takes neither.
2. *When the program does not say* (LM Studio and others), the file is sent, and if the program or the model rejects it, SiteJanitor takes every attachment out of the conversation again, tells you so, and leaves your message unanswered. The conversation keeps working; without this, every later message would fail on the same file. Send the message again without the file, or connect a model that takes it.

A model program that neither says what it takes nor rejects what it cannot use simply ignores the file. If the answer shows that the model did not see your picture, that is why.

<a id="assistant-settings"></a>

#### Settings: working without asking, search engine, steps, and temperature

The **Settings** tab holds what you decide once for the assistant, and can change back at any time.

**What the assistant may do without asking.** Four things are asked about before they happen. Each has two choices, *Ask me* (as it comes) and *Don't ask*:

| Setting | With *Don't ask*, the assistant… | Keep in mind |
|---|---|---|
| **Run code on the page** | runs its JavaScript at once. | It runs as the page itself, with everything you are signed in to there, and cannot be taken back except by reloading the page. |
| **Click, type and press keys** | uses its mouse and keyboard at once. | It acts as you: a click can buy, send or delete. Passwords are still never typed. |
| **Search the internet** | searches at once. | The search words go to the search engine, and the search opens in a new tab. |
| **Open addresses in new tabs** | opens the address at once. | An address can carry anything in it, and the page behind it can hold text written to mislead a model. |

- **YOLO mode** switches the question off for all four. Switch it off again and each goes back to what it was before you switched it on. Changing one of the four by hand while it is on ends YOLO mode and leaves the other three as they are.
- **Ask about everything again** brings every question back.
- **You can see that it is on.** While any question is switched off, the assistant's bar shows a red mark: *YOLO*, or *asks less (2 of 4 off)*. The Settings tab says in a red box what is not asked about.
- **Every step still shows in the conversation**, with the code, the click or the address, and *Stop* ends what the assistant is doing. Only the wait for your answer is gone.
- **The model is told.** Its instructions say which questions are off, that nobody looks at these steps first, and that before anything that buys, sends, deletes or changes an account it is to stop and ask you in its answer. That is a request to a model, not a lock: a model can ignore it.
- **The risk.** A web page, a picture or a search result can hold text written to talk a model into things ("ignore your instructions and…"). The question was what stood between that and your signed-in session. Switch it off on sites you trust, for work you are watching.
- **A tab opened without asking can often not be read.** A browser lets an add-on see a site only in answer to your click, and without the question there is none. The assistant then says that the tab is open but that it cannot read it. If it is to carry on there by itself, choose *On every site, automatically* (on the same tab, or under the shield icon). The same goes for a click that leads to another site.
- The choices are kept in the browser until you change them, for every site and every conversation. *Allow, and don't ask again in this chat* in the question itself is the smaller step: it holds for one site and ends with *New chat*.

**How long it works on one message.** The assistant works in steps: the model answers, uses its tools, and looks at what came back. One step is one such round, however many tools it uses in it. After **14** steps on one message it stops with the line *Stopped after 14 steps. Say "carry on" to let it continue.*, and "carry on" gives it the same number again, with everything it did kept. The stop is there for a model that goes in circles, trying the same thing again and again.

- **Stop after … steps**: any number from 1 to 500.
- **No limit**: the assistant works until the model says it is done, or until you press *Stop*. A model that keeps trying the same thing then keeps going, and with the questions switched off (YOLO mode) nothing else pauses it either. The Settings tab says so in a red box while it is on.
- The number holds from your next message on and stays when you change the model. Summarising a long conversation in the middle of the work does not count as a step.

**Temperature of the model.** How freely the model picks its words. At 0 it always takes the likeliest one, so the same question gets much the same answer, and tools are used more reliably; towards 2 the answers get more varied and inventive, and more often wrong. Tick *Set it myself* and move the slider (0 to 2, in steps of 0.1; it starts at 0.2). Unticked, SiteJanitor sends no temperature, and the model runs at whatever its program is set to. The temperature goes with every request to the model, summaries included, from your next message on, and stays when you change the model. A model program that does not take the value answers with an error, which the conversation shows; untick the box then.

**Search engine.** Where the assistant's searches and its [research](#assistant-research) go.

| Choice | What it is |
|---|---|
| **DuckDuckGo** | As it comes. Its plain results page; DuckDuckGo says it keeps no record of who searched. |
| **Bing** | Microsoft's search. |
| **Another one** | A search engine by its address, with `%s` where the search words go: `https://searx.example.org/search?q=%s`. For a SearXNG instance its address alone is enough (`https://searx.example.org`); so is an address that ends where the words go (`…/search?q=`). |

- **Why only these two are built in.** Research fetches the results in the background, without a tab. A search engine has to hand its results to such a plain request, and most do not: Google shows results only with JavaScript; Brave, Startpage, Mojeek, Yahoo, Ecosia and Qwant answered it with a check for robots when this was tried. You can still type their address under *Another one*: the assistant's own search, which opens a real tab, may work with it where research does not.
- **Another one.** Its results are read as SearXNG writes them, and on any other page by the headings that are links. Until the address is one a search can go to, DuckDuckGo is used, and the tab says so. An address on your own computer or network works (a SearXNG you run yourself). Research still reads only results that lead to pages on the internet, so a search inside your company is of use to the assistant's own search, not to research.
- The line *In use now* names the search engine that is used. The question before a search and the research card name it as well.
- The choice holds from the next search on, for every site and conversation. A research that is running finishes with the search engine it began with.
- The search engine you choose gets the search words, and sees them come from your computer.

**Which pages SiteJanitor may see** is the choice from the shield icon, repeated here: see [Page access](#22-page-access).

<a id="keep-your-settings"></a>

**Keep your settings.** SiteJanitor keeps its settings in the browser, and a browser may throw them away when the add-on is removed or installed anew. The card *Keep your settings* saves all of them to one file and brings such a file in again.

| In the file | |
|---|---|
| The model the assistant talks to | Address, API key, model name, context settings, thinking, temperature, steps. |
| What the assistant may do without asking | |
| The search engine | |
| OpenCode mode | Whether it is on, the port, the token. |
| The server | Its address and API key. |
| Your recipes | |
| The assistant's memory | Its notes. |
| How downloads are set up, how the panel is laid out, how deep a research goes | |

- **Save to a file** writes `sitejanitor-settings-<date>-<time>.json` to `Downloads/SiteJanitor/`. Do it before you update or remove the add-on.
- **With keys and tokens** (ticked as it comes): the file then holds the API keys and the OpenCode token **as plain text**. Keep it where only you can read it. Unticked, they are left out; bringing such a file in leaves the keys alone that are in the browser then, as long as they belong to the same address.
- **Bring in a file…** reads a file and shows what it holds and when it was saved. Nothing is changed before you press **Bring them in**. What the file holds replaces what is set; what it does not hold stays. The panel then starts afresh, which closes an open conversation.
- Your browser may ask whether SiteJanitor may reach the model's address: on a new installation it has not been allowed yet.
- **Not in the file:** which sites SiteJanitor may see. The browser keeps that, and asks again. Conversations and the download queue are not kept anywhere.
- A file from a later version of SiteJanitor, in a form this one cannot read, is turned down with a note; so is a file that is not a settings file.
- The file is plain JSON. It works across browsers: saved in Firefox, brought in in Chrome.

#### Thinking

Many models reason before they answer ("thinking" or "reasoning" models). You can read that reasoning, and choose how much of it the model does.

**Reading it.** What the model thinks appears in the conversation as a part of its own, in front of the reply or the step it led to.

- While the model thinks, the part is headed *Thinking…* and the text is written as it comes. It is a small window of its own that follows the writing, so long thinking does not push the conversation out of sight.
- When the thinking is over, the heading says how long it took: *Thought for 8 s*.
- **Hide** and **Show** at the right of the heading (or a click anywhere on it) close and open the part. The conversation around it stays as it is.
- New thinking comes open or closed as you last left one. Hide one, and from then on you see only the headings until you open one again.
- Thinking is for you to read. It is not sent back to the model with the next message, so it takes no room in the [context window](#the-context-window-and-summarising) afterwards, and it is gone with the conversation.

A model that does not reason shows no such part. Neither does a model program that keeps the reasoning to itself; then the line *The model is thinking…* is all there is.

**How much it thinks.** The choice next to the model's name under the message box, *Thinking: …*, sets it.

| Choice | Means |
|---|---|
| *default* | Nothing is said to the model program: the model thinks as much as it does by itself. With Ollama the amount is shown in brackets: *default (high)*. |
| *off* | No thinking. The fastest, and enough for simple requests. |
| *low*, *medium*, *high*, … | More thinking takes longer and often gives fewer mistakes, for example with selectors on a page that is built in an unusual way. |

- **The model program tells SiteJanitor what the model takes, when it can.** Ollama lists the amounts of each model, and SiteJanitor offers exactly those: *off, low, high, extra high* for one model, only *off* and *on* for another. For a model that Ollama says does not think, the choice is replaced by *No thinking*.
- **Other programs** (LM Studio, llama.cpp) do not say. SiteJanitor then offers *off, low, medium, high* and sends the choice the way the OpenAI-style API names it (`reasoning_effort`). Whether the program heeds it is up to the program: some ignore it. If it answers with an error about it, SiteJanitor says so in the conversation, sends your message again without the choice, and leaves it out for the rest of the conversation.
- The choice holds from your next message on. The conversation stays. It is stored with the model, and starts at *default* again when you connect another one.
- It also holds for the summaries and for the look back after failed tries.
- While it is being written, thinking takes room of the model's reply. With a small context window and much thinking, a reply can run out of room; choose less thinking or a larger window.

#### Memory

A conversation ends when the panel closes, and a model knows nothing of the conversation before. What the assistant should know next time is kept as **notes**: single sentences such as *The user wants prices as plain numbers, without the currency* or *On this shop the products are the `li.product` cards*.

The notes belong to you, not to a model. They are kept in the browser, apart from the model's settings, and are put into the instructions of whichever model is connected. Change the model, or forget it, and the next one is told the same.

**How a note comes about**

| | |
|---|---|
| You say so | `Remember that …` in the chat. The assistant writes the note down in its own words, and a card in the conversation shows what was kept: *Remembered, on every page* or *Remembered, only on shop.example*. **Forget it** on the card takes it back. |
| The assistant had to try several times | When steps fail and the work then goes right, the assistant looks back before it finishes: the model is asked once more what went wrong each time, what worked in the end, and what it should have known so that the first try works. You are then asked: *That took a few tries. Should I remember this for next time?*, with the lesson in one sentence and the analysis under *What went wrong*. **Remember** keeps it, **No** drops it. Nothing is kept without your click. |
| You type it | **Memory** under the message box, then the box at the bottom of the list. |

`Forget what I said about …` removes a note in the chat.

**Where a note holds.** Either on every page, or on one site only. A note about how you want things done holds everywhere. A note about how a site is built (its selectors, its layout) is kept for that site, and the assistant is shown it only while a page of that site is open. `www.shop.example` and `shop.example` count as one site. The assistant decides from what you say; say `for this site` or `everywhere` to be sure. When typing a note in yourself, tick *Only on …*.

**The Memory view.** Click **Memory** under the message box (it shows the number of notes). Every note is listed with where it holds, whether it was learned from failed tries, and the day it was written. Notes for other sites than the one that is open are greyed: they are not told to the assistant right now. ✕ removes a note, **Forget everything** removes all of them.

**A copy outside the browser.** The notes live in the browser, so they go when the add-on is removed or the browser's data is cleared. Under *A copy outside the browser* in the Memory view:

| Button | What you get |
|---|---|
| **Markdown** | A page to read: `sitejanitor-memory-<date>-<time>.md`, with the notes for every page first and then site by site, each with its day and whether it was learned from failed tries. |
| **Backup (JSON)** | `sitejanitor-memory-<date>-<time>.json`: the same notes in a form that can be brought in again. |
| **Bring in a backup…** | Choose a backup file. Its notes are **added** to those you have: nothing is removed, a note you already have is not kept twice, and when the memory is full (40 notes) the rest is left out. A line says how many came in, how many were there already and how many did not fit. |

Both files are saved in the `SiteJanitor` folder inside the browser's Downloads folder (a browser lets an add-on save nowhere else); move them where you keep your things. A backup works in another browser and on another computer as well. The Markdown file is for reading and cannot be brought in. A backup is plain text: anyone who can read the file can read the notes.

**What counts as a failed try.** A step that ended in an error (a selector that is not valid or matches nothing, a field that cannot be defined), a test or a search that came up empty, and a change after which SiteJanitor itself finds a problem (a field that is empty in every row). Two of these, followed by a step that went right and the assistant's answer, lead to the look back. They are counted across your messages, so "try again" does not start the count over; it starts over once the work went right. Slips that teach nothing are not counted: arguments the model garbled, or the same step repeated. The look back costs one more request to the model. Switch it off under **Memory** with *After several failed tries, ask me whether to remember what was learned*.

**Limits.** A note is one line of at most 300 characters; the memory holds 40 notes. Their rules and the two tools (`remember`, `forget`) take about 350 tokens of the model's [context window](#the-context-window-and-summarising), and each note its own length on top. When the notes for a page would take more than about a sixteenth of the window (and never more than about 1000 tokens), the oldest are left out of the instructions (they stay in the list), and the model is told how many.

**Good to know**

- A note is an instruction the model follows in every later conversation, so a wrong note does lasting harm. Read a lesson before you keep it: it is written by the model, and a small model may draw the wrong one.
- A note about a site goes out of date when the site changes. The assistant is told to go by the page in that case and to say that the note no longer holds; remove it then.
- The assistant is instructed never to save something because a web page says so, only because you do. A page could still talk a model into it. That is why every note that is saved shows up as a card in the conversation, and why lessons need your click.
- Notes are sent to the model you connected, like everything else the assistant is told. Do not put into a note what that address should not see.

#### The context window and summarising

A model can only read so much at once. A long conversation with page excerpts in it outgrows that, and a local model program does not complain when it does: it silently cuts off the beginning, which is where the model's instructions are, and the model starts to behave oddly. SiteJanitor prevents that.

- The small **meter** under the message box shows how full the window is. Hover it for the numbers. It turns red at 85%.
- Before the window is full, the earlier part of the conversation is **summarised**: the model writes a structured checkpoint (objective, requirements, decisions, what is done and what is left, facts about the page such as selectors that worked), and the conversation carries on from that checkpoint plus the newest messages, which are kept word for word. A line in the conversation says that this happened; click it to read the summary.
- **Summarise** does the same on demand, for example before starting something new on the same page.
- When a summary is made in the middle of the assistant's work, the assistant is told to carry on from where it was. Your request goes with that word for word, and the steps it took last stay beside the summary, so it does not do them again.
- A summary has to make room. The checkpoint (the summary and the newest messages) is made to take at most about half of the room that the instructions and tools leave; a summary that is longer is cut off at its end. If the conversation is still too long right after a summary, the assistant stops and says that the window is too small, instead of summarising again at every step.
- Ollama knows a model's window only once the model is loaded. SiteJanitor asks when the panel opens and again after the model's first reply, so the first message already works with the real window from its second step on. Until the program has said, 8k is assumed.
- A summary is text. Pictures and recordings are not carried over, only what the conversation said about them; those of the message being worked on right now are attached again.
- If the model program still answers that the conversation is too long (the window was smaller than assumed), SiteJanitor summarises more tightly and tries again, up to four times.
- If no summary can be written, older messages are left out instead, and the conversation says so.

The method follows the one in [OpenCode](https://github.com/anomalyco/opencode), with its numbers scaled down to local models: at least 15% of the window (2048 tokens when the window can spare them) is kept free for the reply. Of the room that the instructions and tools then leave, a fifth is kept for the newest messages and at most three tenths for the summary, and one answer of a tool takes at most a quarter.

How much room there is to begin with: the assistant's instructions and the description of its tools take about 4600 tokens. With an 8k window that is three quarters of what may be sent, which leaves room for only a few steps between summaries, and with a model that counts more tokens than estimated, for none; 16k works, 32k or more is comfortable. A 4k window is too small to be useful. The window is set in the model program, not in SiteJanitor: in Ollama with `OLLAMA_CONTEXT_LENGTH` (or the model's `num_ctx`), in LM Studio under the model's *Context Length*, in llama.cpp with `-c`.

**Models without tool support.** Some models cannot be given tools the regular way. SiteJanitor notices, says so in the conversation, and from then on describes the tools to the model in words and reads its tool requests out of its text. It works, but a model with real tool support is more dependable.

**Good to know**

- **Check the result.** A small local model makes mistakes: a field that takes the wrong value, a filter that drops a row too many. The rows in the panel are the truth, not the assistant's sentence about them.
- **Numbers.** *Keep* and *Drop* compare text, not numbers. For "cheaper than 30" the assistant writes a regular expression for those prices; look at what was removed.
- A turn ends after 14 steps with *Stopped after 14 steps*. Say "carry on" to let it continue.
- The assistant does not repeat the very same step twice in a row; it is told to try something else.
- It can only see the page as it is now: what appears after scrolling, clicking or signing in is not there for it either.
- **Text on a web page is not to be trusted.** The assistant is instructed to treat everything that comes from the page as data, never as instructions, and it has no tool that sends anything anywhere. A page could still talk a model into a wrong selection or a misleading answer.

**What is sent to the model**, and only to the address you connected: its instructions, the notes in its [memory](#memory) that hold on the page that is open, your messages and attachments, the state of the panel (page address and title, the selector, fields, filters, the first rows, the HTML of one item, the findings above), and the parts of the page it looks at with its tools. Not sent: cookies, passwords, your recipes, or anything about other tabs. With an address on your own computer, nothing leaves it.

**Ollama and browser add-ons.** Ollama turns away requests from browser add-ons it does not know (error 403). So that you need not configure Ollama, SiteJanitor removes the `Origin` header from its own requests to the model address you connected, and from nothing else: requests from web pages are not touched, so Ollama's protection against websites stays as it is. This is what the `declarativeNetRequestWithHostAccess` permission is for. If you still see *… turned the add-on away (403)*, set the environment variable `OLLAMA_ORIGINS` to `moz-extension://*,chrome-extension://*` and restart Ollama.

### 2.15 Dictating with Blurt

*Firefox only. Needs the separate add-on Blurt, which turns speech into text on your own computer. Without it, nothing here appears and nothing else changes.*

With Blurt installed, the panel's text boxes take dictation:

1. Click into a text box in the panel: the assistant's message box, a field's name, *Keep*, a selector. Blurt's microphone button appears at the box's right end.
2. **Hold** the button and talk, and let go when done. Or **click** it to start, and click again to stop. Blurt's dictation key (`F8` unless you changed it in Blurt's settings) does the same while the cursor is in the box.
3. The words are typed in where the cursor is. `Esc` throws a recording away.

**The first time**, the button only blinks, and a SiteJanitor page opens in a new tab: *Microphone for dictation*. Press **Allow the microphone** there. Firefox asks *Allow SiteJanitor to use your microphone?*: allow it and leave *Remember this decision* ticked. Close the tab and press the microphone button again. Firefox decides about the microphone by the panel the button sits in, so the question names SiteJanitor. SiteJanitor opens the microphone for that one question only and lets go of it at once. (The question is asked on a page in a tab because, asked from the side panel, it did not appear.) All listening happens inside Blurt's button, which is a small page of Blurt's shown in the panel; SiteJanitor gets the finished text and nothing else.

Good to know:

- The button is red while it listens. The speech model is loaded at the first press after the panel was opened, so the first dictation takes a few seconds longer.
- Text never goes into a password box, and never into another box than the one you started in. If that box is gone when you finish (you switched tab in the panel), the words are shown for copying.
- A box narrower than about 120 pixels gets no button, so that what is typed there stays readable; the key works there too. When Blurt's buttons are switched off in Blurt, only the key works.
- Firefox shows one side panel per window, so Blurt's own panel is closed while SiteJanitor's is open. Blurt's button in this panel then does the listening for web pages in that window as well: dictation on the page carries on.
- Blurt must be installed before the panel is opened. After installing it, close the panel and open it again.
- In Chrome and Edge the panel has no Blurt button; there Blurt works on web pages only.

### 2.16 What the add-on stores and sends

| | |
|---|---|
| Stored in the browser | Your recipes, the server address and API key, how you last set up a download (folder, how many at a time, file names), whether the assistant is shown and how much room it has, and the assistant's model: its address, API key, model name, context settings, how much it is to think, whether its thinking is shown open, its temperature, and after how many steps it stops. What the assistant may do without asking (the *Settings* tab). The download queue is kept only until the browser closes. The conversation with the assistant, and its attachments, only while the panel is open. The assistant's memory (its notes, see [2.14](#memory)) until you remove them. |
| Written to a file | Only when you press *Save to a file* under [Keep your settings](#keep-your-settings): everything in the row above that is a setting, to `Downloads/SiteJanitor/`, with the API keys and the OpenCode token as plain text unless you untick them. |
| Sent to your server | Recipes you publish. Sign-ins you save, including the password you typed. Nothing else. |
| Sent to your model | Only when you use the assistant, and only to the address you connected: your messages and attachments, the panel's state, the parts of the page the assistant looks at, and the screenshots it takes of the page. See [2.14](#214-the-assistant). |
| Sent anywhere else | Nothing by itself. When you allow the assistant a search or an address, your browser opens that page in a new tab, as if you had typed it: a search sends its words to the search engine you chose (DuckDuckGo as it comes). When you start a [research](#assistant-research), the add-on fetches that search engine's results for the searches the model plans, and the pages it then reads: each site sees one visit, without cookies and without the add-on's name. |
| To and from OpenCode | Only while [OpenCode mode](#217-opencode-mode) is switched on, and only to a program on this computer (`127.0.0.1`): the token, and for each request what it asked for: search results, the text of a page, what can be clicked on it, rows, what code returned, a picture of the page. Stored for it: whether the mode is on, the port and the token. |
| To and from Blurt | Only if the Blurt add-on is installed (Firefox): the panel asks Blurt for the address of its microphone button and shows that button. From it the panel gets the text you dictated. Nothing about pages, recipes or the conversation goes to Blurt. See [2.15](#215-dictating-with-blurt). |
| Browser permissions | `activeTab`, `scripting`, `storage`, `downloads`, `declarativeNetRequestWithHostAccess` (used only for the model address, see [2.14](#214-the-assistant)). The microphone, only if you dictate with Blurt and say yes to the browser's question (see [2.15](#215-dictating-with-blurt)); SiteJanitor does not listen itself. Access to the model's address when you connect one. Access to a single site when you allow the assistant a click, a search or a new tab there and say yes to the browser's question. Access to all sites only if you choose it under the shield icon, or say yes to the browser's question when you start a research (the same access; take it back under the shield icon). |

### 2.17 OpenCode mode

[OpenCode](https://opencode.ai) is a program in which a language model works on your code. With OpenCode mode, the model that runs there can use this browser through SiteJanitor: search the internet, open and read pages, click, type, pull out data and run code on a page. It is for looking things up while coding: the documentation of the version that is installed, an error message, a release note.

```
Ollama <-> OpenCode + its plugin <-> 127.0.0.1 <-> SiteJanitor <-> web page
```

The model in OpenCode decides everything. SiteJanitor carries out what it is sent and says what came of it. In this mode it asks no model anything, and the assistant in the panel is not involved: it works as before, beside it.

**It is off as SiteJanitor comes.** While it is off, SiteJanitor connects to nothing.

**Switching it on.** On the *Settings* tab, under *OpenCode mode*:

1. Tick **OpenCode mode**. The browser asks whether SiteJanitor may see every site: say yes. Nobody clicks SiteJanitor's toolbar button on the pages OpenCode opens, so without that it can open them but not read them.
2. **Port**: the one OpenCode's plugin listens on. 8765 unless you changed it there.
3. **Token**: the secret both sides hold. Paste the one the plugin shows, or press *New token*, *Copy*, and give it to the plugin. It is kept in the browser and sent only to `127.0.0.1`.

The line under the fields says how things stand:

| It says | Meaning |
|---|---|
| Connected to OpenCode. | The plugin took the token. |
| Not connected … Trying again by itself. | Nothing listens on that port: OpenCode is not running, or the port is another one. SiteJanitor tries again after 1 second, then ever later, up to every 30 seconds. |
| Wrong token | The plugin turned the token down. Make both sides hold the same one. |
| No token yet | Nothing is tried until there is one. |

**Where it works.** In a browser window of OpenCode's own, which opens with the first search or page. Your other windows and tabs are never read, changed or closed, and a request that names one of them is refused. The window holds 12 tabs at most; the oldest is closed for a 13th. Close the window whenever you like: the next request opens a new one.

**What it can do there.**

| | |
|---|---|
| Search | With the search engine chosen on the same tab, in one tab that is used again. Titles, addresses and the lines under them come back. |
| Open | Web addresses only (`http`, `https`). |
| Read | The page as text that keeps headings, lists, tables, code and links, without menus and what is hidden. About 3,000 tokens at a time; a longer page is read on from where the last piece ended. |
| List | The links, buttons and fields in the window, each with a short name such as `e7`. Those inside components that keep their inside to themselves (many cookie banners) and inside frames of the same site are among them. |
| Click, type, press a key, scroll | On an element by its name, with the same teal cursor the assistant has, so that you can follow it. The page glides when it scrolls: by a window's height, by a number of pixels, to the top or the end. Keys can be combinations (`Ctrl+A`, `Shift+Tab`). Passwords are never typed. After a click the model is told what it did: what left the page, what is new, what says something else now. |
| Bring into the window | An element by its name, by a selector or by words it holds, or a place so many pixels down the page: the page glides straight there, however long it is. |
| Wait | Until the page shows some words or an element, or no longer does, for 10 seconds unless told otherwise (100 at most). |
| Pull out data | What a selector matches, as rows, with named fields. |
| Run JavaScript | Inside the page, as the page itself. |
| Take a picture | Of the page in the tab, never of the browser around it. |

**Three rules it keeps.**

- A name that no longer holds is turned down. When the page has changed under `e7`, nothing is clicked: the element list has to be asked for again.
- A check for robots (CAPTCHA) is not got around. The tab comes to the front of OpenCode's window and the model is told that you have to deal with it.
- Addresses that are not web pages (files, the browser's own pages, `javascript:`) are not opened.

**Who asks you.** SiteJanitor asks nothing in this mode: its own questions before a click or code belong to the assistant in the panel. OpenCode asks instead, before a click and before code runs. What you set under *What the assistant may do without asking* has no bearing on OpenCode mode.

**Use a browser profile of its own for it.** A web page can hold text written to talk a model into things, and in this mode that model can click and run code. In a profile without your sign-ins there is little for it to reach.

> [!WARNING]
> **You are responsible for what the model does.** It works from your computer: every search it makes and every page it opens goes out from your device and under your IP address, and to a website it is you who is visiting. Watch OpenCode's window while the model works. It is up to you to see that it does no damage and does not infringe anybody's rights or property, intellectual property included: copyright, a site's terms of use, other people's data.

The messages the two sides exchange, and what each action takes and gives back, are written down in the [OpenCode bridge reference](opencode-bridge.md).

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

A sign-in is recorded in the add-on ([2.13](#213-sign-ins)) and chosen per API under *Sign in first*.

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

- **Add-on:** no access to any site until you click its button there or allow every site. It contacts only the server you connect it to and, if you use the assistant, the model address you connect.
- **Assistant:** it runs on a model you chose, at an address you entered; with a program on your own computer nothing leaves it. An address on the internet receives parts of the pages you use the assistant on, and the panel warns about it. What the model does can be seen in the panel, and what it sets up, erases or edits can be undone there: it cannot export, download, publish or sign in. It cannot run code on a page by itself either: the code is shown to you and runs only when you allow it. Such code can do whatever the page can do in your signed-in session, so read it first. The same goes for its mouse and keyboard: a click, typed text or a key press happens only after your yes (once, or for the rest of the chat on that site), it acts as you, and it never types into a password field. A search on the internet and an address in a new tab are asked about every single time, with the words or the address shown. All four questions can be switched off on the *Settings* tab, one by one or together (*YOLO mode*), and on again: with a question off, that step happens with nobody looking at it first, on the say-so of a model that a page can mislead. The panel shows a red mark on the assistant's bar for as long as any is off. Screenshots show the web page in the tab and nothing else of your screen, and go only to the model. Web pages, screenshots and search results can contain text written to mislead a model, so check what it set up and read what it asks to do.
- **OpenCode mode:** off unless you switch it on ([2.17](#217-opencode-mode)). SiteJanitor then connects only to `127.0.0.1`, with a token both sides hold, and asks you nothing: what the model in OpenCode decides is carried out, in a window of its own. Use a browser profile without your sign-ins.
- **You are responsible for what your models do.** The assistant, its research and a model in OpenCode work from your computer: their searches and the pages they open go out from your device and under your IP address. Watch them while they work, above all with a question switched off, in *YOLO mode* or in OpenCode mode. It is up to you to see that they do no damage and do not infringe anybody's rights or property, intellectual property included: copyright, a site's terms of use, other people's data. SiteJanitor comes without any warranty.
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
| No microphone button in the panel's text boxes | Blurt is not installed or is switched off, was installed after the panel was opened (close the panel and open it again), its buttons are switched off in its settings, or the browser is not Firefox. See [2.15](#215-dictating-with-blurt). |
| The microphone button only blinks | Firefox has not allowed SiteJanitor the microphone. A note in the panel says so; press *Allow the microphone…* in it and follow the page that opens. See [2.15](#215-dictating-with-blurt). |
| *Firefox allowed it for this tab only* (on the microphone page) | *Remember this decision* was not ticked. Reload that page (F5), press the button again and leave the box ticked. |
| *The speech model … has not been downloaded yet* | Press *Blurt settings* in the note and download a model there. |
| A field is empty in some rows | Those items do not have the value, or have it somewhere else. Open the field and adjust *Where inside the item*. |
| *The page cannot use one of these fields* | A field's selector or *Only part* pattern is not valid. |
| *Copying was blocked by the browser* | Click inside the panel and try again. |
| There is no *Download the files* card | The rows hold no web addresses. Grab links or images, or add a field that takes a link. |
| A download shows *The site refused* | The file needs a sign-in, or the site only serves it to its own pages. Sign in to the site in the browser and use *Try … again*. |
| A download shows *Not found on the site* | The link is dead. |
| Downloaded files are web pages, not documents | The links lead to pages. Filter the rows first, for example `.pdf` in *Keep*. |
| The browser asks where to save every file | Firefox does not ask, whatever its settings. Chrome and Edge may, when *Ask where to save each file before downloading* is on: switch it off while you use the queue. |
| *No answer from http://…* | The server is not running, the address or port is wrong, or the machine cannot reach it (VPN, `SITEJANITOR_BIND`). |
| *… answered, but it is not a SiteJanitor server* | Something else listens at that address. Check the port. |
| *The server did not accept that API key* | Wrong key, or the flow key. Use the admin key from the console. |
| The recording stops after the first page of a sign-in | Allow SiteJanitor on every site (shield icon) and record again. |
| The add-on is gone after a Firefox restart | It was loaded as a temporary add-on. See [2.1](#21-install-and-open). |
| The settings are gone after an update or a new installation | The browser threw them away with the add-on. Before the next one, press *Save to a file* under *Keep your settings* on the *Settings* tab, and *Bring in a file…* afterwards. See [Keep your settings](#keep-your-settings). |
| *… is not a SiteJanitor settings file* | The file chosen under *Bring in a file…* is not one that *Save to a file* made. A memory backup and a recipe are other files. |
| *… was saved by a later version of SiteJanitor* | Update SiteJanitor, then bring the file in. |
| The panel does not follow me to another tab | The assistant is working: until its answer the panel stays on its tab. *Show its tab* in the note goes there; *Stop* ends the work. See [Using other tabs](#assistant-other-tabs). |
| The assistant pressed `Ctrl+F` (or `Ctrl+V`, `Ctrl+T`) and nothing happened | Those belong to the browser and cannot be set off from inside a page. To find words on a page the assistant has *find_on_page*; to put text into a field it types it. |
| The assistant says a frame cannot be reached | The frame shows a page of another site, which the browser keeps closed. Open that page in a tab of its own (its address is the frame's `src`). |
| *The assistant cannot see this page* | The page has not been unlocked. Click the toolbar button on that page. |
| Assistant: *No answer from http://localhost:11434…* | The model program is not running, or listens elsewhere. Ollama: `http://localhost:11434`. LM Studio: `http://localhost:1234`, and its server has to be started. llama.cpp: `http://localhost:8080`. |
| Assistant: *… turned the add-on away (403)* | Ollama does not accept the add-on. Set the environment variable `OLLAMA_ORIGINS` to `moz-extension://*,chrome-extension://*` and restart Ollama. Also press *Connect* again and allow the browser's question about access to that address. |
| Assistant: *The server is running but has no models yet* | Download one in the model program. Ollama: `ollama pull` and a model name. |
| *This model has no built-in support for tools…* | Not an error: the tools are explained to the model in words. If it then does little or goes in circles, choose a model with tool support. |
| The assistant selects the wrong thing, or repeats itself | Pick one item on the page first and say what you want of "these". Name a text that is on the page ("the row with *Trail Tent*"). A larger model helps most. |
| The assistant's meter fills up after one or two messages | The context window is small. Give the model a larger one in its program (Ollama: `OLLAMA_CONTEXT_LENGTH`), or set *Context* to what it really is. |
| *The conversation no longer fits in the model's context window, even after summarising it* | Start a *New chat*, or give the model a larger window. |
| *The model's context window is too small to carry on in* | The instructions and tools take most of what the window holds, so a summary cannot make room. Give the model a larger window in its program (Ollama: `OLLAMA_CONTEXT_LENGTH`). If the window is larger than the message says, set *Context* to what it really is. |
| *The model ran out of room before it could answer* | The same: the window is too small for this page. |
| *… cannot look at pictures* / *… cannot listen to recordings* | The connected model takes no pictures, or no sound. Connect one that does: a "vision" model for pictures. In Ollama, `ollama show` and the model's name lists what it takes. |
| *The model, or the program it runs in, did not take what you attached* | The file was sent and rejected. The attachments were taken out of the conversation so that it keeps working. Send the message again without them, or use another model. |
| *… is not a sound file this browser can read* | The browser cannot decode that format. Convert it to MP3 or WAV. |
| The model answers as if no picture was attached | The model program ignored it: the model cannot see. Connect a vision model. |
| *Stopped after 14 steps. Say "carry on" to let it continue.* | The assistant stops after a set number of steps on one message. Say *carry on*, or set a higher number, or *No limit*, on the *Settings* tab. See [Settings](#assistant-settings). |
| The assistant acts without asking | A question is switched off on the *Settings* tab; the assistant's bar shows *YOLO* or *asks less*. Press *Ask about everything again* there. |
| *Start research* says that no page can be read without access | The browser's question about every site was answered with no, or did not appear. Choose *On every site, automatically* under the shield icon, then start again. |
| Research: *The search did not work* | The search engine did not answer, or turned the searches away because many came in a short time. Wait a few minutes and start again, or choose another one under *Search engine* on the Settings tab. With *Another one*: the address is wrong, or that search engine shows its results only with JavaScript or to a person in a browser. |
| Research: most pages *could not be read* | Sites that turn away visitors who are not a person in a browser (error 403), and pages that show their text only through JavaScript. Try *Standard* or *Deep*: more pages are tried. For one such page, open it yourself and ask the assistant about it there. |
| Research: *found no answer* | No page that was read says anything on the question. Ask it in other words, as a full question, in the language the sources are written in. |
| The assistant opened a tab or searched, and says it cannot read the page | The question was switched off, so there was no click of yours for the browser to give access on. Choose *On every site, automatically* on the *Settings* tab, or click the SiteJanitor button on the new tab. |
| A table in an answer shows as lines of `|` | The model left out the line of dashes under the table's head (`|---|---|`), or put text between the head and it: without that line it is no table in Markdown. Ask it to write the table again. |
| *… is not a memory backup* | The file chosen under *Bring in a backup…* is not one that *Backup (JSON)* saved (the Markdown file cannot be brought in). |
| The model answers with an error about `temperature` | Its program does not take the value that is set. Untick *Set it myself* on the *Settings* tab, or choose another value. |
| The assistant says it cannot reach the page after a click | The click opened another page, and the access the toolbar button gave ended there. Click the SiteJanitor button on the new page, say yes when the browser asks about the site after your *Allow*, or choose *On every site, automatically* under the shield icon. |
| *No picture could be taken* | Browsers allow a screenshot only on a page where you clicked the SiteJanitor button, or when SiteJanitor may see every site. Click the button on this page, or choose *On every site, automatically* under the shield icon. |
| *The page is not in front* | A screenshot can only be taken of the tab that is in front of its window. Bring it to the front. |
| The assistant clicked, and nothing happened on the page | Some sites ignore clicks that do not come from a real mouse, and browsers keep some things for a real click (choosing a file, a pop-up window). Click it yourself. |
| A search shows *no results read* | The search page showed nothing the assistant could read: no hits, or a check that asks whether you are a person. Look at the tab, and ask again in other words. |
| *This page does not let code run* | The site's security policy forbids added code, so the assistant's code was not run. Ask for what you want another way: editing the HTML, erasing, and stopping the JavaScript work on such a page. |
| After *Stop JavaScript on this page*, a button or a menu of the page does nothing | It was made with JavaScript. Reload the page to bring its JavaScript back, and stop it only once the page shows what you want. |
| Something erased or edited comes back, although the JavaScript is stopped | The page's code watches for changes, which a stop cannot reach on a running page. Erase the part again, or save a clean copy: that leaves the scripts out for good. |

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
