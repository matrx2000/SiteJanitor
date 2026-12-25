"""
Reading a page with a headless browser and pulling the rows out of it.

The extraction itself is not written here. `extractor.js` is built from the
add-on's own code (addon/src/lib), so the server finds exactly the rows the
add-on showed you: same selector handling, same filters, same duplicate rules.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from playwright.sync_api import Error as BrowserError
from playwright.sync_api import TimeoutError as BrowserTimeout

from .models import Api
from .services import resolve_url

EXTRACTOR = (Path(__file__).parent / "extractor.js").read_text(encoding="utf-8")

PAGE_LOAD_MS = 30_000
SETTLE_MS = 8_000
SCROLL_WAIT_MS = 4_000

# Is this element a "next" link we can still use?
NEXT_STATE = """el => ({
  href: el.localName === 'a' && el.href ? String(el.href) : '',
  disabled: el.disabled === true
    || el.getAttribute('aria-disabled') === 'true'
    || /(^|[\\s_-])disabled($|[\\s_-])/.test(el.getAttribute('class') || ''),
  visible: el.getClientRects().length > 0,
})"""


class CrawlError(Exception):
    """The crawl failed. The message is shown in the console and the output."""


class NothingMatched(CrawlError):
    """The page loaded, but the selector found nothing on it."""


class SignedOut(CrawlError):
    """The site wants us to sign in (again) before it shows the page."""


@dataclass
class Crawl:
    rows: list[dict]
    pages: int


def crawl(context, api: Api, url: str | None = None, signed_out=None) -> Crawl:
    """
    Run one API in the given browser context and return its rows.

    `url` is the address to read (default: the API's own, with the default
    value for every changing part). `signed_out`, if given, is called with the
    loaded page and says whether the site is asking us to sign in.
    """
    recipe = {
        "selector": api.selector,
        "fields": api.extra_fields or [],
        "filter": {"keep": api.keep, "drop": api.drop, "regex": api.regex, "dedupe": api.dedupe},
    }
    page = context.new_page()
    try:
        return _crawl(page, api, recipe, url or resolve_url(api), signed_out)
    except BrowserTimeout as error:
        raise CrawlError("The page took too long to load.") from error
    except BrowserError as error:
        raise CrawlError(f"The browser could not read the page: {_first_line(error)}") from error
    finally:
        page.close()


def _crawl(page, api: Api, recipe: dict, url: str, signed_out) -> Crawl:
    _open(page, url)
    if signed_out is not None:
        _settle(page, api.selector)
        if signed_out(page):
            raise SignedOut("The site asks to sign in before it shows this page.")

    rows: list[dict] = []
    seen: set[str] = set()
    matched_anything = False
    pages = 0

    for number in range(1, max(api.page_limit, 1) + 1):
        _settle(page, api.selector)
        if api.paging == Api.Paging.SCROLL:
            pages = _scroll_to_load(page, api.page_limit)
        else:
            pages = number

        found = _extract(page, recipe)
        matched_anything = matched_anything or found["matched"] > 0
        fresh = [row for row in found["rows"] if not (api.dedupe and row["key"] in seen)]
        seen.update(row["key"] for row in fresh)
        rows.extend(fresh)

        if api.paging != Api.Paging.NEXT or number >= api.page_limit:
            break
        if number > 1 and not fresh:
            break  # the "next" link is not leading anywhere new
        if not _go_next(page, api.next_selector):
            break

    if not matched_anything:
        raise NothingMatched("Nothing on the page matched the selector. The site's layout may have changed.")

    for row in rows:
        row.pop("key", None)
    return Crawl(rows=rows, pages=pages)


def _open(page, url: str) -> None:
    response = page.goto(url, wait_until="domcontentloaded", timeout=PAGE_LOAD_MS)
    if response is not None and response.status >= 400:
        raise CrawlError(f"The site answered with error {response.status}.")


def _settle(page, selector: str) -> None:
    """Give scripts on the page a fair chance to render the items."""
    try:
        page.wait_for_load_state("networkidle", timeout=SETTLE_MS)
    except BrowserTimeout:
        pass  # some pages never go quiet; carry on with what is there
    try:
        # Plain browser CSS (not the browser library's own selector dialect),
        # so a selector means here exactly what it meant in the add-on.
        page.wait_for_function("s => document.querySelector(s) !== null", arg=selector, timeout=SETTLE_MS)
    except BrowserTimeout:
        pass  # reported as "nothing matched" by the caller if it stays empty
    except BrowserError as error:
        raise _readable(error) from error


def _extract(page, recipe: dict) -> dict:
    try:
        page.evaluate(EXTRACTOR)
        return page.evaluate("recipe => globalThis.__siteJanitorExtract(recipe)", recipe)
    except BrowserError as error:
        raise _readable(error) from error


def _go_next(page, selector: str) -> bool:
    """Move to the next page. False when there is no (usable) next link."""
    try:
        link = page.evaluate_handle("s => document.querySelector(s)", selector).as_element()
    except BrowserError as error:
        raise _readable(error) from error
    if link is None:
        return False
    state = link.evaluate(NEXT_STATE)
    if state["disabled"] or not state["visible"]:
        return False

    here = page.url.split("#")[0]
    href = state["href"]
    if href.startswith(("http://", "https://")) and href.split("#")[0] != here:
        _open(page, href)
    else:
        link.click()
        try:
            page.wait_for_load_state("domcontentloaded", timeout=SETTLE_MS)
        except BrowserTimeout:
            pass
        page.wait_for_timeout(600)
    return True


def _scroll_to_load(page, limit: int) -> int:
    """Scroll to the bottom until nothing more loads, or the limit is reached."""
    screens = 1
    while screens < limit:
        height = page.evaluate("document.documentElement.scrollHeight")
        page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
        try:
            page.wait_for_function(
                "before => document.documentElement.scrollHeight > before", arg=height, timeout=SCROLL_WAIT_MS
            )
        except BrowserTimeout:
            break
        screens += 1
        page.wait_for_timeout(300)
    return screens


def _readable(error: BrowserError) -> Exception:
    """Turn a selector or pattern mistake into a message a person can act on."""
    text = str(error)
    if "not a valid selector" in text or "SyntaxError" in text:
        return CrawlError("The selector or a filter pattern is not valid.")
    return error


def _first_line(error: Exception) -> str:
    return (str(error).strip().splitlines() or ["unknown error"])[0][:200]
