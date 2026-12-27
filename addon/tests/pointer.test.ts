import { beforeEach, describe, expect, it } from 'vitest';
import { type AgentDeps, type AgentEvent, newMemory, runTurn, shotsKept } from '../src/lib/agent';
import { cleanHtml, DEFAULT_CLEAN, OWN_UI } from '../src/lib/clean';
import { filesIn } from '../src/lib/compaction';
import { dropShots, toWire, type Turn } from '../src/lib/conversation';
import { type ChatRequest, LlmError, type Reply, type WireMessage } from '../src/lib/llm';
import {
  type Aim,
  aim,
  clickables,
  cursorStyle,
  describeElement,
  glideTime,
  hover,
  isKey,
  makeCursor,
  press,
  pressKey,
  scrollPage,
  typeInto,
  viewMoved,
} from '../src/lib/pointer';
import { placeText, POINTER_TOOLS, REPEATABLE, shotSide } from '../src/lib/pointer-tools';
import { panelState, runTool, TOOLS } from '../src/lib/tools';
import { consent, resetConsent, SHOP, SHOT_SCALE, testEyes, testPanel } from './panel';

/**
 * A page with places: the shop, and under it a search form, a newsletter box
 * and a few things that are in the way. Boxes are left,top,width,height in a
 * window of 1000 × 600.
 */
const PAGE = `
  <header><nav>
    <a class="home" href="/" data-box="20,10,60,20">Home</a>
    <a class="about" href="/about" data-box="100,10,60,20">About</a>
  </nav></header>
  <form class="search" action="/search" data-box="300,5,400,30">
    <input type="search" name="q" placeholder="Search the shop" data-box="300,5,300,30">
    <button class="go" data-box="610,5,80,30"><span class="icon" data-box="620,10,20,20"></span>Go</button>
  </form>
  <ul class="shop" data-box="20,60,900,300">
    <li class="product" data-box="20,60,900,60">
      <a class="name" href="/p/tent" data-box="30,70,200,20">Trail Tent</a>
      <span class="price" data-box="700,70,100,20">EUR 129,90</span>
    </li>
    <li class="product" data-box="20,130,900,60">
      <a class="name" href="/p/stove" data-box="30,140,200,20">Camp Stove</a>
      <button class="more" data-box="700,140,100,30">More</button>
    </li>
  </ul>
  <label class="news" data-box="20,400,300,24"><input type="checkbox" name="news" data-box="20,400,24,24"> Send me news</label>
  <select name="sort" data-box="400,400,160,30"><option value="">Sort by</option><option value="price">Price, low to high</option><option value="new">Newest</option></select>
  <input type="password" name="pass" data-box="600,400,160,30">
  <button class="off" disabled data-box="800,400,80,30">Sold out</button>
  <a class="far" href="/terms" data-box="20,900,100,20">Terms</a>
  <div class="menu" hidden><a class="deep" href="/deep">Deep link</a></div>
  <a class="banner-link" href="/sale" data-box="400,500,200,40">Sale</a>
  <div class="overlay" data-box="380,490,240,60">Cookies!</div>
`;

const $ = (selector: string) => document.querySelector(selector)!;
const eyes = () => testEyes(document);
const aimed = (selector: string) => aim(document, eyes(), { selector }) as Aim;

/** The events an element hears, in order. */
function listen(el: Element, names: string[]): string[] {
  const heard: string[] = [];
  names.forEach((name) => el.addEventListener(name, (event) => heard.push(`${name}@${(event as MouseEvent).clientX ?? ''},${(event as MouseEvent).clientY ?? ''}`)));
  return heard;
}

beforeEach(() => {
  document.body.innerHTML = PAGE;
  resetConsent();
});

describe('saying what an element is', () => {
  it('names links, buttons and fields by what a person would call them', () => {
    expect(describeElement($('a.name'))).toBe('<a.name> "Trail Tent"');
    expect(describeElement($('input[name="q"]'))).toBe('<input type="search" name="q"> "Search the shop"');
    expect(describeElement($('button.go'))).toBe('<button.go> "Go"');
  });

  it('never tells what was typed into a field', () => {
    ($('input[name="pass"]') as HTMLInputElement).value = 'hunter2';
    ($('input[name="q"]') as HTMLInputElement).value = 'my secret search';
    expect(describeElement($('input[name="pass"]'))).not.toContain('hunter2');
    expect(describeElement($('input[name="q"]'))).not.toContain('secret');
  });
});

