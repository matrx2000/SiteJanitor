# OpenCode bridge: the add-on's side of the interface

This is the reference for whoever writes the other end: the OpenCode plugin that lets a model in OpenCode use the browser through SiteJanitor. It describes what the add-on sends, what it expects, and what each action takes and gives back. For switching the mode on, see the [manual](manual.md#217-opencode-mode).

```
Ollama <-> OpenCode + plugin <-> WebSocket (127.0.0.1) <-> SiteJanitor add-on <-> web page
```

- The plugin **listens**. The add-on's background script **connects** to it.
- The model in OpenCode makes every decision. The add-on carries out one request at a time and answers. In this mode it asks no model anything.
- The add-on asks the user nothing either. Asking before a click or before code runs is the plugin's job (`ctx.permission.assert`).

> [!WARNING]
> **Whoever runs this is responsible for what the model does.** The model works from the user's computer: every search and every page goes out from their device and under their IP address. The user has to watch it, and it is up to them to see that it does no damage and does not infringe anybody's rights or property, intellectual property included. A plugin should say so where the user sets it up, and should keep asking before a click and before code runs.

The add-on's code for all of this: `addon/src/lib/opencode.ts` (messages, settings, error codes), `opencode-link.ts` (the connection), `opencode-actions.ts` (the actions), `addon/src/entrypoints/background/opencode.ts` (the browser's part).

## 1. Connection

| | |
|---|---|
| Address | `ws://127.0.0.1:<port>/`. The host is fixed. The port is a setting, 8765 unless changed. |
| Who connects | The add-on, as soon as OpenCode mode is on and a token is set. |
| `Origin` header | `moz-extension://<uuid>` in Firefox, `chrome-extension://<id>` in Chrome and Edge. Turn down anything else. |
| Token | Sent in the first message, never in the address. |
| Frames | Text frames, one JSON object each. |
| Reconnecting | After the line drops the add-on tries again after 1 s, then 2, 4, 8, 16 and from then on every 30 s. Once connected, it starts at 1 s again. |
| Keepalive | The add-on sends `{ "type": "ping" }` every 20 s. No answer is needed. |

### Handshake

The add-on's first message:

```json
{ "type": "hello", "version": 1, "token": "…", "browser": "firefox" }
```

`browser` is `"firefox"` or `"chrome"` (Edge says `"chrome"`). The plugin answers with one of:

```json
{ "type": "welcome" }
{ "type": "rejected", "code": "BAD_TOKEN", "message": "The token does not match." }
```

- After `welcome` the add-on shows *Connected* and requests may follow. A `request` without a `welcome` before it is taken as a welcome.
- After `rejected` with `code` `BAD_TOKEN` the add-on shows *Wrong token*. Closing the socket with code **4401** says the same. Any other `code` shows as *Not connected* with the `message`.
- Close the socket after `rejected`. The add-on keeps trying, so a token that is corrected on either side takes effect by itself.
- No answer within 10 s of the hello: the add-on closes the socket and tries again.

## 2. Requests and responses

```json
{ "type": "request", "id": "42", "action": "read", "args": { "tabId": 7 }, "timeoutMs": 30000 }

{ "type": "response", "id": "42", "ok": true, "result": { } }
{ "type": "response", "id": "42", "ok": false, "error": { "code": "TIMEOUT", "message": "…" } }
```

- `id` is a string or a number, chosen by the plugin, and comes back unchanged. An id that is still being worked on is refused.
- `args` may be left out when an action takes none.
- `timeoutMs` is optional: 30,000 unless given, at least 1,000, at most 120,000. When it is over the add-on answers `TIMEOUT` and stops the work.
- **Cancelling:** `{ "type": "cancel", "id": "42" }`. The add-on stops before its next step and answers that request with `CANCELLED` at once. Send it when OpenCode's `context.signal` aborts.
- **When the line drops** the add-on stops all work under way. Nothing is answered, so the plugin must fail its waiting requests itself.
- Requests for different tabs run side by side. Requests for the same tab run one after the other, in the order they came.
- `error.message` is written for the model: it says what happened and what to do next. It can be handed to the model as it is.

### Error codes

