import { beforeEach, describe, expect, it } from 'vitest';
import { cleanHtml, DEFAULT_CLEAN } from '../src/lib/clean';
import { elementToRow } from '../src/lib/extract';
import { chosen, similarSelectors, uniqueSelector } from '../src/lib/selector';

const PAGE = `
  <nav><ul class="menu">
    <li><a href="/home">Home</a></li>
    <li><a href="/about" class="active">About</a></li>
    <li><a href="/contact">Contact</a></li>
  </ul></nav>
  <main>
    <ul class="results">
      <li class="result"><h3><a class="title" href="/p/1">First</a></h3><img src="/1.jpg" alt="One"></li>
      <li class="result"><h3><a class="title" href="/p/2">Second</a></h3></li>
      <li class="result featured"><h3><a class="title" href="/p/3">Third</a></h3></li>
      <li class="result"><h3><a class="title" href="/p/4">Fourth</a></h3></li>
    </ul>
    <p>See <a href="https://other.test/x">elsewhere</a>.</p>
  </main>
  <footer><a href="/terms">Terms</a></footer>
`;

beforeEach(() => {
  document.body.innerHTML = PAGE;
});

const pickOf = (el: Element) => chosen(similarSelectors(el));

describe('similarSelectors', () => {
  it('finds the other results when one result title is clicked', () => {
    const pick = pickOf(document.querySelector('a.title')!);
    expect(pick.count).toBe(4);
    expect(document.querySelectorAll(pick.selector)).toHaveLength(4);
  });

  it('finds the menu links, not every link, when a menu link is clicked', () => {
    const pick = pickOf(document.querySelector('.menu a')!);
    expect(pick.count).toBe(3);
  });

  it('ignores state classes such as "active"', () => {
    const pick = pickOf(document.querySelector('a.active')!);
    expect(pick.count).toBe(3);
    expect(pick.selector).not.toContain('active');
  });

  it('includes a differently-styled sibling (the featured result)', () => {
    const pick = pickOf(document.querySelector('li.featured')!);
    expect(pick.count).toBe(4);
  });

  it('offers a ladder from narrow to wide', () => {
    const { candidates } = similarSelectors(document.querySelector('.menu a')!);
    const counts = candidates.map((c) => c.count);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts.at(-1)).toBe(9); // every link on the page
  });

  it('falls back to the single element when nothing is like it', () => {
    const pick = pickOf(document.querySelector('footer')!);
    expect(pick.count).toBe(1);
  });
});

describe('elementToRow', () => {
  it('reads text and an absolute link from a link', () => {
    const row = elementToRow(document.querySelector('a.title')!, 0);
    expect(row.text).toBe('First');
    expect(row.url).toBe(new URL('/p/1', document.baseURI).href);
    expect(row.key).toBe(`url:${row.url}`);
  });

  it('finds the link and picture inside a container', () => {
    const row = elementToRow(document.querySelector('li.result')!, 7);
    expect(row).toMatchObject({ id: 7, text: 'First' });
    expect(row.url).toContain('/p/1');
    expect(row.image).toContain('/1.jpg');
    expect(row.key.startsWith('row:')).toBe(true);
  });

  it('uses alt text for a bare image', () => {
    const row = elementToRow(document.querySelector('img')!, 0);
    expect(row.text).toBe('One');
    expect(row.key.startsWith('img:')).toBe(true);
  });

  it('prefers the lazy-load address over a placeholder', () => {
    document.body.innerHTML = '<img src="data:image/gif;base64,AAAA" data-src="/real.jpg">';
    expect(elementToRow(document.querySelector('img')!, 0).image).toContain('/real.jpg');
  });

  it('never reports javascript: links', () => {
    document.body.innerHTML = '<a href="javascript:void(0)">Click</a>';
    expect(elementToRow(document.querySelector('a')!, 0).url).toBe('');
  });

  it('joins table cells with a separator', () => {
    document.body.innerHTML = '<table><tr><td>Ada</td><td> 36 </td></tr></table>';
    expect(elementToRow(document.querySelector('tr')!, 0).text).toBe('Ada | 36');
  });
});