describe('aiming', () => {
  it('points at the middle of what a selector matches', () => {
    const found = aimed('a.about');
    expect(found.point).toEqual({ x: 130, y: 20 });
    expect(found.report).toMatchObject({ what: '<a.about> "About"', x: 130, y: 20 });
    expect(found.report.link).toMatch(/\/about$/);
    expect(found.report.plain).toBeUndefined();
  });

  it('takes the first match that is shown, or the one that is numbered', () => {
    expect(aimed('a.name').report).toMatchObject({ what: '<a.name> "Trail Tent"', count: 2 });
    expect((aim(document, eyes(), { selector: 'a.name', number: 2 }) as Aim).report.what).toBe('<a.name> "Camp Stove"');
    expect(aim(document, eyes(), { selector: 'a.name', number: 5 })).toEqual({ error: 'none', detail: '2' });
  });

  it('says why a selector cannot be pointed at', () => {
    expect(aim(document, eyes(), { selector: 'a[' })).toEqual({ error: 'bad-selector' });
    expect(aim(document, eyes(), { selector: '.nowhere' })).toEqual({ error: 'none' });
    expect(aim(document, eyes(), { selector: 'a.deep' })).toEqual({ error: 'hidden', detail: '1' });
  });

  it('sends the events to the innermost element, and names the button it belongs to', () => {
    const found = aim(document, eyes(), { x: 630, y: 20 }) as Aim;
    expect(found.target).toBe($('button.go .icon'));
    expect(found.actor).toBe($('button.go'));
    expect(found.report.what).toBe('<button.go> "Go"');
  });

  it('says so when something lies over the element', () => {
    expect(aimed('a.banner-link').report.covered).toBe('<div.overlay> "Cookies!"');
    expect(aimed('a.home').report.covered).toBeUndefined();
  });

  it('names a label by its field, and knows what kind of field it is', () => {
    expect(aimed('label.news').report).toMatchObject({ field: 'tick' });
    expect(aimed('input[name="pass"]').report.field).toBe('password');
    expect(aimed('select').report.field).toBe('choice');
    expect(aimed('input[name="q"]').report.field).toBe('text');
  });

  it('tells a plain element from one made to be clicked', () => {
    expect(aimed('.price').report.plain).toBe(true);
    expect(aimed('button.off').report.disabled).toBe(true);
  });

  it('turns down a point outside the window, on nothing, or on a page that has moved', () => {
    expect(aim(document, eyes(), { x: 1200, y: 20 })).toMatchObject({ error: 'outside' });
    expect(aim(document, eyes(), { x: 990, y: 590 })).toEqual({ error: 'nothing' });
    const then = eyes().view();
    expect(aim(document, eyes(), { x: 130, y: 20, seen: then })).toMatchObject({ report: { what: '<a.about> "About"' } });
    expect(aim(document, eyes(), { x: 130, y: 20, seen: { ...then, scrollY: 400 } })).toEqual({ error: 'moved' });
    expect(viewMoved(then, { ...then, scrollY: 1 })).toBe(false);
    expect(viewMoved(then, { ...then, width: 800 })).toBe(true);
  });

  it("does not point at SiteJanitor's own parts", () => {
    const own = document.createElement('div');
    own.setAttribute(OWN_UI, '');
    own.setAttribute('data-box', '900,500,50,50');
    own.className = 'own';
    document.body.append(own);
    expect(aim(document, eyes(), { x: 910, y: 510 })).toEqual({ error: 'nothing' });
    expect(aim(document, eyes(), { selector: '.own' })).toEqual({ error: 'none' });
  });
});

describe('what can be clicked', () => {
  it('lists what is in the window, in reading order, with its place', () => {
    const { list, more } = clickables(document, eyes(), 40);
    expect(more).toBe(0);
    expect(list.map((one) => one.what)).toEqual([
      '<a.home> "Home"',
      '<a.about> "About"',
      '<input type="search" name="q"> "Search the shop"',
      '<button.go> "Go"',
      '<a.name> "Trail Tent"',
      '<a.name> "Camp Stove"',
      '<button.more> "More"',
      '<input type="checkbox" name="news"> "Send me news"',
      '<select> "sort"',
      '<input type="password" name="pass"> "pass"',
    ]);
    expect(list[0]).toMatchObject({ x: 50, y: 20 });
  });

  it('leaves out what is hidden, switched off, covered or below the window', () => {
    const whats = clickables(document, eyes(), 40).list.map((one) => one.what).join('\n');
    expect(whats).not.toContain('Deep link');
    expect(whats).not.toContain('Sold out');
    expect(whats).not.toContain('Sale');
    expect(whats).not.toContain('Terms');
  });

  it('says how many more there are than it lists', () => {
    expect(clickables(document, eyes(), 3)).toMatchObject({ list: { length: 3 }, more: 7 });
  });
});