| Code | Meaning |
|---|---|
| `BAD_REQUEST` | Unknown action, or an argument that is missing or of the wrong kind. |
| `BAD_URL` | Not an address that may be opened. Only `http` and `https` are. |
| `NO_TAB` | No such tab among the ones OpenCode opened: it was closed, or it is one of the user's own. |
| `NO_ACCESS` | The add-on may not see this site. The user has to choose *On every site, automatically* in SiteJanitor. |
| `UNREACHABLE` | The page did not load, or it is no web page (a PDF, a page of the browser). |
| `NEEDS_USER` | A check for robots (CAPTCHA) is in the way. The tab is brought to the front of OpenCode's window; the user deals with it. It is never got around. |
| `STALE_ELEMENT` | The element id no longer holds because the page changed. Nothing was done. List the elements again. |
| `BAD_SELECTOR` | Not a valid CSS selector, or a field with a pattern that is no regular expression. |
| `FORBIDDEN` | Something the add-on does for nobody: typing into a password field. |
| `JS_ERROR` | The code threw, or could not be read as JavaScript. |
| `BLOCKED` | The page does not let added code run (its Content-Security-Policy). |
| `NO_PICTURE` | The browser took no picture of the tab. |
| `TIMEOUT` | It took longer than the request allowed. |
| `CANCELLED` | The request was cancelled. |
| `FAILED` | Anything else. |

## 3. Tabs

Everything happens in **a browser window of OpenCode's own**, which the add-on opens with the first `open` or `search`. Only tabs of that window can be named in a request; a `tabId` of any other tab is answered with `NO_TAB`, so the user's own tabs are never read, changed or closed.

- `search` uses one tab again and again. `open` makes a new tab each time, unless it is given a `tabId`.
- The window holds 12 tabs at most. When a 13th is opened the oldest is closed, and the response says which (`closed`).
- A link that opens a new tab opens it in the same window; the response to that click lists it (`opened`).
- The id of that window is kept only while the browser runs. If the user closes the window, the next `open` makes a new one.

## 4. Actions

Every result that belongs to a tab carries `tabId`. Optional arguments are marked with `?`.

### `status`

No arguments. Good for `browser_status`.

```json
{ "protocol": 1, "browser": "firefox", "addon": "0.1.0", "allSites": true, "tabs": [] }
```

`allSites: false` means the add-on can open pages but not read or use them (every such request answers `NO_ACCESS`).

### `search`

| Argument | |
|---|---|
| `query` | What to search for. |
| `engine?` | `"duckduckgo"` or `"bing"`. Left out: the one the user chose on SiteJanitor's Settings tab. |
| `limit?` | How many results, 1 to 20. 8 unless given. |

```json
{
  "tabId": 4, "engine": "DuckDuckGo", "query": "pyside6 release notes",
  "url": "https://html.duckduckgo.com/html/?q=pyside6%20release%20notes",
  "results": [{ "title": "…", "url": "https://…", "snippet": "…" }]
}
```

Adverts are left out, and the addresses are the real ones, not the search engine's wrapped ones. `note` is set when no results could be read. Errors: `NEEDS_USER` when the search engine answers with a check for robots.

### `open`

| Argument | |
|---|---|
| `url` | `http` or `https` only. An address without a scheme gets `https://`. |
| `tabId?` | Load the address in this tab instead of a new one. |

```json
{ "tabId": 7, "url": "https://doc.qt.io/qtforpython-6/release_notes/", "title": "Release notes" }
```

`url` is where the tab ended up, after redirects. It waits up to 15 s for the page to load; `loading: true` means it was still loading then. `readable: false` with a `note` means the tab is open but holds nothing to read (a PDF, an error page). `closed` lists tabs that were closed to stay within 12.

### `read`

| Argument | |
|---|---|
| `tabId` | |
| `offset?` | Where to start, in characters of the page's text. 0 unless given. |
| `query?` | What is looked for. Used only when the page does not fit one read. |
| `maxChars?` | The most characters to give back: 1,000 to 40,000. 12,000 (about 3,000 tokens) unless given. |

```json
{
  "tabId": 7, "url": "https://…", "title": "…",
  "text": "# Release notes\n\n…",
  "offset": 0, "total": 71956, "cut": true, "nextOffset": 11988,
  "note": "The text was cut: this is 0 to 11988 of 71956 characters. Read on with offset 11988."
}
```

