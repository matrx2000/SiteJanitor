import { beforeEach, describe, expect, it } from 'vitest';
import { elementBook } from '../src/lib/element-ids';
import { changesText, namesChanges, watchChanges } from '../src/lib/page-changes';
import { findByText, present } from '../src/lib/page-find';
import { type Aim, aim, clickables, isKey, press, pressKey, reveal, scrollPage, typeInto } from '../src/lib/pointer';
import { POINTER_TOOLS } from '../src/lib/pointer-tools';
import { BROWSER_KEYS, holdsSecrets, PANEL_KEYS, readSettingsFile, type SettingsRead, settingsFile, settingsFileName, settingsToStore } from '../src/lib/settings-file';
import { type Clock, ease, scrollTime, scrollTrack } from '../src/lib/smooth-scroll';
import { runTool } from '../src/lib/tools';
import { resetConsent, testEyes, testPanel } from './panel';

const $ = (selector: string) => document.querySelector(selector)!;
const eyes = () => testEyes(document);

/** A clock for tests: time passes, and the page is drawn, only when the test says so. */
function testClock(hidden = false) {
  let now = 0;
  let frames: (() => void)[] = [];
  let timers: { at: number; run: () => void }[] = [];
  const due = () => {
    const ready = timers.filter((timer) => timer.at <= now);
    timers = timers.filter((timer) => timer.at > now);
    ready.forEach((timer) => timer.run());
  };
  const clock: Clock = {
    now: () => now,
    frame: (run) => void frames.push(run),
    later: (run, ms) => void timers.push({ at: now + ms, run }),
    hidden: () => hidden,
  };
  return {
    clock,
    /** Time passes and the page is drawn once. */
    draw(ms = 16) {
      now += ms;
      const waiting = frames;
      frames = [];
      waiting.forEach((run) => run());
      due();
    },
    /** Time passes, and the page is not drawn: its window is covered. */
    pass(ms: number) {
      now += ms;
      due();
    },
  };
}

/** A part of the page with a scroll bar of its own, for a browser that lays nothing out. */
function scroller(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'pane';
  el.setAttribute('style', 'overflow-y: auto');
  el.setAttribute('data-box', '0,0,500,300');
  let top = 0;
  const to = (value: number) => (top = Math.max(0, Math.min(800, value)));
  Object.defineProperties(el, {
    scrollHeight: { value: 1000 },
    clientHeight: { value: 200 },
    scrollWidth: { value: 500 },
    clientWidth: { value: 500 },
    scrollLeft: { get: () => 0 },
    scrollTop: { get: () => top },
    scrollBy: { value: (by: { top?: number }) => void to(top + (by.top ?? 0)) },
    scrollTo: { value: (at: { top?: number }) => void to(at.top ?? top) },
  });
  el.append(document.createElement('p'));
  document.body.append(el);
  return el;
}

beforeEach(() => {
  document.body.innerHTML = '';
  resetConsent();
});