describe('the mouse', () => {
  it('tells the page it came over an element and left the one before', () => {
    const left = listen($('a.home'), ['mouseout', 'mouseleave']);
    const entered = listen($('a.about'), ['pointerover', 'mouseover', 'mouseenter', 'mousemove']);
    hover($('a.about'), $('a.home'), { x: 130, y: 20 });
    expect(left).toEqual(['mouseout@130,20', 'mouseleave@130,20']);
    expect(entered).toEqual(['pointerover@130,20', 'mouseover@130,20', 'mouseenter@130,20', 'mousemove@130,20']);
  });

  it('clicks as a mouse does: down, up, click, where it points', () => {
    const heard = listen($('button.more'), ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);
    expect(press(aimed('button.more'))).toEqual({});
    expect(heard).toEqual(['pointerdown@750,155', 'mousedown@750,155', 'pointerup@750,155', 'mouseup@750,155', 'click@750,155']);
  });

  it('lets the page hear a click on the inside of a button', () => {
    let clicked = 0;
    $('button.go').addEventListener('click', (event) => {
      event.preventDefault();
      clicked++;
    });
    press(aim(document, eyes(), { x: 630, y: 20 }) as Aim);
    expect(clicked).toBe(1);
  });

  it('clicks twice for a double click', () => {
    const heard = listen($('button.more'), ['click', 'dblclick']);
    press(aimed('button.more'), true);
    expect(heard.map((line) => line.split('@')[0])).toEqual(['click', 'click', 'dblclick']);
  });

  it('ticks a box, also through its label', () => {
    expect(press(aimed('input[name="news"]'))).toEqual({ ticked: true });
    expect(($('input[name="news"]') as HTMLInputElement).checked).toBe(true);
    expect(press(aimed('input[name="news"]'))).toEqual({ ticked: false });
  });

  it('puts the text cursor into a field that is clicked', () => {
    expect(press(aimed('input[name="q"]'))).toEqual({ focused: true });
    expect(document.activeElement).toBe($('input[name="q"]'));
  });

  it('sends nothing to what is switched off, and says that a list does not open', () => {
    const heard = listen($('button.off'), ['mousedown', 'click']);
    expect(press(aimed('button.off'))).toEqual({ disabled: true });
    expect(heard).toEqual([]);
    expect(press(aimed('select'))).toEqual({ list: true });
  });
});

