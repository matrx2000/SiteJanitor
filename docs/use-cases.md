# SiteJanitor use cases

Worked examples, from a one-off export to a set of APIs that keep themselves fresh. Each one names the exact buttons and settings. The [manual](manual.md) explains every control in full.

The examples use made-up sites (`shop.example`, `council.example`) and a server at `http://127.0.0.1:8787`. Replace them with your own.

**With the add-on alone**

1. [A list of every PDF on a page](#1-a-list-of-every-pdf-on-a-page)
2. [A product listing as a spreadsheet](#2-a-product-listing-as-a-spreadsheet)
3. [A web table as CSV with real columns](#3-a-web-table-as-csv-with-real-columns)
4. [All image addresses of a gallery](#4-all-image-addresses-of-a-gallery)
5. [A clean copy of an article](#5-a-clean-copy-of-an-article)
6. [The same grab on many pages](#6-the-same-grab-on-many-pages)
7. [A tested selector for your own code](#7-a-tested-selector-for-your-own-code)

**With the server**

8. [A page without a feed, in your feed reader](#8-a-page-without-a-feed-in-your-feed-reader)
9. [Price watch](#9-price-watch)
10. [A whole catalogue across many pages](#10-a-whole-catalogue-across-many-pages)
11. [A page that loads more as you scroll](#11-a-page-that-loads-more-as-you-scroll)
12. [A site's search as your own search API](#12-a-sites-search-as-your-own-search-api)
13. [Data behind a sign-in](#13-data-behind-a-sign-in)
14. [An archive of every new document](#14-an-archive-of-every-new-document)
15. [Crawl the moment something is posted](#15-crawl-the-moment-something-is-posted)
16. [A page that rarely changes, read politely](#16-a-page-that-rarely-changes-read-politely)
17. [Fresh data only when someone looks](#17-fresh-data-only-when-someone-looks)
18. [Live data in Excel](#18-live-data-in-excel)

**With flows and scripts**

19. [Tell me when something new appears](#19-tell-me-when-something-new-appears)
20. [One dataset from two sites](#20-one-dataset-from-two-sites)
21. [Know when a crawl breaks](#21-know-when-a-crawl-breaks)
22. [Twenty APIs from one recipe](#22-twenty-apis-from-one-recipe)
23. [One server for a team](#23-one-server-for-a-team)

**With the assistant**

24. [Say what you want instead of clicking](#24-say-what-you-want-instead-of-clicking)
25. [Find out why a grab looks wrong](#25-find-out-why-a-grab-looks-wrong)
26. [Show it a screenshot, or say it out loud](#26-show-it-a-screenshot-or-say-it-out-loud)
27. [Tell it once, and have it know next time](#27-tell-it-once-and-have-it-know-next-time)
28. [An answer that takes many pages, with its sources](#28-an-answer-that-takes-many-pages-with-its-sources)

[Which feature for which need](#which-feature-for-which-need) is a lookup table at the end.

---

## With the add-on alone

No server needed. Everything stays in your browser until you copy or save it.

### 1. A list of every PDF on a page

**Situation.** A page links to forty reports and you want all of them, without clicking forty times.

1. Open the page and click the SiteJanitor button.
2. Under *or grab all the*, click **Links**.
3. In *Keep*, type `.pdf`.
4. At the bottom choose **List**, then **Save**.

**You get** `Downloads/SiteJanitor/<site>-<date>-<time>.txt` with one full address per line. Feed it to a download tool:

```
wget -i council.example-20261226-101500.txt
```

**Or let the add-on download them.** Instead of step 4:

4. Under the rows, in **Download the files**, click **Set up**.
5. In *Save into*, type a folder, for example `Reports/Council 2026`. It is made inside your browser's Downloads folder.
6. Choose **A few at a time** (or **One by one** for big files such as videos, or **All at once** for a handful of small ones).
7. Click **Download 40 files**.

**You get** the forty files in `Downloads/Reports/Council 2026/`. The card shows each file as it arrives and names the ones that failed; **Try … again** fetches those. You can close the panel meanwhile. The limits are in the [manual](manual.md#29-download-the-files): the folder is always inside Downloads, and only plain file addresses work, not streaming video.

**Variations.** `Keep: report*2026` keeps only links whose text or address contains "report" and later "2026". Tick *Regex* and write `\.(pdf|docx?)$` for several file types. To have a server fetch new files by itself, see [use case 14](#14-an-archive-of-every-new-document).

### 2. A product listing as a spreadsheet

**Situation.** A shop category shows thirty products. You want name, price and availability in a spreadsheet.

1. Click **Pick something on the page**, then click one product card (the whole card, not its title). The label says how many it found: `30 like this · click to grab them`.
2. If the count is wrong, use **Fewer** / **More** until the outlines sit on exactly the cards.
3. Click **Add a field, like a price or a date**, then click the price inside one card.
   - *Field name:* `price`
   - *Only part:* `(\d+[.,]\d+)` so that `EUR 129,90` becomes `129,90`
   - Check the line *In the item you clicked: 129,90*, then **Add field**.
4. Add another field, click the "In stock" label, name it `stock`.
5. Choose **CSV** and **Save**.

**You get** a CSV with the columns `text`, `url`, `image`, `price`, `stock`. A card without a price gets an empty cell.

**Tip.** `text` holds everything the card says. If you want the product name on its own, add a field for it: click the title and name it `name`.

### 3. A web table as CSV with real columns

**Situation.** A page shows a table. Copy and paste mangles it.

**Quick way.** Click **Table rows**. Each row's `text` is its cells joined with ` | `. Use *Drop* to remove the header row if you do not want it. Good enough for reading, or for splitting on ` | ` later.

**With proper columns.**

1. Click **Table rows** (or pick one row of the table you want, if the page has several tables).
2. Click **Add a field**, click a cell in the first column of any row, and name it, for example `station`.
3. Repeat for each column you need: `departure`, `platform`.
4. Export as **CSV**.

Each field remembers which cell of the row it reads, so every row gets its own values.

### 4. All image addresses of a gallery

1. Click **Images**.
2. Thumbnails, icons and tracking pixels come along. Remove them with *Drop*: `icon`, `logo`, `sprite`, or with *Regex* on: `(icon|logo|pixel|\.svg$)`.
3. Hover the rows to see which image each one is. Remove stragglers with the ✕.
4. Export as **List**.

**You get** one image address per line. On pages that load images lazily, SiteJanitor takes the real address, not the placeholder.

**Tip.** If the gallery links each thumbnail to a full-size image, click **Pick something on the page** and pick one thumbnail link instead. The row's `url` is then the full-size image and `image` the thumbnail.

### 5. A clean copy of an article

**Situation.** You want to keep an article, or hand its text to another tool, without the navigation, adverts and scripts around it.

1. Open the **Clean page** tab.
2. Click **Erase by clicking**, then click the header, the sidebar, the comment section and anything else you do not want. *Undo* brings back a wrong click. Press `Esc` when done.
3. Under *Save a clean copy*, leave *Scripts*, *Comments* and *Embedded frames* ticked. Tick *Styling (CSS)* and *Images and media* as well if you only want the text and structure.
4. Keep *Turn relative links into full addresses* ticked, so links still work in the saved file.
5. **Save**.

**You get** an `.html` file, often a small fraction of the original size; the panel shows `412 KB → 38 KB · 91% smaller`. The live page is back to normal after a reload.

### 6. The same grab on many pages

**Situation.** You go through the same kind of page again and again: the result list of a job board, each day's page of a schedule.

1. Set up the grab once: pick, fields, Keep and Drop.
2. Click **Save as recipe** and give it a name, for example `jobs`.
3. On the next page of that site, the recipe appears as a chip under *or use a recipe*. One click applies everything.

While the panel stays open you do not even need the chip: go to the next page and the same grab is applied to it. Click the shield icon and choose *On every site, automatically* if you do not want to click the toolbar button on each page.

**For any site.** Tick *Offer on every site* when saving a general recipe, such as "Links, Keep `.pdf`". It is then offered everywhere.

### 7. A tested selector for your own code

**Situation.** You write your own scraper or a browser test and need a CSS selector that really matches the items, and only them.

1. Pick an item and adjust with **Fewer** / **More** until the outlines are right.
2. Open **Advanced: selectors and sample output** under the rows.
3. Copy the *Items* selector. Field selectors are listed below it.

**You get** a selector that was checked against the live page, and written to survive small changes: it uses what the element is (its tag and classes), not momentary state such as `active` or `selected`.

---

## With the server

Each of these starts in the add-on with **Publish as an API** → *Set up*. The first time, enter the server address and the admin key from the web console.

### 8. A page without a feed, in your feed reader

**Situation.** A site lists announcements but offers no RSS feed.

1. Pick one announcement so that all of them are grabbed. Make sure each row has a link.
2. *Publish as an API*:
   - *Name:* `council-news`
   - *Refresh:* `every hour`
3. **Publish**. Wait for *Live. The server found 20 rows.*
4. In your feed reader, subscribe to:

   ```
   http://127.0.0.1:8787/data/council-news.rss?key=YOUR_FLOW_KEY
   ```

**Why the flow key.** A feed reader stores the address, key included. The flow key can only read, so a leaked feed address cannot change anything. Print it with `docker compose exec app python manage.py apikey --flow`.

**Note.** The feed reader must be able to reach the server. A reader that runs as a web service on the internet cannot reach a server inside your VPN; a reader on your own machine can.

### 9. Price watch

**Situation.** You want to know when the price of any product in a category changes.

1. Grab the products and add a `price` field as in [use case 2](#2-a-product-listing-as-a-spreadsheet).
2. *Publish as an API*:
   - *Name:* `gear-prices`
   - *Refresh:* `every 2 hours`
   - *More ways to trigger a crawl* → tick **Slow down while nothing changes**
3. **Publish**.

Read it from a script:

```python
import requests

data = requests.get(
    "http://127.0.0.1:8787/data/gear-prices.json",
    headers={"X-API-Key": "YOUR_FLOW_KEY"},
    timeout=30,
).json()

if data["stale"]:
    print("Warning, the shop could not be read:", data["lastError"])
for row in data["rows"]:
    print(row["text"], row["price"], row["url"])
```

**To be told about changes** instead of comparing yourself, listen to `sitejanitor/gear-prices/new` on the MQTT broker. A row whose price changed arrives there as a new row. [Use case 19](#19-tell-me-when-something-new-appears) shows how.

**What the slow-down does.** While prices stay the same, the wait doubles: 2, 4, 8, 16 hours. The first change brings it back to every 2 hours. The shop is asked less, and you lose little.

### 10. A whole catalogue across many pages

**Situation.** The listing is spread over pages with a "Next" link at the bottom.

1. Grab the items on the first page.
2. *Publish as an API* → *More pages* → **"Next" link** → **Pick the "next" link on the page**, and click that link.
3. *Stop after* `20` *pages*.
4. *Refresh:* `every day at 06:00`.
5. **Publish**.

**You get** one API with the rows of all pages, without repeats. The JSON says how many pages were read (`"pages": 14`). The server stops early when there is no further "next" link.

**Tips.**

- Pick the "Next" link itself, not the link to page "2". The link to "2" leads to page 2 forever.
- Many pages take time. A crawl of 20 pages can run for a minute or two; a daily schedule suits that better than every few minutes.
- The first crawl shows whether it works: compare the row count in the panel with what you expect.

### 11. A page that loads more as you scroll

**Situation.** There is no "Next" link. More items appear as you scroll down.

1. Grab the items you can see.
2. *Publish as an API* → *More pages* → **Scrolling** → *Stop after* `10` *loads*.
3. **Publish**.

The server scrolls to the bottom, waits for more to load, and repeats until nothing more comes or the limit is reached. Then it reads everything at once.

**If it finds too few rows:** some pages load more only through a "Load more" button. Use **"Next" link** instead and pick that button. Keep *No duplicates* ticked, so the items already read are not repeated after each load.

### 12. A site's search as your own search API

**Situation.** A site has a search page but no API. You want to query it from a program.

1. Search for something on the site, for example "tents". The address becomes `https://shop.example/search?q=tents&sort=price`.
2. Grab the results, add the fields you need.
3. *Publish as an API*:
   - *Name:* `shop-search`
   - *Refresh:* **on demand**
   - Under *Parts of the address a caller may change*, tick `q`.
4. **Publish**.

Now any search is one call:

```python
import time
import requests

def search(words):
    while True:
        response = requests.get(
            "http://127.0.0.1:8787/data/shop-search.json",
            params={"q": words, "wait": 40},
            headers={"X-API-Key": "YOUR_FLOW_KEY"},
            timeout=60,
        )
        if response.status_code == 202:   # the server is still reading the page
            time.sleep(5)
            continue
        response.raise_for_status()
        return response.json()["rows"]

for row in search("camping stove"):
    print(row["text"], row["url"])
```

**How it behaves.** The first call for a new word makes the server read that page on the spot, which takes a few seconds. The same word is then answered from memory for an hour. Add `maxAge=300` to accept answers no older than five minutes.

**Tick more than one part** (`q` and `sort`) and callers can set both: `?q=stoves&sort=newest`.

### 13. Data behind a sign-in

**Situation.** The page you need is only visible with an account: a supplier portal, a members' area.

**Record the sign-in**

1. Sign out of the site and open its sign-in page.
2. In the add-on, open the **Sign-ins** tab and click **Start recording**.
3. Sign in as usual, then click **Stop**.
4. Remove steps that do not belong (a click on a cookie notice). Name it `supplier-portal`.
5. **Save on the server**. Wait until the list shows *Works. Last signed in …*

**Publish with it**

6. Go to the page with the data, grab what you need.
7. *Publish as an API* → *Sign in first* → `supplier-portal`.
8. **Publish**.

**You get** an API whose rows are what the signed-in account sees. The server signs in once, keeps the session and signs in again by itself when the site has signed it out.

**Advice.**

- Use an account made for this, with read-only rights if the site offers them. Its password is sent to your server and kept there encrypted.
- If the sign-in has the user name on one page and the password on the next, first choose *On every site, automatically* under the shield icon, then record.
- Sites that ask for a captcha or a code from your phone cannot be automated this way.
- One sign-in serves any number of APIs on that site.

### 14. An archive of every new document

**Situation.** An authority publishes minutes as PDF files on one page. You want every new one saved, without looking.

1. Click **Links**, type `.pdf` in *Keep*.
2. *Publish as an API*:
   - *Name:* `council-minutes`
   - *Refresh:* `every day at 07:00`
   - Tick **Also download the files these rows link to**.
3. **Publish**.

**You get** the files in `server/data/downloads/council-minutes/` on the Docker host. Each run fetches only what is new. In the API, every row carries the saved file:

```json
{ "text": "Minutes, 12 December", "url": "https://council.example/files/minutes-12-12.pdf", "file": "council-minutes/minutes-12-12.pdf" }
```

**Good to know.**

- At most 50 files are fetched per run, so a page with 300 documents is complete after six runs. Press *Run now* a few times to speed that up.
- Files over 200 MB and ordinary web pages are skipped.
- Combined with a sign-in ([use case 13](#13-data-behind-a-sign-in)) this fetches files from behind the account too, such as invoices from a customer portal.
- Deleting the API later leaves the files where they are.

### 15. Crawl the moment something is posted

**Situation.** A blog has a feed or a sitemap, but you need more than the feed gives: fields from the page itself. And you want it soon after publication, without crawling every few minutes.

1. Grab the posts on the page with their fields.
2. *Publish as an API*:
   - *Refresh:* `every day at 03:00` as a safety net, or **on demand** to rely on the feed alone
   - *More ways to trigger a crawl* → *Watch a feed:* `https://blog.example/feed.xml` (or `…/sitemap.xml`)
3. **Publish**.

The server looks at the feed every 5 minutes, which costs the site one tiny request. As soon as the feed lists something new, the page is crawled in full.

### 16. A page that rarely changes, read politely

**Situation.** A plain, static page (a price list, a timetable) changes a few times a year, but you want the change within the hour.

1. Grab what you need.
2. *Publish as an API*:
   - *Refresh:* `every hour`
   - *More ways to trigger a crawl* → tick **Ask the site first whether the page changed**
3. **Publish**.

Before each hourly crawl the server asks the site with one small request. If the page is unchanged, no browser is started. The console counts it: *23 crawls skipped because the page had not changed*. The page is still read in full once a day.

**Not for** pages that fill themselves in with JavaScript, and not together with a sign-in. For those, use *Slow down while nothing changes* instead.

### 17. Fresh data only when someone looks

**Situation.** A dashboard shows the data, but only a few times a day. Crawling every ten minutes around the clock would be wasteful.

1. Publish the API with *Refresh:* **on demand** (or a slow schedule such as `every day at 06:00`).
2. Let the dashboard's backend read it with `maxAge`:

   ```
   GET /data/gear.json?maxAge=600
   ```

The call answers at once with the rows the server has. If they are older than ten minutes, the server crawls in the background, and the next call gets the fresh rows. The JSON says how old the rows are (`ageSeconds`), so the dashboard can show "updated 12 minutes ago".

The server starts such a crawl at most once a minute per API, however often it is asked.

### 18. Live data in Excel

**Situation.** A colleague wants the rows in a workbook that updates.

1. Publish the API.
2. In Excel: *Data* → *From Web*, and enter

   ```
   http://127.0.0.1:8787/data/gear.csv?key=YOUR_FLOW_KEY
   ```

3. Load it. *Refresh All* fetches the latest rows.

**Take care.** The cells come from a web page. Excel can read a cell that starts with `=` as a formula. Load the columns as text when the source is not one you trust. The machine running Excel must be able to reach the server.

---

## With flows and scripts

These use the MQTT events, Node-RED and the management API. The [Node-RED guide](../server/nodered/README.md) has the details of flows.

### 19. Tell me when something new appears

**Situation.** You do not want to poll. You want a message when a new job posting, a new announcement or a changed price shows up.

**With a small Python program**

```python
import json
import paho.mqtt.client as mqtt     # pip install paho-mqtt

FLOW_KEY = "paste the flow key here"

def on_connect(client, userdata, flags, reason_code, properties):
    client.subscribe("sitejanitor/council-news/new", qos=1)

def on_message(client, userdata, message):
    event = json.loads(message.payload)
    if event["first"]:
        return                      # the very first crawl: everything is "new"
    for row in event["rows"]:
        print("New:", row["text"], row["url"])   # send a mail, post to a chat, …

client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.username_pw_set("flows", FLOW_KEY)
client.on_connect = on_connect
client.on_message = on_message
client.connect("127.0.0.1", 1883)
client.loop_forever()
```

**With Node-RED, and only for rows that match**

1. Open Node-RED (http://127.0.0.1:1880) and import `server/nodered/flows/examples.json`.
2. In example **C · Condition**, open the function node and set `WATCH = ['council-news']` and `PATTERN = /road|closure/i`.
3. Connect a notification node (e-mail, Telegram, ntfy; install it under *Manage palette*) where the debug node is.
4. **Deploy**. Test it with **Replay to flows** on the API's card in the console.

**What counts as new.** A row that was not in the previous result. A row whose text, link, image or any field changed also arrives as new, which is what makes [price watch](#9-price-watch) work.

### 20. One dataset from two sites

**Situation.** Two shops sell the same things. You want one list that says what each has.

1. Publish one API per shop, for example `shop-a` and `shop-b`, with the same field names.
2. In Node-RED, import `examples.json` and open example **A · Combine two APIs**.
3. Set `FIRST = 'shop-a'`, `SECOND = 'shop-b'`, `SAVE_AS = 'both-shops'`. Adjust the join in the function node if you want to match on something other than the link.
4. **Deploy**.

**You get** a derived dataset that is rebuilt whenever either shop is crawled, readable like any API:

```
http://127.0.0.1:8787/data/derived/both-shops.json
```

The same pattern reworks a single API: the starter flow's **Rework and save** runs every result through a function node (rename keys, turn `"129,90"` into the number `129.9`, sort, drop rows) and saves it as `<name>-tidy`. The crawled result itself is never changed.

**Chaining.** Example **B · Chain** refreshes a second API whenever a first one has new rows: when the overview page lists a new item, read the detail page now instead of at its next scheduled time.

### 21. Know when a crawl breaks

**Situation.** Sites change their layout. You want to hear about it on the day, not when someone notices old data.

Three places tell you:

| Where | What |
|---|---|
| The data itself | `"stale": true` and `lastError` in the JSON, and the header `X-SiteJanitor-Stale: 1`. Check it in every consumer. |
| MQTT | `sitejanitor/<name>/error` after each failed crawl, with the reason. The starter flow's **Failed crawls** shows these; connect a notification node to it. |
| The management API | `GET /api/apis` lists every API with its `state` and `lastError`. |

A check for a monitoring system or a cron job:

```python
import sys
import requests

apis = requests.get(
    "http://127.0.0.1:8787/api/apis",
    headers={"X-API-Key": "YOUR_FLOW_KEY"},
    timeout=30,
).json()["apis"]

failing = [a for a in apis if a["lastError"]]
for a in failing:
    print(f'{a["name"]}: {a["lastError"]}')
sys.exit(1 if failing else 0)
```

**When it is the layout:** open the page, pick again, and publish under the same name. The address of the API stays the same, so nothing that reads it has to change. Until then the last good rows keep being served.

### 22. Twenty APIs from one recipe

**Situation.** A shop has twenty categories with the same layout. Publishing each by hand is tedious.

1. Publish one category from the add-on, for example `shop-tents`, and check that it works.
2. Read its recipe back and reuse it for the others:

```python
import requests

SERVER = "http://127.0.0.1:8787"
ADMIN = {"X-API-Key": "YOUR_ADMIN_KEY"}

recipe = requests.get(f"{SERVER}/api/apis/shop-tents", headers=ADMIN, timeout=30).json()
keys = ["selector", "fields", "filter", "paging", "pageLimit", "download",
        "schedule", "login", "adaptive", "changeCheck", "watch"]
base = {key: recipe[key] for key in keys}

for category in ["stoves", "sleeping-bags", "backpacks"]:
    body = {**base, "url": f"https://shop.example/category/{category}"}
    answer = requests.put(f"{SERVER}/api/apis/shop-{category}", json=body, headers=ADMIN, timeout=30)
    print(category, answer.status_code, answer.json().get("error", "ok"))
```

Each `PUT` creates the API and crawls it at once.

**One API instead of twenty.** If you do not need every category on a schedule, publish a single API with the category as a changing part: `"url": "https://shop.example/category/{slug}"` with `"params": {"slug": "tents"}`. Callers then read `/data/shop-category.json?slug=stoves` and the server crawls on request ([use case 12](#12-a-sites-search-as-your-own-search-api)). Only the default category is refreshed on schedule.

**Other things scripts do with the management API:** pause everything before maintenance (`PATCH` with `{"enabled": false}`), start a crawl from a build pipeline (`POST …/run`), change schedules in bulk.

### 23. One server for a team

**Situation.** Several people publish APIs, and several programs read them.

- Run the server on a machine everyone reaches through the VPN. Set `SITEJANITOR_BIND` to that machine's VPN address and `SITEJANITOR_TIME_ZONE` to yours.
- Give the **admin key** to the people who publish. Each connects the add-on with the server's VPN address.
- Give the **flow key** to every program, feed reader and flow that only reads.
- Agree on names. An API's name is its address, and publishing under an existing name replaces it. A prefix per person or project keeps things apart: `sales-competitor-prices`, `ops-status-page`.
- With many APIs or slow sites, add workers: `docker compose up -d --scale worker=3`. The console's *Queue* shows whether jobs are waiting.
- Stagger heavy crawls with clock schedules (`every day at 05:00`, `… at 05:20`) rather than giving everything `every hour`.
- Back up `server/data` (the [manual](manual.md#317-data-on-disk-backup-restore) says which folders matter).

---

## With the assistant

No server needed, and no internet: the assistant runs on a language model in a program on your own computer (Ollama, LM Studio, llama.cpp). Connect it once in the *Assistant*, below the panel's tabs; the [manual](manual.md#214-the-assistant) has the steps. The examples assume a model that can use tools.

### 24. Say what you want instead of clicking

**Situation.** `shop.example/camping` lists products as cards. You want a spreadsheet with name, price and rating, and you would rather not work out fields by hand.

1. Open the page, click the SiteJanitor button, and go to the **Assistant**, below the panel's tabs.
2. Type: `All the products with their name, price and rating.` Press `Enter`.
3. Watch the lines appear: *Looked over the page*, *Selected 12 items with …*, *Set 3 fields: name, price, rating*. The strip at the top now says *Sees 12 rows, 3 fields*.
4. Refine in words: `The rating has a star in front of it. I only want the number.` The assistant gives the field an *Only part* pattern.
5. Open **Extract data**. The rows, fields and filters are there as if you had set them up yourself. Check them, then **CSV** → **Save**.

**You get** the same CSV as in [use case 2](#2-a-product-listing-as-a-spreadsheet), without picking fields.

- Everything the assistant set up can be changed by hand afterwards, and saved with *Save as recipe* or published.
- For a second page of the same kind, you do not need the assistant again: the setup is applied to the next page you open, as always.
- If it selects the wrong list, say which one by something that is written on the page: `I mean the list that has "Trail Tent" in it.`

### 25. Find out why a grab looks wrong

**Situation.** You picked the products yourself and added a `price` field, but some rows have no price and the count looks too high.

1. With the selection in place, go to the **Assistant** below it. The strip at the top already says something like *Sees 31 rows, 1 field · 2 things to look at*. Click it: SiteJanitor lists what it found, for example that items sit inside other selected items (so the same content shows up in several rows), and *The field "price" is empty in 19 of 31 rows*.
2. Ask: `Is anything wrong with my selection?` or simply `Fix it.`
3. The assistant reads the HTML of an item, tries selectors, and changes the selection or the field. Each change appears as a line; open a line to see the selector it used.
4. Look at the rows. If a change made things worse, say so (`No, I want the cards, not the links inside them`), or correct it under *Extract data*.

**You get** a selection without doubled rows and a field that finds its value, with an explanation of what was wrong.

- The findings come from SiteJanitor, not from the model, so they are dependable even when the model is small. The repair is the model's work: check it.
- Useful follow-ups: `Add a field for every detail of an item.` `Which rows have no price, and why?`

### 26. Show it a screenshot, or say it out loud

**Situation.** It is easier to show what you mean than to describe it: you want "the part I circled", or you would rather speak than type.

1. Take a screenshot of the page and circle what you want in any picture program. Copy it.
2. In the **Assistant**, click into the message box and paste. The picture appears above the box. Type `Get me the things I circled, as rows.` and press `Enter`.
3. Or record a voice memo ("select all the products and add a field for the price"), and drop the file onto the conversation. Send it without typing anything.

**You get** the same setup as from a typed request.

- The model has to be able to see for pictures (a "vision" model), and to hear for recordings; few models take sound. With Ollama or llama.cpp, SiteJanitor knows what the connected model takes and turns the file away at once if it cannot use it. With other programs the file is sent, and taken out of the conversation again if it is rejected. Either way the conversation keeps working.
- A picture shows the assistant what you mean. It still has to find the thing in the page itself, so say something that is written there if it picks the wrong part.
- Up to 4 files on a message; recordings up to 10 minutes. Pictures and recordings use up room in the model's context window, and are not carried over when a long conversation is summarised.

### 27. Tell it once, and have it know next time

**Situation.** Every time you start a chat you say the same things again: that you want prices as plain numbers, that on `shop.example` the products are the cards and not the links inside them. And last week the assistant needed four tries on that shop before it found the right list.

1. In the **Assistant**, type: `Remember that I want prices as plain numbers, without the currency.` A card appears in the conversation: *Remembered, on every page*, with the note as the assistant wrote it down.
2. For something that is only true of one site, say so: `Remember for this site: the products are the li.product cards.` That note is kept *only on shop.example* and is shown to the assistant only there.
3. Close the panel, come back another day, connect another model if you like, and ask for the products. The prices come out as numbers without being asked: the notes are part of every model's instructions.
4. When the assistant gets something right only after several failed tries, it looks at what went wrong and asks: *That took a few tries. Should I remember this for next time?*, with the lesson in one sentence. Open *What went wrong* to read its analysis. Press **Remember** to keep the lesson, **No** to drop it. Nothing is kept without your click.
5. To see everything it remembers, click **Memory** under the message box. Remove a note with its ✕, or add one by typing it.

**You get** an assistant that does not start from nothing in each chat, and does not make the same wrong guesses on a site twice.

- `Forget what I said about prices` removes a note in the chat. *Forget it* on a card takes back a note that was just saved.
- A note is one sentence, 300 characters at most, and the memory holds 40 of them. Keep notes about what stays true: how a site is built, how you want results. A selector for one page's layout stops being right when the site changes; the assistant is told to go by the page then, and to say that the note is out of date.
- A lesson is written by the model, and a small model may draw the wrong one. Read it before you press **Remember**.
- If the extra question after failed tries is not wanted, switch it off under **Memory**.

### 28. An answer that takes many pages, with its sources

**Situation.** You are on a shop's page for a heat pump and want to know whether it would really be cheaper to run than your gas boiler. The page will not tell you, and one search result will not either.

1. In the **Assistant**, type the question as a full sentence: `Is a heat pump cheaper to run than a gas boiler in a house from the 1990s?`
2. Press the **globe** button beside the paperclip. A card opens with your question in it. Choose a depth: **Quick** (3 searches, 5 pages) for a first answer, **Standard** (6 and 10, in two rounds) as it comes, **Deep** (11 and 18, in three rounds) when it matters.
3. Press **Start research**. The first time, your browser asks whether SiteJanitor may read every site: the pages are on sites nobody knows beforehand. Say yes.
4. Watch it work: *Planned 4 searches*, *Searched for "…": 9 results*, *Read example.org: notes taken*. Open any line to see the searches, the results, or the notes the model took from that page.
5. The report is written into the conversation: the answer first, then the details, with a number after each statement. Click a number to open the page it comes from. Under the report are the **Sources**, and **Copy** and **Save as Markdown**.
6. Go on in the same conversation: `Which of the sources is the most recent?`, `Put the costs in one table.`

**You get** an answer put together from several pages, in which you can see where each statement comes from.

- No tabs are opened, and you are not asked before each search and page: pressing **Start research** is your yes to all of them. The pages are fetched as a visitor who is not signed in anywhere. The search words go to the search engine chosen on the Settings tab (DuckDuckGo as it comes); the text of the pages goes to your model.
- With a model on your own computer, count on a few minutes for *Quick* and a quarter of an hour or more for *Deep*. **Stop** ends it at any step.
- The list of sources is written by SiteJanitor from the pages that were really read. The report is written by the model, and can misread a page: for anything that matters, follow the numbers.
- Some pages cannot be read this way: those that show their text only through JavaScript, and sites that turn away visitors who are not a person in a browser. They are passed over, and the line in the conversation says why.
- The access to every site is the *On every site, automatically* choice under the shield icon. Take it back there when you are done, if you prefer.

---

## Which feature for which need

| You want | Use |
|---|---|
| A one-off list or spreadsheet | The add-on: grab, tidy, *Save* |
| Only some of the rows | *Keep* / *Drop*, with `*` or *Regex* |
| A price, date or other value per row | A field |
| Part of a value | The field's *Only part* |
| A value that is not visible text (a date in `datetime`, an id in `data-…`) | A field with *Take: An attribute…* |
| The same grab again later | *Save as recipe* |
| A page without clutter | *Clean page* |
| Data that stays fresh | *Publish as an API* with a schedule |
| All pages of a listing | *More pages*: *"Next" link* or *Scrolling* |
| The files, not only their links, now | *Download the files* in the add-on |
| The files, fetched again on a schedule | *Also download the files these rows link to* |
| One recipe for many searches or categories | *Parts of the address a caller may change* |
| A page that needs an account | A recorded sign-in, then *Sign in first* |
| Fewer requests to a site that rarely changes | *Slow down while nothing changes*, *Ask the site first* |
| A crawl as soon as something is published | *Watch a feed* |
| Fresh data only when it is read | `?maxAge=` |
| A feed for a reader | `/data/<name>.rss?key=FLOW_KEY` |
| A message when something is new | MQTT topic `sitejanitor/<name>/new` |
| Reworked or combined data | A Node-RED flow that saves a derived dataset |
| To hear about failures | `stale` in the data, MQTT topic `…/error`, `GET /api/apis` |
| Many APIs at once | The management API |
| To say what you want in words | The *Assistant*, beside the open tab, with a model on your own computer |
| To know why a grab looks wrong | The assistant: *Is anything wrong with my selection?* |
| To show or speak what you mean | A picture or a recording attached to a message for the assistant |
| Not to explain the same thing in every chat | The assistant's memory: *Remember that …* |
| An answer that takes many pages, with its sources | The assistant's *Research*: the globe button beside the paperclip |