describe('scrolling that the eye can follow', () => {
  it('takes longer for a longer way, within limits', () => {
    expect(scrollTime(0)).toBe(0);
    expect(scrollTime(40)).toBe(200);
    expect(scrollTime(510)).toBeGreaterThan(350);
    expect(scrollTime(510)).toBeLessThan(500);
    expect(scrollTime(50_000)).toBe(900);
    expect([ease(0), ease(0.5), ease(1)]).toEqual([0, 0.5, 1]);
    expect(ease(0.1)).toBeLessThan(0.1);
  });

  it('goes through a scroll again in small steps, and ends exactly where it was measured', async () => {
    const pane = scroller();
    const { clock, draw } = testClock();
    const track = scrollTrack(clock);
    const done = scrollPage(document, eyes(), 'down', 1, pane.firstElementChild, { pixels: 500, note: track.note });
    // Measured at once, on the page as it will stand.
    expect(done).toMatchObject({ moved: 500, inner: { top: 500 } });

    const going = track.glide();
    expect(going).not.toBeNull();
    // Taken back before anything was drawn.
    expect(pane.scrollTop).toBe(0);
    const seen: number[] = [];
    for (let frame = 0; frame < 60; frame++) {
      draw();
      seen.push(pane.scrollTop);
    }
    await going;
    expect(pane.scrollTop).toBe(500);
    expect(seen[0]).toBeLessThan(20);
    expect(new Set(seen).size).toBeGreaterThan(15);
    expect(seen.every((at, index) => index === 0 || at >= seen[index - 1]!)).toBe(true);
    // No step is a jump.
    expect(Math.max(...seen.map((at, index) => at - (seen[index - 1] ?? 0)))).toBeLessThan(60);
  });

  it('has nothing to do when nothing moved', () => {
    const pane = scroller();
    const track = scrollTrack(testClock().clock);
    track.note(pane);
    expect(track.glide()).toBeNull();
  });

  it('leaves the page where the scroll put it in a tab nobody is looking at', async () => {
    const pane = scroller();
    const track = scrollTrack(testClock(true).clock);
    track.note(pane);
    pane.scrollBy({ top: 300 });
    await track.glide();
    expect(pane.scrollTop).toBe(300);
  });

  it('ends where it should when the page is not drawn at all', async () => {
    const pane = scroller();
    const { clock, pass } = testClock();
    const track = scrollTrack(clock);
    track.note(pane);
    pane.scrollBy({ top: 300 });
    const going = track.glide()!;
    expect(pane.scrollTop).toBe(0);
    pass(2000);
    pass(200);
    await going;
    expect(pane.scrollTop).toBe(300);
  });

  it('scrolls by pixels when asked to, and tells who shows it what moves', () => {
    const pane = scroller();
    const noted: unknown[] = [];
    expect(scrollPage(document, eyes(), 'down', 1, pane.firstElementChild, { pixels: 120, note: (target) => void noted.push(target) })).toMatchObject({ moved: 120 });
    expect(scrollPage(document, eyes(), 'up', 3, pane.firstElementChild, { pixels: 20 })).toMatchObject({ moved: 20, inner: { top: 100 } });
    expect(noted).toEqual([pane]);
  });

  it('offers the assistant a step in pixels', async () => {
    const tool = POINTER_TOOLS.find((one) => one.name === 'scroll_page')!;
    expect(Object.keys((tool.parameters as { properties: object }).properties)).toContain('pixels');
    const done = await runTool(testPanel(), 'scroll_page', { direction: 'down', pixels: 200 });
    expect(done.text).toContain('Scrolled down by 200 pixels.');
  });
});