- `text` is Markdown of the page as it is shown: headings, lists, tables, code blocks (with their language) and links (as whole addresses) are kept. Navigation, sidebars, page header and footer, scripts, form controls and what is hidden are left out. Nothing on the page is changed.
- A page that does not fit is cut at the end of a line. `cut` is true and `nextOffset` says where to read on; `nextOffset` is `null` when there is nothing more. A code block that is cut in two is closed in this piece and opened again in the next.
- With `query`, a page that does not fit comes back as the passages that matter for the query (its beginning, and the paragraphs where the query's words appear, with `[…]` between). Then `cut` is true and `nextOffset` is `null`: read without `query` for the page in order.
- Errors: `NEEDS_USER` when the page is a check for robots and little else.

### `elements`

| Argument | |
|---|---|
| `tabId` | |
| `limit?` | How many to list, 1 to 200. 60 unless given. |

```json
{
  "tabId": 7, "url": "https://…", "title": "…",
  "view": { "width": 1280, "height": 720, "scrollX": 0, "scrollY": 0, "pageWidth": 1280, "pageHeight": 5400 },
  "elements": [
    { "id": "e1", "what": "<a> \"Docs\"", "x": 60, "y": 18, "link": "https://…" },
    { "id": "e2", "what": "<input type=\"text\" name=\"who\"> \"Name\"", "x": 210, "y": 96, "field": "text", "value": "Ada" },
    { "id": "e4", "what": "<input type=\"checkbox\" name=\"news\"> \"Newsletter\"", "x": 40, "y": 150, "field": "tick", "ticked": false }
  ],
  "more": 0
}
```

- Listed are the links, buttons and fields that are **in the window right now** and not covered by something else, in reading order. `more` says how many did not fit `limit`. Scroll and list again for the rest of the page.
- `x`, `y`: the middle of the element, in the window's CSS pixels.
- `field`: `text`, `password`, `tick` (tick box or radio button), `choice` (drop-down list), `file`, `rich` (text edited in the page).
- `value` is what a field holds, or the option a list shows. **A password field never has one.**
- **Ids.** An id stands for one element of the page, not for a place. It holds while that element is on the page and still says the same; an element that is listed again keeps its id. Ids of a page mean nothing on the next page. An id that no longer holds is answered with `STALE_ELEMENT`, and nothing is clicked or typed.

### `act`

| Argument | |
|---|---|
| `tabId` | |
| `action` | `click`, `type`, `key`, `scroll`, `move` or `back`. |
| `elementId?` | An id from `elements`. Needed for `click` and `move`. |
| `text?` | `type`: what to type; for a drop-down list, the option to choose. |
| `append?` | `type`: add to what the field holds instead of replacing it. |
| `enter?` | `type`: press Enter afterwards. |
| `key?` | `key`: one of `Enter`, `Escape`, `Tab`, `Space`, `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `PageUp`, `PageDown`, `Home`, `End`. |
| `double?` | `click`: click twice. |
| `direction?` | `scroll`: `down` (unless given), `up`, `left`, `right`, `top`, `bottom`. |
| `pages?` | `scroll`: how many windowfuls. 1 unless given. |

```json
{
  "tabId": 7, "done": "Clicked <a> \"Next page\".", "link": "https://…/next",
  "changed": true, "moved": true, "url": "https://…/next", "title": "Second page"
}
```

- `done` says what was done, in words. `changed`: something on the page changed. `moved`: another page is open in the tab now; `url` and `title` are that page's. `note` adds what is worth knowing (the element was covered, nothing changed, it is a drop-down list).
- `click` also gives `link` (where a link leads) and `ticked` (for a tick box). `opened` lists tabs the click opened.
- `type` without `elementId` types into the field that has the text cursor. Password fields are refused with `FORBIDDEN`.
- `scroll` with an `elementId` scrolls the part of the page that element is in. Its result carries the new `view`.
- `move` brings the cursor over the element and draws a ring around it, without clicking.
- The user sees a teal cursor travel to the element before anything happens there. What reaches the page are events made by a script, not the browser's own: links, buttons, tick boxes and forms react as to a real click; a menu that opens only under the real mouse, or a file chooser, does not.

### `extract`

| Argument | |
|---|---|
| `tabId` | |
| `selector?` | A CSS selector. Each element it matches becomes one row. Left out: the whole page is the one row. |
| `fields?` | The values to take from each row: `{ "name": "selector" }`, or a list of `{ name, selector, take?, attr?, pattern? }`. |
| `from?` | The first row to give, counted from 0. |
| `limit?` | How many rows, 1 to 200. 50 unless given. |

One of `selector` and `fields` is needed. `take` is `text` (unless given), `link`, `image`, `html` or `attr` (then `attr` names the attribute). `pattern` is a regular expression that keeps its first group. A field's name is small letters, digits and `_`, and not `text`, `url`, `image`, `file`, `key` or `id`. A field's `selector` is looked up inside the row; `""` is the row itself.

```json
{
  "tabId": 7, "url": "https://…", "total": 4, "from": 0,
  "rows": [{ "tent": "Trail", "price": "99" }, { "tent": "Dome", "price": "149" }],
  "cut": false, "nextFrom": null
}
```

Without `fields` a row is `{ "text": "…", "url": "…", "image": "…" }` (`url` and `image` only when it has them); a table row's text is its cells joined with ` | `. Values are shortened to 500 characters, and rows are given until about 12,000 characters are reached: then `cut` is true and `nextFrom` says where to go on. A selector that matches nothing gives `total: 0`, not an error.

### `run_js`

| Argument | |
|---|---|
| `tabId` | |
| `code` | JavaScript. A single expression gives its value; statements may use `return` and `await`. |

```json
{ "tabId": 7, "url": "https://…", "value": "{\"rows\":4,\"ok\":true}", "logs": [] }
```

- The code runs inside the page, as the page itself, with everything the page can reach.
- `value` is text: a string as it is, anything else as JSON, an element as its HTML. At most 8,000 characters. `logs` holds up to 20 lines the code wrote to the console.
- Code that is still waiting after 8 s gives `pending: true` and no value.
- Errors: `JS_ERROR` (the message names what was thrown), `BLOCKED`.

### `snapshot`

| Argument | |
|---|---|
| `tabId` | |
| `maxSide?` | The longer side of the picture in pixels, 256 to 1568. 1024 unless given. |

```json
{
  "tabId": 7, "url": "https://…", "title": "…",
  "mime": "image/jpeg", "data": "<base64>", "width": 1024, "height": 576,
  "scale": 0.8, "view": { "width": 1280, "height": 720, "scrollX": 0, "scrollY": 0, "pageWidth": 1280, "pageHeight": 5400 }
}
```

A JPEG of what the tab shows of its page: the page only, not the browser around it. The tab is brought to the front of OpenCode's window first, which the user's own windows do not notice. `scale` is how many pixels of the picture make one CSS pixel of the window, the unit `elements` gives its places in. Errors: `NO_PICTURE` (the window is minimised, for one).

### `tabs` and `close`

`tabs` takes no arguments and lists OpenCode's tabs: `{ "tabs": [{ "tabId": 7, "url": "…", "title": "…", "active": true }] }`.

`close` takes `tabId`, or `all: true` for every tab of OpenCode's window, and gives `{ "closed": [7] }`.

## 5. Suggested tools

| Tool | Action | Ask the user first |
|---|---|---|
| `browser_status` | `status`, plus whether the socket is connected | no |
| `browser_search` | `search` | no |
| `browser_open` | `open` | no |
| `browser_read` | `read` | no |
| `browser_elements` | `elements` | no |
| `browser_act` | `act` | **yes** |
| `browser_extract` | `extract` | no |
| `browser_run_js` | `run_js` | **yes** |
| `browser_snapshot` | `snapshot` | no |

## 6. What the plugin has to do

1. Listen on `127.0.0.1` only, on the port set in the add-on.
2. Turn down a connection whose `Origin` is not `moz-extension://…` or `chrome-extension://…`.
3. Read the hello, compare the token, and answer `welcome`, or `rejected` and close with 4401.
4. Keep one add-on connection. A second browser that connects can be turned down with `rejected` and a `message`.
5. Give every request an id, wait for its response, and give up after its own timeout.
6. Send `cancel` when the tool call is aborted.
7. Fail every waiting request the moment the socket closes.
8. Keep the token out of logs.

## 7. Limits

- What a page says is text from the web. It can be written to talk a model into things, and in this mode nothing stands between that and a click except OpenCode's own question. Use a browser profile without sign-ins.
- The token is sent to whatever listens on the port. A program on the same computer that takes the port before OpenCode does would receive it.
- Pages inside pages (frames) cannot be reached: their elements are not listed and not clicked.
- `run_js` sees what the page sees, including what the page keeps about the user. The add-on has no action that reads cookies or saved passwords.