describe('the keyboard', () => {
  it('types into a field, replacing what it held, and tells the page', () => {
    const field = $('input[name="q"]') as HTMLInputElement;
    field.value = 'old';
    const heard = listen(field, ['keydown', 'input', 'change', 'keyup']).map((line) => line.split('@')[0]);
    const typed = typeInto(document, field, 'tents');
    expect(typed).toEqual({ what: '<input type="search" name="q"> "Search the shop"', value: 'tents' });
    expect(field.value).toBe('tents');
    expect(document.activeElement).toBe(field);
    expect(heard.length).toBe(0); // read before the events came: the list is filled by now
    expect(typeInto(document, field, ' for two', true)).toMatchObject({ value: 'tents for two' });
  });

  it('tells the page about every change', () => {
    const field = $('input[name="q"]');
    const heard = listen(field, ['keydown', 'input', 'change', 'keyup']);
    typeInto(document, field, 'x');
    expect(heard.map((line) => line.split('@')[0])).toEqual(['keydown', 'input', 'change', 'keyup']);
  });

  it('types where the text cursor is when no field is given', () => {
    ($('input[name="q"]') as HTMLInputElement).focus();
    expect(typeInto(document, null, 'stove')).toMatchObject({ value: 'stove' });
    ($('input[name="q"]') as HTMLInputElement).blur();
    expect(typeInto(document, null, 'stove')).toEqual({ error: 'no-field' });
  });

  it('chooses an option of a drop-down list by its text', () => {
    const list = $('select') as HTMLSelectElement;
    const heard = listen(list, ['change']);
    expect(typeInto(document, list, 'newest')).toMatchObject({ chose: 'Newest' });
    expect(list.value).toBe('new');
    expect(typeInto(document, list, 'price')).toMatchObject({ chose: 'Price, low to high' });
    expect(heard).toHaveLength(2);
    expect(typeInto(document, list, 'cheapest')).toMatchObject({ error: 'no-option', detail: '"Sort by", "Price, low to high", "Newest"' });
  });

  it('never types a password', () => {
    const field = $('input[name="pass"]') as HTMLInputElement;
    expect(typeInto(document, field, 'hunter2')).toMatchObject({ error: 'password' });
    expect(field.value).toBe('');
    field.focus();
    expect(typeInto(document, null, 'hunter2')).toMatchObject({ error: 'password' });
    expect(field.value).toBe('');
  });

  it('does not type into what takes no text', () => {
    expect(typeInto(document, $('input[name="news"]'), 'yes')).toMatchObject({ error: 'not-typed' });
    expect(typeInto(document, $('.price'), 'yes')).toMatchObject({ error: 'no-field' });
    ($('input[name="q"]') as HTMLInputElement).readOnly = true;
    expect(typeInto(document, $('input[name="q"]'), 'yes')).toMatchObject({ error: 'locked' });
  });

  it('knows the keys by more than one name', () => {
    expect(['Enter', 'return', 'ESC', 'Page Down', 'arrow-up', ' '].map(isKey)).toEqual([true, true, true, true, true, true]);
    expect(isKey('F5')).toBe(false);
    expect(pressKey(document, eyes(), 'F5')).toEqual({ error: 'unknown-key' });
  });

  it('sends the form when Enter is pressed in one of its fields', () => {
    let sent = 0;
    $('form.search').addEventListener('submit', (event) => {
      event.preventDefault();
      sent++;
    });
    ($('input[name="q"]') as HTMLInputElement).focus();
    const heard = listen($('input[name="q"]'), ['keydown', 'keyup']);
    expect(pressKey(document, eyes(), 'Enter')).toEqual({ key: 'Enter', on: '<input type="search" name="q"> "Search the shop"', effect: 'submit' });
    expect(sent).toBe(1);
    expect(heard).toHaveLength(2);
  });

  it('leaves a key alone that the page took for itself', () => {
    let sent = 0;
    $('form.search').addEventListener('submit', (event) => {
      event.preventDefault();
      sent++;
    });
    const field = $('input[name="q"]') as HTMLInputElement;
    field.addEventListener('keydown', (event) => event.preventDefault());
    field.focus();
    expect(pressKey(document, eyes(), 'Enter')).toMatchObject({ effect: 'none' });
    expect(sent).toBe(0);
  });

  it('presses the button that has the focus, and moves on with Tab', () => {
    let clicked = 0;
    $('button.more').addEventListener('click', () => clicked++);
    ($('button.more') as HTMLElement).focus();
    expect(pressKey(document, eyes(), 'Enter')).toMatchObject({ effect: 'click' });
    expect(pressKey(document, eyes(), 'Space')).toMatchObject({ effect: 'click' });
    expect(clicked).toBe(2);
    expect(pressKey(document, eyes(), 'Tab')).toMatchObject({ effect: 'focus', now: '<input type="checkbox" name="news"> "Send me news"' });
    expect(document.activeElement).toBe($('input[name="news"]'));
  });

  it('steps through a drop-down list with the arrows', () => {
    const list = $('select') as HTMLSelectElement;
    list.focus();
    expect(pressKey(document, eyes(), 'ArrowDown')).toMatchObject({ effect: 'option', now: 'Price, low to high' });
    expect(list.value).toBe('price');
  });
});

describe('scrolling', () => {
  /** A part of the page with a scroll bar of its own, for a browser that lays nothing out. */
  function scroller(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'pane';
    el.setAttribute('style', 'overflow-y: auto');
    el.setAttribute('data-box', '0,0,500,300');
    let top = 0;
    Object.defineProperties(el, {
      scrollHeight: { value: 1000 },
      clientHeight: { value: 200 },
      scrollWidth: { value: 500 },
      clientWidth: { value: 500 },
      scrollTop: { get: () => top },
      scrollBy: { value: (by: { top?: number }) => void (top = Math.max(0, Math.min(800, top + (by.top ?? 0)))) },
    });
    const inside = document.createElement('p');
    el.append(inside);
    document.body.append(el);
    return el;
  }

  it('scrolls the part of the page the cursor is over, when it has a scroll bar of its own', () => {
    const pane = scroller();
    const down = scrollPage(document, eyes(), 'down', 1, pane.firstElementChild);
    expect(down).toMatchObject({ moved: 170, inner: { what: '<div.pane>', top: 170, height: 1000, shows: 200 } });
    expect(scrollPage(document, eyes(), 'bottom', 1, pane.firstElementChild)).toMatchObject({ moved: 630, inner: { top: 800 } });
    expect(scrollPage(document, eyes(), 'top', 1, pane.firstElementChild)).toMatchObject({ moved: 800, inner: { top: 0 } });
  });

  it('says where the window stands on the page', () => {
    const view = { width: 1000, height: 600, scrollX: 0, scrollY: 0, pageWidth: 1000, pageHeight: 2400 };
    expect(placeText(view)).toBe("The window shows 0 to 600 of the page's 2400 pixels from the top (its top)");
    expect(placeText({ ...view, scrollY: 900 })).toContain('900 to 1500 of the page\'s 2400 pixels from the top (50% of the way down)');
    expect(placeText({ ...view, scrollY: 1800 })).toContain('(its end)');
    expect(placeText({ ...view, pageHeight: 600 })).toContain('(all of it)');
  });
});

