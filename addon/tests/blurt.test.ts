import { describe, expect, it } from 'vitest';
import { type BlurtKey, fromBlurt, pressesKey, releasesKey, spokenBetween, takesDictation } from '../src/lib/blurt';

const F8: BlurtKey = { code: 'F8', ctrl: false, alt: false, shift: false, meta: false };
const CTRL_ALT_D: BlurtKey = { code: 'KeyD', ctrl: true, alt: true, shift: false, meta: false };
const press = (code: string, held: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...held,
});

describe('messages from the Blurt button', () => {
  it('takes the ones it knows', () => {
    expect(fromBlurt({ blurt: 'ready', key: F8, press: 'both', buttons: true })).toEqual({ blurt: 'ready', key: F8, buttons: true });
    expect(fromBlurt({ blurt: 'ready', key: null, buttons: false })).toEqual({ blurt: 'ready', key: null, buttons: false });
    expect(fromBlurt({ blurt: 'phase', phase: 'recording' })).toEqual({ blurt: 'phase', phase: 'recording' });
    expect(fromBlurt({ blurt: 'text', text: 'hello there' })).toEqual({ blurt: 'text', text: 'hello there' });
    expect(fromBlurt({ blurt: 'problem', problem: 'no-model', message: 'Not downloaded.' })).toEqual({
      blurt: 'problem',
      problem: 'no-model',
      message: 'Not downloaded.',
    });
  });

  it('drops anything else', () => {
    for (const data of [null, 'text', 7, {}, { blurt: 'other' }, { blurt: 'text', text: 5 }, { blurt: 'phase', phase: 'dancing' }, { blurt: 'problem', problem: 'x' }]) {
      expect(fromBlurt(data)).toBeNull();
    }
  });

  it('does not trust the shape of the key', () => {
    expect(fromBlurt({ blurt: 'ready', key: { code: 5 } })).toEqual({ blurt: 'ready', key: null, buttons: true });
    expect(fromBlurt({ blurt: 'ready', key: { code: 'F9', shift: 'yes' } })).toEqual({
      blurt: 'ready',
      key: { code: 'F9', ctrl: false, alt: false, shift: false, meta: false },
      buttons: true,
    });
  });
});

describe('the dictation key', () => {
  it('is pressed only with exactly its modifiers', () => {
    expect(pressesKey(press('F8'), F8)).toBe(true);
    expect(pressesKey(press('F8', { shiftKey: true }), F8)).toBe(false);
    expect(pressesKey(press('F9'), F8)).toBe(false);
    expect(pressesKey(press('KeyD', { ctrlKey: true, altKey: true }), CTRL_ALT_D)).toBe(true);
    expect(pressesKey(press('KeyD', { ctrlKey: true }), CTRL_ALT_D)).toBe(false);
    expect(pressesKey(press('F8'), null)).toBe(false);
  });

  it('is released by the key itself or by one of its modifiers', () => {
    expect(releasesKey(press('F8'), F8)).toBe(true);
    expect(releasesKey(press('ShiftLeft'), F8)).toBe(false);
    expect(releasesKey(press('KeyD'), CTRL_ALT_D)).toBe(true);
    expect(releasesKey(press('ControlLeft'), CTRL_ALT_D)).toBe(true);
    expect(releasesKey(press('AltRight'), CTRL_ALT_D)).toBe(true);
    expect(releasesKey(press('ShiftLeft'), CTRL_ALT_D)).toBe(false);
    expect(releasesKey(press('F8'), null)).toBe(false);
  });
});

describe('spoken words in a text box', () => {
  it('go in as they are into an empty box', () => {
    expect(spokenBetween('', ' Hello there. ', '')).toBe('Hello there.');
  });

  it('get a space in front after a word', () => {
    expect(spokenBetween('Find the', 'main list', '')).toBe(' main list');
    expect(spokenBetween('Find the ', 'main list', '')).toBe('main list');
    expect(spokenBetween('Find the\n', 'main list', '')).toBe('main list');
    expect(spokenBetween('(', 'main list', ')')).toBe('main list');
  });

  it('get a space behind when a word follows', () => {
    expect(spokenBetween('', 'Hello', 'world')).toBe('Hello ');
    expect(spokenBetween('Say', 'hello', 'world')).toBe(' hello ');
    expect(spokenBetween('Say', 'hello', ', world')).toBe(' hello');
    expect(spokenBetween('Say', 'hello', ' world')).toBe(' hello');
  });

  it('are nothing when nothing was said', () => {
    expect(spokenBetween('Say', '   ', 'world')).toBe('');
  });
});

describe('text boxes that take dictation', () => {
  it('are plain ones', () => {
    expect(takesDictation('textarea', false, false)).toBe(true);
    expect(takesDictation('text', false, false)).toBe(true);
    expect(takesDictation('search', false, false)).toBe(true);
    expect(takesDictation('url', false, false)).toBe(true);
  });

  it('are never passwords, numbers, tick boxes or boxes that cannot be typed in', () => {
    expect(takesDictation('password', false, false)).toBe(false);
    expect(takesDictation('number', false, false)).toBe(false);
    expect(takesDictation('checkbox', false, false)).toBe(false);
    expect(takesDictation('file', false, false)).toBe(false);
    expect(takesDictation('text', true, false)).toBe(false);
    expect(takesDictation('textarea', false, true)).toBe(false);
  });
});
