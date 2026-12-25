# Node-RED with SiteJanitor

Node-RED lets you build your own flows on top of the data SiteJanitor collects: rework rows with JavaScript, combine several APIs, get told when something new appears, start one crawl after another.

It is set up as a **listener**. SiteJanitor crawls and stores results on its own; afterwards it announces what it found, and Node-RED reacts. If a flow is wrong, or Node-RED is switched off, crawling and your existing APIs carry on unchanged.

```
 SiteJanitor app ──(MQTT: "gear has a new result")──▶ Node-RED flow
        ▲                                                  │
        └──────(HTTP with the flow key: read data,─────────┘
                write a derived dataset)
```

Contents: [Start](#1-start) · [The starter flow](#2-the-starter-flow) · [What SiteJanitor sends](#3-what-sitejanitor-sends) · [What a flow can call](#4-what-a-flow-can-call) · [More examples](#5-more-examples) · [Your own flow](#6-your-own-flow) · [What a flow can and cannot break](#7-what-a-flow-can-and-cannot-break) · [Listening from Python](#8-listening-from-python) · [Settings](#9-settings) · [Problems](#10-problems) · [What has been tested](#11-what-has-been-tested)

---

## 1. Start

Node-RED and the MQTT broker are part of the normal Compose file, so this starts everything:

```
cd server
docker compose up -d --build
```

Open **http://127.0.0.1:1880** and sign in as `admin`. The password was generated on first start:

```
cat data/nodered/editor-password.txt
```

To choose your own, set `NODE_RED_PASSWORD` in `.env` and run `docker compose up -d` again.

If you do not want Node-RED at all, start only SiteJanitor itself: `docker compose up -d --build db app scheduler worker`.

---

## 2. The starter flow

On first start the editor opens with a tab called **SiteJanitor starter**. It holds three small flows, already connected and running:

| Flow | Listens to | Does |
|---|---|---|
| 1 · See what arrives | new rows of any API | Shows a line such as `gear: 3 new rows` in the debug sidebar |
| 2 · Rework and save | the full result of any API | Runs the rows through a function node and saves the outcome as `<name>-tidy` |
| 3 · Failed crawls | errors of any API | Shows why a crawl failed |

Try it without waiting for a crawl:

1. Open the SiteJanitor console (http://127.0.0.1:8787) and press **Replay to flows** on one of your APIs.
2. In Node-RED, open the debug sidebar (the bug icon on the right). You should see `<name>: N new rows (replay)` and `Saved N rows as "<name>-tidy"`.
3. Back in the console, the section **Flows (Node-RED)** now lists `<name>-tidy` under *Derived datasets*.

Flow 2 is the one to edit. Double-click **Tidy the rows (edit me)**; the JavaScript inside is short and commented:

```js
const result = msg.payload;            // { name, count, rows: [{ text, url, image, file, ...your fields }] ... }

const rows = result.rows
    .filter(row => row.url)
    .map(row => ({ title: row.text.trim(), link: row.url, host: row.url.split('/')[2] || '' }))
    .sort((a, b) => a.title.localeCompare(b.title));
```

Change it, press **Deploy** (top right), press **Replay to flows** again, and look at the result at `http://127.0.0.1:8787/data/derived/<name>-tidy.json`.

The starter flow does this for every API. To limit it to one, replace the `+` in the topic of the first node with the API's name: `sitejanitor/gear/result`.

---

## 3. What SiteJanitor sends

After every crawl the app publishes to the MQTT broker. For an API called `gear`:

| Topic | When | Kept for late joiners |
|---|---|---|
| `sitejanitor/gear/result` | Every successful crawl | Yes (retained) |
| `sitejanitor/gear/new` | A successful crawl that found rows it did not have before | No |
| `sitejanitor/gear/error` | A failed crawl | No |

In a topic, `+` stands for "any one name": `sitejanitor/+/new` is the new rows of every API.

**result**: everything the latest crawl found, the same as `/data/gear.json`.

```json
{
  "name": "gear", "source": "https://example.com/gear",
  "fetchedAt": "2026-12-25T08:00:04+01:00", "stale": false, "pages": 2, "count": 12,
  "rows": [{ "text": "Camp stove", "url": "https://example.com/p/1", "image": "", "file": "gear/stove.pdf" }]
}
```

If the API has fields, every row carries them as extra keys: `{ "text": "...", "url": "...", "image": "", "price": "129,90" }`, so a function node reads `row.price`.

**new**: only the rows that were not in the previous result. A row counts as the same row when its text, link, image and every field are unchanged, so a row whose text or price changed arrives as new.

```json
{
  "name": "gear", "source": "https://example.com/gear", "fetchedAt": "2026-12-25T08:00:04+01:00",
  "first": false, "replay": false, "count": 1,
  "rows": [{ "text": "Sleeping bag", "url": "https://example.com/p/9", "image": "" }]
}
```

- `first` is true on the very first crawl of an API, when every row is new. Check it if you do not want twenty notifications at once.
- `replay` is true when you pressed **Replay to flows**. A replay sends all rows again.

**error**

```json
{ "name": "gear", "source": "https://example.com/gear", "error": "The site answered with error 503.",
  "failedAt": "2026-12-25T09:00:02+01:00", "cachedRows": 12 }
```

Three kinds of read send nothing:

- A scheduled crawl that was skipped because the site said the page has not changed ("Ask the site first").
- A call with its own values for a changing address part, like `/data/gear.json?q=stoves`. Events are about the API as it was published. A flow can still fetch such an address itself.
- Trying a sign-in.

Because `result` is retained, a flow that starts later (after a restart, or right after you deploy it) immediately receives the latest result of every API. There is no event for rows that disappeared; compare two results in a function node if you need that.

---

## 4. What a flow can call

Flows talk to SiteJanitor over HTTP with the **flow key**. Inside a function node, both the address and the key come from the environment, so no secret is written into a flow:

```js
msg.url = env.get('SITEJANITOR_URL') + '/data/gear.json';
msg.headers = { 'X-API-Key': env.get('SITEJANITOR_FLOW_KEY') };
```

Feed that into an **http request** node with *Method: set by msg.method* and *Return: a parsed JSON object*.

| Call | Does |
|---|---|
| `GET /api/apis`, `GET /api/apis/<name>` | List the APIs, with status and schedule |
| `GET /data/<name>.json` (`.csv`, `.rss`) | Read the latest rows |
| `GET /data/<name>.json?maxAge=600` | Same, and ask for a fresh crawl if the data is older than 600 seconds |
| `PUT /api/derived/<name>` | Save a derived dataset (create or replace) |
| `GET /api/derived`, `GET /api/derived/<name>` | List derived datasets |
| `DELETE /api/derived/<name>` | Remove one |
| `GET /data/derived/<name>.json` (`.csv`, `.rss`) | Read one |

Anything else (changing or deleting an API, `POST …/run`) is answered with `403`; that needs the admin key, which Node-RED does not have.

### Derived datasets

A derived dataset is a list of rows that a flow made. It is stored next to the crawled results, never instead of them: a dataset named `gear` and an API named `gear` are two different things.

```js
msg.method = 'PUT';
msg.url = env.get('SITEJANITOR_URL') + '/api/derived/cheap-gear';
msg.headers = { 'X-API-Key': env.get('SITEJANITOR_FLOW_KEY'), 'Content-Type': 'application/json' };
msg.payload = { rows: rows, note: 'gear under 50' };   // "note" is optional; a bare list of rows works too
return msg;
```

- Rows can have any fields. The CSV gets one column per field name. The RSS feed uses `title` (or `text`) and `link` (or `url`).
- Names: lowercase letters, digits and dashes, 60 characters at most.
- Size limit: 10 MB per dataset (`SITEJANITOR_MAX_DERIVED_MB`).
- Each dataset is also written to `data/results/derived/<name>.json` and `.csv` on the Docker host.
- Your own programs read it like any other SiteJanitor data, with either key.

---

## 5. More examples

[flows/examples.json](flows/examples.json) holds three more patterns. In the editor: menu (top right) → **Import** → *select a file to import* → `server/nodered/flows/examples.json` → **Import**, then **Deploy**.

Each one does nothing until you put your own API names into its function node.

| Example | Edit | Does |
|---|---|---|
| A · Combine two APIs | `FIRST`, `SECOND`, `SAVE_AS` | Waits until it has a result of both, joins them by link, saves the outcome as a derived dataset |
| B · Chain | `WHEN_THIS_HAS_NEW_ROWS`, `REFRESH_THIS` | When one API has new rows, asks SiteJanitor to crawl another |
| C · Condition | `WATCH`, `PATTERN` | Passes on only the new rows whose text matches, one message per row, to the debug sidebar and the MQTT topic `flows/alerts` |

If an imported MQTT node shows a red triangle, double-click it and choose **SiteJanitor events** as its server.

For notifications, add a node for the service you use (email, Telegram, ntfy and others are in *menu → Manage palette → Install*) and connect it where the debug node is.

---

## 6. Your own flow

A flow that reacts to SiteJanitor is three nodes:

1. **mqtt in**: Server *SiteJanitor events*, Topic `sitejanitor/<name>/new` (or `/result`, `/error`), Output *a parsed JSON object*.
2. **function**: your JavaScript. `msg.payload` is the event from section 3. Return `msg` to pass it on, or `null` to stop.
3. Whatever should happen: **http request** (to save a derived dataset or call something else), **mqtt out**, a notification node, **debug**.

Useful inside a function node:

| | |
|---|---|
| `env.get('SITEJANITOR_URL')` | Address of the SiteJanitor app |
| `env.get('SITEJANITOR_FLOW_KEY')` | The flow key |
| `context.get('x')`, `context.set('x', value)` | Remember something between messages (lost on restart) |
| `context.set('x', value, 'file')` | Same, but kept across restarts |
| `node.status({ text: '12 rows' })` | Show a short status under the node |
| `node.error('what went wrong', msg)` | Report a problem in the debug sidebar |

While building, use **Replay to flows** in the console instead of waiting for the next crawl. It sends the latest result again, marked `"replay": true`, and does not touch the site.

---

## 7. What a flow can and cannot break

**Cannot**

- Change, pause or delete an API, or replace a crawled result. The flow key is refused for all of it.
- Stop or slow a crawl. The app sends its events after the result is stored and gives up after a few seconds if the broker does not answer.
- Make SiteJanitor crawl in a loop. The only crawl a flow can cause is the `?maxAge=` refresh, and the app starts one at most once a minute per API (`SITEJANITOR_MIN_REFRESH_SECONDS`).
- Fake SiteJanitor's events. On the broker, only the app may publish under `sitejanitor/`; flows and your programs can listen there and publish under `flows/`.
- See the admin key. Node-RED's container gets the folder `data/flow` (the flow key) and not `data/state`.

**Can**

- Overwrite or delete **derived datasets**, including ones another flow made. They can always be rebuilt from the crawled results.
- Do whatever you build into it outside SiteJanitor: send a hundred emails, call other services. A function node is ordinary code.
- Fill the debug sidebar or its own memory with a careless loop. Restarting the container (`docker compose restart nodered`) clears that.

**Worth knowing**

- The editor is locked because anyone who can open it can run code in the Node-RED container. Keep the password private.
- **http in** nodes create new web addresses on port 1880 that need no password. Only add them if that is what you want.
- Before a risky change, export your flows (menu → Export → *all flows* → Download). Node-RED also keeps the previous version as `data/nodered/.flows.json.backup` on every deploy.
- For a full history, set `NODE_RED_ENABLE_PROJECTS=true` in `.env`. Node-RED then keeps flows in a git repository under `data/nodered/projects/` and asks you to create a project on first open. The starter flow is not copied into a project; import [flows/starter.json](flows/starter.json) by hand and, in its MQTT server node under *Security*, enter user `flows` and password `${SITEJANITOR_FLOW_KEY}`.

---

## 8. Listening from Python

You do not need Node-RED to receive the events. Any MQTT client can, with user `flows` and the flow key as password:

```
docker compose exec app python manage.py apikey --flow     # prints the flow key
```

```python
import json
import paho.mqtt.client as mqtt     # pip install paho-mqtt

FLOW_KEY = "paste the flow key here"


def on_connect(client, userdata, flags, reason_code, properties):
    client.subscribe("sitejanitor/+/new", qos=1)


def on_message(client, userdata, message):
    event = json.loads(message.payload)
    for row in event["rows"]:
        print(event["name"], row["text"], row["url"])


client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.username_pw_set("flows", FLOW_KEY)
client.on_connect = on_connect
client.on_message = on_message
client.connect("127.0.0.1", 1883)
client.loop_forever()
```

Subscribe to `flows/alerts` to receive what example C sends.

---

## 9. Settings

All in `server/.env` (copy `.env.example`). Every line is optional.

| Setting | Default | Meaning |
|---|---|---|
| `SITEJANITOR_FLOW_KEY` | generated into `data/flow/flow-key.txt` | The flow key. Also the MQTT password of user `flows`. |
| `NODE_RED_PASSWORD` | generated into `data/nodered/editor-password.txt` | Password of the editor user `admin` |
| `NODE_RED_PORT` | `1880` | Port of the Node-RED editor |
| `MQTT_PORT` | `1883` | Port of the MQTT broker |
| `SITEJANITOR_BIND` | `127.0.0.1` | Where the app, Node-RED and the broker listen. `0.0.0.0` or your VPN address opens all three to other machines. |
| `NODE_RED_ENABLE_PROJECTS` | `false` | Git history for flows (see section 7) |

After changing the flow key, restart everything (`docker compose up -d --force-recreate`) so the broker and Node-RED pick it up.

Files:

| File | What |
|---|---|
| `nodered/settings.js` | Node-RED's settings: the editor sign-in, the flow key, the starter flow |
| `nodered/flows/starter.json` | Installed on first start, when `data/nodered/flows.json` does not exist yet |
| `nodered/flows/starter-credentials.json` | The broker login that goes with it. Holds the placeholder `${SITEJANITOR_FLOW_KEY}`, not the key. |
| `nodered/flows/examples.json` | The examples of section 5 |
| `mosquitto/mosquitto.conf`, `mosquitto/acl.conf` | The broker's settings, and who may publish where |
| `data/nodered/` | Your flows (`flows.json`), encrypted logins, installed extra nodes |

To get the starter flow back, stop Node-RED, move `data/nodered/flows.json` and `data/nodered/flows_cred.json` elsewhere, and start it again.

### Without Docker

For working on the code. You need Node.js, and an MQTT broker on your machine.

```
# the app: tell it where the broker is (leave SITEJANITOR_MQTT_HOST unset to send no events)
set SITEJANITOR_MQTT_HOST=127.0.0.1
python manage.py runserver 8787
python manage.py runworker

# Node-RED, from any folder
npm install node-red
set SITEJANITOR_NODERED_DIR=C:\path\to\a\folder\for\flows
set SITEJANITOR_FLOW_KEY_FILE=C:\path\to\SiteJanitor\server\data\flow\flow-key.txt
set SITEJANITOR_URL=http://127.0.0.1:8787
set SITEJANITOR_MQTT_HOST=127.0.0.1
node node_modules\node-red\red.js --settings C:\path\to\SiteJanitor\server\nodered\settings.js --userDir %SITEJANITOR_NODERED_DIR%
```

If your broker asks for a login, also set `SITEJANITOR_MQTT_USER` and `SITEJANITOR_MQTT_PASSWORD` for the app.

---

## 10. Problems

| What you see | Likely reason |
|---|---|
| MQTT nodes say *connecting* and never *connected* | The broker is not running, or the flow key changed and the containers were not recreated. `docker compose logs mqtt` |
| Console shows *Events off* | The app has no broker address. In Docker it is set by the Compose file; check `docker compose ps` shows `mqtt` running. |
| **Replay to flows** says the broker did not take the messages | `docker compose logs app` has the reason on a line starting *Could not publish events over MQTT* |
| *SiteJanitor answered 401* in the debug sidebar | Node-RED has no flow key. Its log (`docker compose logs nodered`) says where it looked. |
| *SiteJanitor answered 403* | The flow tried something only the admin key may do (section 4) |
| *SiteJanitor answered 413* | The derived dataset is larger than 10 MB |
| The editor does not accept the password | `data/nodered/editor-password.txt` is only used while `NODE_RED_PASSWORD` is empty |
| Node-RED cannot write to `data/nodered` (Linux) | The `nodered-init` service fixes ownership on start; `docker compose up -d` runs it again |

---

## 11. What has been tested

Tested on a development machine without Docker, with Node-RED 5.0.12 running this folder's `settings.js` and flow files against the real app and worker (run again after the scheduler, worker and queue were split):

- The editor refuses reading and changing flows without signing in; the generated password works; the flow key is not accepted as editor password.
- The starter flow is installed on first start, connects to the broker with the flow key from the file, and neither key is written into Node-RED's files.
- A crawl leads to `result` and `new` events, the starter flow saves `<name>-tidy`, and examples A, B and C work.
- The flow key is refused for running, changing and deleting an API.
- A failed crawl sends `error`; with the broker stopped, crawls still succeed.

Not tested, because Docker is not installed there: the `mqtt`, `nodered-init` and `nodered` services in `docker-compose.yml`, the Mosquitto settings and its `acl.conf`. In the test the broker was a stand-in with the same two users and the same publish rules. Importing `examples.json` through the editor's import dialog was not clicked through either; the examples were deployed through Node-RED's admin API. Expect to adjust small things on the first `docker compose up`.