describe('the cursor the user sees', () => {
  it('is a picture over the page that takes no clicks and is in no export', () => {
    const cursor = makeCursor(document);
    cursor.style.cssText = cursorStyle({ x: 200, y: 100 }, 400);
    document.body.append(cursor);
    expect(cursor.hasAttribute(OWN_UI)).toBe(true);
    expect(cursor.style.pointerEvents).toBe('none');
    expect(cursor.style.position).toBe('fixed');
    // A polygon: the shape of a path would be wiped by "all: initial" in a real browser.
    expect(cursor.querySelector('polygon')?.getAttribute('points')).toBeTruthy();
    expect(cursor.querySelector('path')).toBeNull();
    // "all: initial" on the drawing would make it take the mouse again, and lie over what it points at.
    for (const part of cursor.querySelectorAll('svg, polygon')) expect(part.getAttribute('style')).toMatch(/all: initial;.*pointer-events: none;/);
    expect(cleanHtml(document, DEFAULT_CLEAN)).not.toContain('<svg');
  });

  it('travels to where it points instead of jumping: further takes longer', () => {
    const style = cursorStyle({ x: 200, y: 100 }, 400);
    // Its tip, not its corner, is on the point.
    expect(style).toContain('translate(195px, 97px)');
    expect(style).toContain('transition: transform 400ms');
    const near = glideTime({ x: 0, y: 0 }, { x: 30, y: 0 });
    const far = glideTime({ x: 0, y: 0 }, { x: 600, y: 300 });
    expect(near).toBeGreaterThanOrEqual(350);
    expect(far).toBeGreaterThan(near);
    expect(far).toBeLessThanOrEqual(1100);
    expect(glideTime({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
  });
});

// ── The tools ──────────────────────────────────────────────────────────────

describe("the assistant's mouse tools", () => {
  it('are offered with the others', () => {
    const names = TOOLS.map((tool) => tool.name);
    for (const tool of POINTER_TOOLS) expect(names).toContain(tool.name);
    expect(POINTER_TOOLS.map((tool) => tool.name)).toEqual(['take_screenshot', 'point_at', 'click', 'type_text', 'press_key', 'scroll_page', 'go_back']);
  });

  it('takes a screenshot with the places of what can be clicked, in its own pixels', async () => {
    const done = await runTool(testPanel(), 'take_screenshot', {});
    expect(done.failed).toBe(false);
    expect(done.files).toHaveLength(1);
    expect(done.text).toContain('500 × 300 pixels');
    expect(done.text).toContain('(25, 10) <a.home> "Home"');
    expect(done.text).toContain('(its top)');
    expect(done.text).toContain('Your cursor is not on the page yet');
  });

  it('gives a model without eyes no screenshot', async () => {
    consent.sees = false;
    const done = await runTool(testPanel(), 'take_screenshot', {});
    expect(done).toMatchObject({ failed: true, short: 'The model cannot look at pictures' });
    expect(done.files).toBeUndefined();
  });

  it('points at something without asking, and without changing the page', async () => {
    const before = document.body.innerHTML;
    const done = await runTool(testPanel(), 'point_at', { selector: 'a.name', number: 2 });
    expect(done.failed).toBe(false);
    expect(done.text).toContain('Your cursor is over <a.name> "Camp Stove"');
    expect(done.text).toContain('/p/stove');
    expect(consent.acts).toEqual([]);
    expect(document.body.innerHTML).toBe(before);
  });

  it('asks before it clicks, and does nothing when the user says no', async () => {
    let clicked = 0;
    $('button.more').addEventListener('click', () => clicked++);
    consent.allow = false;
    const done = await runTool(testPanel(), 'click', { selector: 'button.more' });
    expect(done).toMatchObject({ failed: true, short: 'Not allowed by you' });
    expect(consent.acts).toEqual(['click <button.more> "More"']);
    expect(clicked).toBe(0);
  });

  it('clicks, and says what the page did', async () => {
    $('button.more').addEventListener('click', () => $('li.product').insertAdjacentHTML('beforeend', '<p class="details">Sleeps two</p>'));
    const done = await runTool(testPanel(), 'click', { selector: 'button.more' });
    expect(done).toMatchObject({ failed: false, short: 'Clicked <button.more> "More"' });
    expect(done.missed).toBeUndefined();
    expect(done.text).toContain('The page changed.');
  });

  it('says so when a click changed nothing', async () => {
    const done = await runTool(testPanel(), 'click', { selector: '.price' });
    expect(done.missed).toBe(true);
    expect(done.text).toContain('Nothing on the page changed');
    expect(done.text).toContain('this is no link or button');
  });

  it('clicks a place in the screenshot, counted in the picture', async () => {
    const panel = testPanel();
    await runTool(panel, 'take_screenshot', {});
    // The tick box is at 20,400 in the window, 24 wide: its middle is (32, 412), which is (16, 206) in the picture.
    const done = await runTool(panel, 'click', { x: 32 * SHOT_SCALE, y: 412 * SHOT_SCALE });
    expect(done.failed).toBe(false);
    expect(done.text).toContain('Clicked <input type="checkbox" name="news"> "Send me news" at (16, 206).');
    expect(done.text).toContain('It is ticked now.');
    expect(($('input[name="news"]') as HTMLInputElement).checked).toBe(true);
  });

  it('wants a screenshot for places in one, and a new one once the page has moved', async () => {
    const panel = testPanel();
    expect(await runTool(panel, 'click', { x: 16, y: 206 })).toMatchObject({ failed: true, short: 'No screenshot yet' });
    await runTool(panel, 'take_screenshot', {});
    expect((await runTool(panel, 'scroll_page', { direction: 'down' })).failed).toBe(false);
    expect(await runTool(panel, 'click', { x: 16, y: 206 })).toMatchObject({ failed: true, short: 'The page has moved' });
    expect(await runTool(panel, 'click', { x: 900, y: 20 })).toMatchObject({ failed: true });
    expect(consent.acts).toEqual([]);
    expect(await runTool(panel, 'click', {})).toMatchObject({ failed: true, short: 'No place given' });
  });

  it('says what is wrong with a place', async () => {
    const panel = testPanel();
    expect(await runTool(panel, 'click', { selector: '.nowhere' })).toMatchObject({ failed: true, short: 'Nothing matches' });
    expect(await runTool(panel, 'click', { selector: 'a.deep' })).toMatchObject({ failed: true, short: 'It is not shown' });
    expect(await runTool(panel, 'point_at', { selector: 'a[' })).toMatchObject({ failed: true, short: 'Not a valid selector' });
    expect(await runTool(panel, 'click', { selector: 'button.off' })).toMatchObject({ failed: true, short: 'It is switched off' });
  });

  it('types into a field and sends it with Enter', async () => {
    let sent = '';
    $('form.search').addEventListener('submit', (event) => {
      event.preventDefault();
      sent = ($('input[name="q"]') as HTMLInputElement).value;
    });
    const done = await runTool(testPanel(), 'type_text', { selector: 'input[name="q"]', text: 'tent for two', enter: true });
    expect(done).toMatchObject({ failed: false, short: 'Typed “tent for two”' });
    expect(done.text).toContain('It now holds "tent for two".');
    expect(done.text).toContain('Pressed Enter, which sent the form');
    expect(sent).toBe('tent for two');
    expect(consent.acts).toEqual(['type "tent for two" into <input type="search" name="q"> "Search the shop", and press Enter']);
  });

  it('chooses from a drop-down list', async () => {
    const done = await runTool(testPanel(), 'type_text', { selector: 'select', text: 'Newest' });
    expect(done.text).toContain('Chose the option "Newest"');
    expect(await runTool(testPanel(), 'type_text', { selector: 'select', text: 'Oldest' })).toMatchObject({ failed: true, short: 'No such option' });
  });

  it('refuses a password field before it even asks', async () => {
    const done = await runTool(testPanel(), 'type_text', { selector: 'input[name="pass"]', text: 'hunter2' });
    expect(done).toMatchObject({ failed: true, short: 'Passwords are not typed' });
    expect(consent.acts).toEqual([]);
    expect(($('input[name="pass"]') as HTMLInputElement).value).toBe('');
  });

  it('presses keys it knows, after asking', async () => {
    expect(await runTool(testPanel(), 'press_key', { key: 'F5' })).toMatchObject({ failed: true, short: 'No such key' });
    expect(consent.acts).toEqual([]);
    const done = await runTool(testPanel(), 'press_key', { key: 'Escape' });
    expect(done).toMatchObject({ failed: false, short: 'Pressed Escape' });
    expect(consent.acts).toEqual(['press the Escape key']);
  });

  it('scrolls, says where the window stands, and notices the end', async () => {
    const panel = testPanel();
    const down = await runTool(panel, 'scroll_page', { direction: 'down' });
    expect(down.text).toContain('Scrolled down by 510 pixels.');
    expect(down.text).toContain("510 to 1110 of the page's 2400 pixels");
    const end = await runTool(panel, 'scroll_page', { direction: 'bottom' });
    expect(end.text).toContain('(its end)');
    expect(await runTool(panel, 'scroll_page', { direction: 'down' })).toMatchObject({ failed: false, missed: true, short: 'The page did not move' });
    expect(await runTool(panel, 'scroll_page', { direction: 'sideways' })).toMatchObject({ failed: true });
    expect(consent.acts).toEqual([]);
  });

  it('may be used twice in a row where that makes sense', () => {
    expect([...REPEATABLE].sort()).toEqual(['click', 'go_back', 'press_key', 'scroll_page', 'take_screenshot']);
  });

  it('makes screenshots smaller for a model with little room', () => {
    expect([shotSide(8192), shotSide(16384), shotSide(65536)]).toEqual([768, 1024, 1280]);
    expect([shotsKept(8192), shotsKept(32768)]).toEqual([1, 2]);
  });
});

// ── Pictures in the conversation ───────────────────────────────────────────

const picture = (data = 'AAAA') => ({ kind: 'image' as const, name: 'screenshot.jpg', mime: 'image/jpeg', data, tokens: 400 });
const textOf = (message: WireMessage): string =>
  typeof message.content === 'string' ? message.content : message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
const picturesIn = (messages: WireMessage[]) =>
  messages.flatMap((message) => (typeof message.content === 'string' ? [] : message.content.filter((part) => part.type === 'image_url')));

describe('a screenshot in the conversation', () => {
  const calls = (...names: string[]): Turn => ({ role: 'assistant', text: '', calls: names.map((name, at) => ({ id: `c${at + 1}`, name, arguments: '{}' })) });

  it('follows the results of its step as a message of its own', () => {
    const history: Turn[] = [
      { role: 'user', text: 'what is on the page?' },
      calls('take_screenshot', 'page_overview'),
      { role: 'tool', id: 'c1', name: 'take_screenshot', text: 'A screenshot is attached', files: [picture()] },
      { role: 'tool', id: 'c2', name: 'page_overview', text: 'Page: Tents' },
      { role: 'assistant', text: 'A shop.', calls: [] },
    ];
    const wire = toWire(history, { system: 'SYS', textTools: false });
    // Both results stay together, right after the call: then the picture.
    expect(wire.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'tool', 'tool', 'user', 'assistant']);
    expect(textOf(wire[5]!)).toContain('The picture that came with the result of take_screenshot');
    expect(wire[5]!.content).toContainEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } });
  });

  it('follows the last result too, when the model has not answered yet', () => {
    const wire = toWire(
      [{ role: 'user', text: 'look' }, calls('take_screenshot'), { role: 'tool', id: 'c1', name: 'take_screenshot', text: 'attached', files: [picture()] }],
      { system: 'SYS', textTools: false },
    );
    expect(wire.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'tool', 'user']);
    expect(picturesIn(wire)).toHaveLength(1);
  });

  it('comes with the result itself for a model that is told about tools in words', () => {
    const wire = toWire(
      [{ role: 'user', text: 'look' }, calls('take_screenshot'), { role: 'tool', id: 'c1', name: 'take_screenshot', text: 'attached', files: [picture()] }],
      { system: 'SYS', textTools: true },
    );
    expect(wire.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(textOf(wire[3]!)).toContain('<tool_result name="take_screenshot">');
    expect(picturesIn(wire)).toHaveLength(1);
  });

  it('counts towards the size of the conversation, and is replaced by a newer one', () => {
    const history: Turn[] = [
      { role: 'user', text: 'look' },
      { role: 'tool', id: 'c1', name: 'take_screenshot', text: 'first', files: [picture('ONE')] },
      { role: 'tool', id: 'c2', name: 'take_screenshot', text: 'second', files: [picture('TWO')] },
    ];
    expect(filesIn(history)).toBe(800);
    expect(dropShots(history, 1, 'No longer shown.')).toBe(1);
    expect(filesIn(history)).toBe(400);
    expect(history[1]).toEqual({ role: 'tool', id: 'c1', name: 'take_screenshot', text: 'first\n[No longer shown.]' });
    expect(history[2]).toMatchObject({ files: [{ data: 'TWO' }] });
  });
});