describe('cleanHtml', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div data-sj-ui>overlay</div>
      <p data-sj-hit onclick="track()" style="color: red">Hello <!-- note --></p>
      <script>alert(1)</script>
      <a href="/rel">rel</a> <a href="#top">top</a> <a href="javascript:x()">js</a>
      <iframe title="ad"></iframe>
      <img src="pic.png">
    `;
  });

  it('strips scripts, handlers, comments, frames and our own traces by default', () => {
    const html = cleanHtml(document, DEFAULT_CLEAN);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    for (const gone of ['<script', 'onclick', 'note', '<iframe', 'data-sj-', 'overlay', 'javascript:']) {
      expect(html).not.toContain(gone);
    }
    expect(html).toContain('Hello');
    expect(html).toContain('style="color: red"');
    expect(html).toContain('<img');
  });

  it('makes relative addresses absolute but leaves in-page anchors alone', () => {
    const html = cleanHtml(document, DEFAULT_CLEAN);
    expect(html).toContain(`href="${new URL('/rel', document.baseURI).href}"`);
    expect(html).toContain('href="#top"');
  });

  it('can also drop styling and media', () => {
    const html = cleanHtml(document, { ...DEFAULT_CLEAN, styles: true, media: true });
    expect(html).not.toContain('style=');
    expect(html).not.toContain('<img');
  });

  it('keeps everything when all options are off, and never changes the live page', () => {
    const before = document.body.innerHTML;
    const html = cleanHtml(document, {
      scripts: false, comments: false, embeds: false, styles: false, media: false, hidden: false, absolute: false,
    });
    expect(html).toContain('<script');
    expect(html).toContain('note');
    expect(html).toContain('href="/rel"');
    expect(document.body.innerHTML).toBe(before);
  });

  it('drops hidden elements when asked', () => {
    document.body.innerHTML = '<p hidden>secret</p><p style="display:none">also</p><p>shown</p>';
    const html = cleanHtml(document, { ...DEFAULT_CLEAN, hidden: true });
    expect(html).not.toContain('secret');
    expect(html).not.toContain('also');
    expect(html).toContain('shown');
    expect(document.body.innerHTML).not.toContain('data-sj-hidden');
  });
});

describe('uniqueSelector', () => {
  const unique = (html: string, pick: string) => {
    document.body.innerHTML = html;
    const el = document.querySelector(pick)!;
    const selector = uniqueSelector(el);
    expect(document.querySelectorAll(selector)).toHaveLength(1);
    expect(document.querySelector(selector)).toBe(el);
    return selector;
  };

  it('prefers rel="next", then an id, a label, a class', () => {
    expect(unique('<a href="/1">1</a><a rel="next" href="/2">Next</a>', '[rel]')).toBe('a[rel~="next"]');
    expect(unique('<a href="/1">1</a><a id="more" href="/2">Next</a>', '#more')).toBe('#more');
    expect(unique('<button>1</button><button aria-label="Next page">›</button>', '[aria-label]')).toBe(
      'button[aria-label="Next page"]',
    );
    expect(unique('<a class="page">1</a><a class="page next">›</a>', '.next')).toBe('a.next');
  });

  it('ignores state classes, so the selector still works when the link is disabled', () => {
    expect(unique('<a class="page">1</a><a class="page nav-next is-disabled">›</a>', '.nav-next')).toBe('a.nav-next');
  });

  it('falls back to position when nothing else tells the element apart', () => {
    const selector = unique('<div id="pager"><a>1</a><a>2</a><a>›</a></div><a>other</a>', '#pager a:last-child');
    expect(selector).toBe('#pager > a:nth-of-type(3)');
  });
});