describe('what is inside a component that keeps its inside to itself', () => {
  /** A cookie banner as many sites have it: its buttons are in a shadow root. */
  function banner(): { host: HTMLElement; no: HTMLElement } {
    document.body.innerHTML = '<a class="home" href="/" data-box="20,10,60,20">Home</a><div id="cmp" data-box="100,300,600,200"></div>';
    const host = $('#cmp') as HTMLElement;
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML =
      '<p data-box="110,310,580,40">We value your privacy</p><button class="no" data-box="120,400,200,40">I DO NOT ACCEPT</button><button class="yes" data-box="340,400,200,40">I ACCEPT</button>';
    return { host, no: root.querySelector('.no')! };
  }

  it('is listed with the rest of what can be clicked, and gets a name', () => {
    banner();
    expect(clickables(document, eyes(), 40).list.map((one) => one.what)).toEqual(['<a.home> "Home"', '<button.no> "I DO NOT ACCEPT"', '<button.yes> "I ACCEPT"']);
    const listed = elementBook(document, eyes()).list(60).elements;
    expect(listed.map((one) => one.id)).toEqual(['e1', 'e2', 'e3']);
    expect(listed[1]).toMatchObject({ what: '<button.no> "I DO NOT ACCEPT"', x: 220, y: 420 });
  });

  it('is found by a selector, pointed at and clicked', () => {
    const { no } = banner();
    let clicked = 0;
    no.addEventListener('click', () => clicked++);
    const found = aim(document, eyes(), { selector: 'button.no' }) as Aim;
    expect(found.report).toMatchObject({ what: '<button.no> "I DO NOT ACCEPT"', x: 220, y: 420 });
    expect(found.report.covered).toBeUndefined();
    press(found);
    expect(clicked).toBe(1);
  });

  it('is typed into where the text cursor is', () => {
    document.body.innerHTML = '<div id="box" data-box="0,0,300,40"></div>';
    const root = $('#box').attachShadow({ mode: 'open' });
    root.innerHTML = '<input name="q" aria-label="Search" data-box="0,0,300,40">';
    const field = root.querySelector('input')!;
    expect(press(aim(document, eyes(), { selector: 'input' }) as Aim)).toEqual({ focused: true });
    expect(typeInto(document, null, 'tents')).toMatchObject({ value: 'tents' });
    expect(field.value).toBe('tents');
  });

  it('is found by its text, and seen to be there', () => {
    banner();
    expect(present(document, eyes(), 'we value YOUR privacy', '')).toEqual({ text: true });
    expect(present(document, eyes(), 'nothing of the kind', 'button.no')).toEqual({ text: false, shown: 1 });
    expect(present(document, eyes(), '', 'a[')).toEqual({ error: 'bad-selector' });
    expect(findByText(document, eyes(), 'I do not accept')?.className).toBe('no');
    expect(findByText(document, eyes(), 'Home')?.className).toBe('home');
    expect(findByText(document, eyes(), 'nothing of the kind')).toBeNull();
  });

  it('is brought into the window', () => {
    const { no } = banner();
    let asked = 0;
    no.scrollIntoView = () => void asked++;
    const noted: unknown[] = [];
    expect(reveal(eyes(), no, (target) => void noted.push(target))).toMatchObject({ what: '<button.no> "I DO NOT ACCEPT"', x: 220, y: 420, moved: false });
    expect(asked).toBe(1);
    // What holds it may all move: the component, the page, the window.
    expect(noted).toContain($('#cmp'));
    expect(noted).toContain(window);
    document.body.innerHTML = '<p hidden class="gone">x</p>';
    expect(reveal(eyes(), $('.gone'))).toEqual({ error: 'hidden' });
  });
});