describe('a turn with the mouse', () => {
  const say = (text: string): Reply => ({ text, calls: [], cut: false });
  const use = (name: string, args: object, id = 'c1'): Reply => ({ text: '', calls: [{ id, name, arguments: JSON.stringify(args) }], cut: false });

  function setup(script: (Reply | LlmError)[]) {
    const panel = testPanel();
    const requests: ChatRequest[] = [];
    const events: AgentEvent[] = [];
    const deps: AgentDeps = {
      tools: TOOLS,
      repeatable: (name) => REPEATABLE.has(name),
      chat: async (request) => {
        requests.push(structuredClone(request));
        const next = script.shift();
        if (!next) throw new Error('The script ran out');
        if (next instanceof LlmError) throw next;
        return next;
      },
      run: (name, args, budget) => runTool(panel, name, args, budget),
      state: (budget) => panelState(panel, budget),
    };
    const memory = newMemory();
    const turn = (text: string, window = 8192) => runTurn(memory, text, deps, { window, autoCompact: false, onEvent: (event) => events.push(event) });
    return { memory, events, requests, turn };
  }

  it('shows the model the screenshot it asked for, and only the newest one', async () => {
    const { memory, requests, turn, events } = setup([
      use('take_screenshot', {}),
      use('scroll_page', { direction: 'down' }, 'c2'),
      use('take_screenshot', {}, 'c3'),
      say('There is a list of tents.'),
    ]);
    await turn('What does the page look like?');
    expect(picturesIn(requests[0]!.messages)).toHaveLength(0);
    expect(picturesIn(requests[1]!.messages)).toHaveLength(1);
    // After the second screenshot the first is gone: one picture, not two.
    expect(picturesIn(requests[3]!.messages)).toHaveLength(1);
    const results = memory.history.filter((turn) => turn.role === 'tool');
    expect(results[0]).toMatchObject({ name: 'take_screenshot' });
    expect(results[0]).not.toHaveProperty('files');
    expect(results[0]!.text).toContain('It is no longer shown: a newer one took its place.');
    expect(results[2]).toHaveProperty('files');
    const shown = events.filter((event) => event.type === 'result').map((event) => (event.type === 'result' ? (event.outcome.files?.length ?? 0) : 0));
    expect(shown).toEqual([1, 0, 1]);
  });

  it('keeps the one before as well when the model has room for it', async () => {
    const { requests, turn } = setup([use('take_screenshot', {}), use('scroll_page', { direction: 'down' }, 'c2'), use('take_screenshot', {}, 'c3'), say('Done.')]);
    await turn('Compare the top with what is below.', 65536);
    expect(picturesIn(requests[3]!.messages)).toHaveLength(2);
  });

  it('lets it scroll on and on, which would be a repeat for any other tool', async () => {
    const { memory, turn } = setup([use('scroll_page', { direction: 'down' }), use('scroll_page', { direction: 'down' }, 'c2'), use('get_rows', {}, 'c3'), use('get_rows', {}, 'c4'), say('Done.')]);
    await turn('Scroll down twice.');
    const results = memory.history.filter((turn) => turn.role === 'tool');
    expect(results[0]!.text).toContain('Scrolled down by 510 pixels');
    expect(results[1]!.text).toContain('Scrolled down by 510 pixels');
    expect(results[3]!.text).toContain('You just did exactly this');
  });

  it('carries on without pictures when the model turns out not to take them', async () => {
    const { memory, requests, turn, events } = setup([
      use('take_screenshot', {}),
      new LlmError('no-media', 'this model does not support images'),
      use('page_overview', {}, 'c2'),
      say('A shop with tents.'),
    ]);
    await turn('What is on the page?');
    expect(events.some((event) => event.type === 'no-pictures')).toBe(true);
    expect(picturesIn(requests[1]!.messages)).toHaveLength(1);
    expect(picturesIn(requests[2]!.messages)).toHaveLength(0);
    expect(memory.history.find((turn) => turn.role === 'tool')!.text).toContain('did not take it. Work without screenshots.');
    expect(memory.history.at(-1)).toMatchObject({ role: 'assistant', text: 'A shop with tents.' });
  });
});

describe('the shop page of the other tests', () => {
  it('still has no places of its own: every element gets a line', () => {
    document.body.innerHTML = SHOP;
    expect((aim(document, eyes(), { selector: '.cookie-banner button' }) as Aim).report.what).toBe('<button> "OK"');
  });
});
