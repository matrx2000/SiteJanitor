import { describe, expect, it } from 'vitest';
import {
  allowed,
  ASK_EVERYTHING,
  isYolo,
  permissionFor,
  permissionsAsText,
  readPermissions,
  setPermission,
  setYolo,
} from '../src/lib/permissions';

describe('reading what was stored', () => {
  it('asks about everything when nothing was stored', () => {
    expect(readPermissions(undefined)).toEqual(ASK_EVERYTHING);
    expect(readPermissions(null)).toEqual(ASK_EVERYTHING);
    expect(readPermissions('allow')).toEqual(ASK_EVERYTHING);
  });

  it('asks about whatever it does not understand', () => {
    expect(readPermissions({ code: 'allow', mouse: 'yes', search: true, other: 'allow' })).toEqual({
      code: 'allow',
      mouse: 'ask',
      search: 'ask',
      open: 'ask',
    });
  });

  it('keeps what was set before YOLO', () => {
    const stored = { code: 'allow', mouse: 'allow', search: 'allow', open: 'allow', before: { search: 'allow', code: 'nonsense' } };
    expect(readPermissions(stored).before).toEqual({ code: 'ask', mouse: 'ask', search: 'allow', open: 'ask' });
  });
});

describe('which permission a question belongs to', () => {
  it('tells a search from an address', () => {
    expect(permissionFor({ kind: 'open', search: 'cheap flights' })).toBe('search');
    expect(permissionFor({ kind: 'open' })).toBe('open');
    expect(permissionFor({ kind: 'code' })).toBe('code');
    expect(permissionFor({ kind: 'mouse' })).toBe('mouse');
  });
});

describe('one at a time', () => {
  it('changes only the one', () => {
    const next = setPermission(ASK_EVERYTHING, 'search', 'allow');
    expect(allowed(next)).toEqual(['search']);
    expect(isYolo(next)).toBe(false);
    expect(allowed(setPermission(next, 'search', 'ask'))).toEqual([]);
  });

  it('is YOLO once all four are allowed by hand', () => {
    let p = ASK_EVERYTHING;
    for (const key of ['code', 'mouse', 'search', 'open'] as const) p = setPermission(p, key, 'allow');
    expect(isYolo(p)).toBe(true);
  });
});

describe('YOLO', () => {
  it('allows everything and goes back to what was set', () => {
    const mine = setPermission(ASK_EVERYTHING, 'search', 'allow');
    const on = setYolo(mine, true);
    expect(isYolo(on)).toBe(true);
    const off = setYolo(on, false);
    expect(off).toEqual({ code: 'ask', mouse: 'ask', search: 'allow', open: 'ask' });
    expect(off.before).toBeUndefined();
  });

  it('goes back to asking when there is nothing to go back to', () => {
    let p = ASK_EVERYTHING;
    for (const key of ['code', 'mouse', 'search', 'open'] as const) p = setPermission(p, key, 'allow');
    expect(setYolo(p, false)).toEqual(ASK_EVERYTHING);
  });

  it('survives being stored and read in between', () => {
    const on = readPermissions(JSON.parse(JSON.stringify(setYolo(setPermission(ASK_EVERYTHING, 'open', 'allow'), true))));
    expect(allowed(setYolo(on, false))).toEqual(['open']);
  });

  it('does nothing when it is already so', () => {
    const on = setYolo(ASK_EVERYTHING, true);
    expect(setYolo(on, true)).toBe(on);
    expect(setYolo(ASK_EVERYTHING, false)).toBe(ASK_EVERYTHING);
  });

  it('one switched back by hand ends it, and the rest stays', () => {
    const p = setPermission(setYolo(ASK_EVERYTHING, true), 'code', 'ask');
    expect(isYolo(p)).toBe(false);
    expect(allowed(p)).toEqual(['mouse', 'search', 'open']);
  });
});

describe('what the model is told', () => {
  it('says nothing when everything is asked', () => {
    expect(permissionsAsText(ASK_EVERYTHING)).toBe('');
  });

  it('names only the tools that are not asked about', () => {
    const text = permissionsAsText(setPermission(ASK_EVERYTHING, 'search', 'allow'));
    expect(text).toContain('search_web');
    expect(text).not.toContain('run_script');
    expect(text).not.toContain('open_tab');
  });

  it('names all of them in YOLO', () => {
    const text = permissionsAsText(setYolo(ASK_EVERYTHING, true));
    for (const tool of ['run_script', 'click', 'type_text', 'press_key', 'search_web', 'open_tab']) expect(text).toContain(tool);
  });
});