describe('keys held together', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input name="a" aria-label="First" data-box="0,0,100,20" value="some text">
      <input name="b" aria-label="Second" data-box="0,30,100,20">
      <button class="go" data-box="0,60,100,20">Go</button>`;
  });

  it('are known by more than one name, and a letter is a key only with Ctrl, Alt or Meta', () => {
    expect(['Ctrl+A', 'control + a', 'Cmd+K', 'Ctrl+Shift+N', 'Shift+Tab', 'Alt+ArrowLeft', 'ctrl+1'].map(isKey)).toEqual([true, true, true, true, true, true, true]);
    expect(['a', 'Shift+A', 'Ctrl+', 'Hyper+A', 'Ctrl+F5', 'Ctrl+ab'].map(isKey)).toEqual([false, false, false, false, false, false]);
  });

  it('tell the page which keys were held', () => {
    const heard: string[] = [];
    document.body.addEventListener('keydown', (event) => heard.push(`${event.ctrlKey ? 'ctrl ' : ''}${event.shiftKey ? 'shift ' : ''}${event.key} ${event.code}`));
    expect(pressKey(document, eyes(), 'Ctrl+Shift+N')).toEqual({ key: 'Ctrl+Shift+N', on: '', effect: 'none', combo: true });
    expect(pressKey(document, eyes(), 'ctrl+f')).toMatchObject({ key: 'Ctrl+F', combo: true });
    expect(heard).toEqual(['ctrl shift N KeyN', 'ctrl f KeyF']);
  });

  it('select everything with Ctrl+A, in the field that has the text cursor', () => {
    const field = $('input[name="a"]') as HTMLInputElement;
    field.focus();
    field.setSelectionRange(0, 0);
    expect(pressKey(document, eyes(), 'Ctrl+A')).toEqual({ key: 'Ctrl+A', on: '<input name="a"> "First"', effect: 'select' });
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 9]);
  });

  it('go back a field with Shift+Tab', () => {
    ($('input[name="b"]') as HTMLElement).focus();
    expect(pressKey(document, eyes(), 'Shift+Tab')).toMatchObject({ key: 'Shift+Tab', effect: 'focus', now: '<input name="a"> "First"' });
    expect(pressKey(document, eyes(), 'shift+tab')).toMatchObject({ now: '<button.go> "Go"' });
    expect(pressKey(document, eyes(), 'Tab')).toMatchObject({ key: 'Tab', now: '<input name="a"> "First"' });
  });

  it('are what the assistant may press, and it is told what did not happen', async () => {
    const done = await runTool(testPanel(), 'press_key', { key: 'Ctrl+F' });
    expect(done).toMatchObject({ failed: false, short: 'Pressed Ctrl+F' });
    expect(done.text).toContain('cannot be set off from inside a page');
  });
});

describe('what a click did to the page', () => {
  const BANNER = `
    <main data-box="0,0,1000,300"><a class="more" href="/more" data-box="20,20,100,20">More</a></main>
    <div id="cookies" class="banner" data-box="0,400,1000,150">
      <p data-box="10,410,600,20">We use cookies</p>
      <div class="buttons" data-box="10,450,400,40"><button class="ok" data-box="10,450,100,40">Accept</button></div>
    </div>`;

  it('names what went with the thing that was clicked', () => {
    document.body.innerHTML = BANNER;
    const button = $('button.ok');
    button.addEventListener('click', () => $('#cookies').remove());
    const watch = watchChanges(document, eyes(), button);
    press(aim(document, eyes(), { selector: 'button.ok' }) as Aim);
    expect(watch.changed()).toBe(true);
    const did = watch.report();
    watch.stop();
    expect(did).toMatchObject({ target: 'gone', removed: [], added: [] });
    expect(did.part).toContain('<div.banner> "We use cookies Accept"');
    expect(changesText(did, 'What was clicked')).toBe('What was clicked is no longer on the page, and neither is what it was part of: <div.banner> "We use cookies Accept".');
  });

  it('notices what was only hidden, when it held what was clicked', () => {
    document.body.innerHTML = BANNER;
    const button = $('button.ok');
    button.addEventListener('click', () => $('#cookies').setAttribute('hidden', ''));
    const watch = watchChanges(document, eyes(), button);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const did = watch.report();
    expect(did.target).toBe('hidden');
    expect(did.part).toContain('<div.banner>');
    expect(changesText(did)).toContain('It is no longer shown, and neither is what it was part of');
  });

  it('names what is new, what left and what changed', () => {
    document.body.innerHTML = BANNER;
    const link = $('a.more');
    const watch = watchChanges(document, eyes(), link);
    $('main').insertAdjacentHTML('beforeend', '<dialog open class="details" data-box="200,50,400,200">Sleeps two</dialog><script>var x = 1;</script>');
    $('#cookies p').remove();
    link.setAttribute('aria-expanded', 'true');
    $('button.ok').setAttribute('data-seen', '1');
    $('button.ok').classList.add('pressed');
    const did = watch.report();
    expect(did.target).toBeUndefined();
    expect(did.added).toEqual(['<dialog.details> "Sleeps two"']);
    expect(did.removed).toEqual(['<p> "We use cookies"']);
    // What was acted on itself is not listed as changed; an attribute that says nothing is not named.
    expect(did.changed).toEqual(['<button.ok.pressed> "Accept" (class)']);
    expect(namesChanges(did)).toBe(true);
    expect(changesText(did)).toBe('Left the page: <p> "We use cookies". New on the page: <dialog.details> "Sleeps two". Changed: <button.ok.pressed> "Accept" (class).');
  });

  it('names what says something else now, the thing acted on included', () => {
    document.body.innerHTML = `<p class="status" data-box="0,0,300,20">idle</p><span class="count" data-box="0,30,100,20">2 items</span>
      <button class="go" data-box="0,60,100,30">Send</button><div class="box" data-box="0,100,300,50"><b data-box="0,100,50,20">old</b></div>`;
    const button = $('button.go');
    const watch = watchChanges(document, eyes(), button);
    $('p.status').textContent = 'sent';
    ($('span.count').firstChild as Text).data = '3 items';
    button.textContent = 'Sent';
    button.classList.add('pressed');
    // New elements are told of as new, not as words that changed.
    $('div.box').innerHTML = '<i data-box="0,100,50,20">new</i>';
    const did = watch.report();
    watch.stop();
    expect(did.changed).toEqual(['<p.status> "sent" (text)', '<span.count> "3 items" (text)', '<button.go.pressed> "Sent" (text)']);
    expect(did.added).toEqual(['<i> "new"']);
    expect(did.removed).toEqual(['<b> "old"']);
  });

  it("does not count SiteJanitor's own doing, and says nothing when nothing happened", () => {
    document.body.innerHTML = BANNER;
    const watch = watchChanges(document, eyes(), $('a.more'));
    $('a.more').setAttribute('data-sj-hover', '');
    document.body.insertAdjacentHTML('beforeend', '<div data-sj-ui data-box="0,0,10,10">cursor</div>');
    expect(watch.changed()).toBe(false);
    const did = watch.report();
    expect(namesChanges(did)).toBe(false);
    expect(changesText(did)).toBe('');
  });

  it('lists a few and counts the rest', () => {
    document.body.innerHTML = '<ul data-box="0,0,500,500"></ul>';
    const watch = watchChanges(document, eyes());
    for (let n = 1; n <= 7; n++) $('ul').insertAdjacentHTML('beforeend', `<li data-box="0,${n * 20},100,18">Row ${n}</li>`);
    const did = watch.report();
    expect(did.added).toHaveLength(4);
    expect(did.more).toBe(3);
    expect(changesText(did)).toContain('And 3 more of the kind.');
  });
});

describe('the settings as a file', () => {
  const KEPT = {
    browser: {
      llm: { url: 'http://localhost:11434/v1', key: 'sk-secret', model: 'qwen', temperature: 0.2, steps: 30 },
      assistantPermissions: { code: 'ask', mouse: 'allow', open: 'ask', search: 'allow' },
      assistantSearch: { engine: 'bing', custom: '' },
      opencode: { on: true, port: 9000, token: 'tok-123' },
      server: { url: 'http://127.0.0.1:8787', key: 'server-key' },
      recipes: [{ id: 'r1', name: 'Tents', host: 'shop.example', selector: 'li.product', filter: {} }],
      assistantNotes: { notes: [{ id: 1, text: 'Prices as plain numbers', site: '', added: '2026-12-01T10:00:00.000Z', from: 'user' }], next: 2, learn: true },
      downloadPrefs: { mode: 'few', few: 3, naming: 'site' },
      somethingElse: { not: 'a setting' },
    },
    panel: { 'sitejanitor.assistantDock': '{"open":true,"share":0.4}', 'sitejanitor.researchDepth': null },
  };
  const WHEN = new Date(2026, 11, 27, 15, 30, 5);
  const read = (text: string) => readSettingsFile(text) as SettingsRead;

  it('knows where everything is kept', () => {
    expect(BROWSER_KEYS).toEqual(['llm', 'assistantPermissions', 'assistantSearch', 'opencode', 'server', 'recipes', 'assistantNotes', 'downloadPrefs']);
    expect(PANEL_KEYS).toEqual(['sitejanitor.assistantDock', 'sitejanitor.researchDepth']);
    expect(settingsFileName(WHEN)).toBe('sitejanitor-settings-20261227-153005.json');
  });

  it('comes back as it was saved, keys and all', () => {
    const file = settingsFile(KEPT, { secrets: true, addon: '0.1.0', when: WHEN });
    const back = read(file);
    expect(back).toMatchObject({ secrets: true, addon: '0.1.0', saved: WHEN.toISOString() });
    expect(back.settings.llm).toEqual(KEPT.browser.llm);
    expect(back.settings.opencode).toEqual(KEPT.browser.opencode);
    expect(back.settings.server).toEqual(KEPT.browser.server);
    expect(back.settings.recipes).toEqual(KEPT.browser.recipes);
    expect(back.settings.assistantNotes).toMatchObject({ notes: [{ text: 'Prices as plain numbers' }], learn: true });
    expect(back.settings.assistantPermissions).toMatchObject({ mouse: 'allow', search: 'allow', code: 'ask' });
    expect(back.settings.assistantSearch).toEqual({ engine: 'bing', custom: '' });
    expect(back.panel).toEqual({ 'sitejanitor.assistantDock': '{"open":true,"share":0.4}' });
    // Only what is known is taken.
    expect(back.settings).not.toHaveProperty('somethingElse');
    expect(back.titles).toContain('The model the assistant talks to');
    expect(back.titles).toContain("The assistant's memory");
    expect(settingsToStore(back, {})).toEqual(back.settings);
  });

  it('can be saved without keys and tokens, and then leaves alone the keys that are here', () => {
    expect(holdsSecrets(KEPT.browser)).toBe(true);
    const file = settingsFile(KEPT, { secrets: false, addon: '0.1.0', when: WHEN });
    expect(file).not.toContain('sk-secret');
    expect(file).not.toContain('tok-123');
    expect(file).not.toContain('server-key');
    const back = read(file);
    expect(back.secrets).toBe(false);
    expect(holdsSecrets(back.settings)).toBe(false);

    // The same addresses here: their keys stay. Another address: its key is not handed to it.
    const here = { llm: { url: 'http://localhost:11434/v1', key: 'kept', model: 'old' }, opencode: { on: false, port: 8765, token: 'here' }, server: { url: 'http://other:1', key: 'other' } };
    const store = settingsToStore(back, here);
    expect(store.llm).toMatchObject({ key: 'kept', model: 'qwen' });
    expect(store.opencode).toEqual({ on: true, port: 9000, token: 'here' });
    expect(store.server).toEqual({ url: 'http://127.0.0.1:8787', key: '' });
    expect(settingsToStore(back, {}).llm).toMatchObject({ key: '' });
  });

  it('turns down what is no settings file, and one from a later version', () => {
    expect(readSettingsFile('not json')).toEqual({ error: 'not-ours' });
    expect(readSettingsFile('{"kind":"sitejanitor-memory","notes":[]}')).toEqual({ error: 'not-ours' });
    expect(readSettingsFile('[1,2]')).toEqual({ error: 'not-ours' });
    expect(readSettingsFile(JSON.stringify({ kind: 'sitejanitor-settings', format: 99, settings: { llm: KEPT.browser.llm } }))).toEqual({ error: 'newer' });
    expect(readSettingsFile(JSON.stringify({ kind: 'sitejanitor-settings', format: 1, settings: { llm: 'nonsense', recipes: 'none' } }))).toEqual({ error: 'empty' });
  });

  it('checks each part as it is checked when it is read from the browser', () => {
    const file = JSON.stringify({
      kind: 'sitejanitor-settings',
      format: 1,
      secrets: true,
      settings: {
        opencode: { on: 'yes', port: 80, token: 7 },
        assistantPermissions: { mouse: 'allow', code: 'whatever' },
        assistantSearch: { engine: 'altavista' },
        recipes: [{ id: 'r1' }, 'junk', { name: 'no id' }],
        llm: { url: '', model: 'x' },
      },
      panel: { 'sitejanitor.assistantDock': 5, other: 'x' },
    });
    const back = read(file);
    expect(back.settings.opencode).toEqual({ on: false, port: 8765, token: '' });
    expect(back.settings.assistantPermissions).toMatchObject({ mouse: 'allow', code: 'ask' });
    expect(back.settings.assistantSearch).toEqual({ engine: 'duckduckgo', custom: '' });
    expect(back.settings.recipes).toEqual([{ id: 'r1' }]);
    expect(back.settings).not.toHaveProperty('llm');
    expect(back.panel).toEqual({});
  });
});
