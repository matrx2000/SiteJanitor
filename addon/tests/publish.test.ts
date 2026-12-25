import { describe, expect, it } from 'vitest';
import { normalizeAddress, slugify, slugWhileTyping } from '../src/lib/publish';

describe('publish helpers', () => {
  it('turns what people type into a server address', () => {
    expect(normalizeAddress(' 127.0.0.1:8787/ ')).toBe('http://127.0.0.1:8787');
    expect(normalizeAddress('http://10.8.0.5:8787')).toBe('http://10.8.0.5:8787');
    expect(normalizeAddress('HTTPS://janitor.example.com//')).toBe('HTTPS://janitor.example.com');
  });

  it('makes names the server accepts', () => {
    const valid = /^[a-z0-9][a-z0-9-]{0,59}$/;
    for (const text of ['Outdoor Shop: Links', 'www.example.com items', '  ÄÖ weird ++ name  ', 'x'.repeat(200), 'a-'.repeat(40)]) {
      expect(slugify(text)).toMatch(valid);
    }
    expect(slugify('Outdoor Shop: Links')).toBe('outdoor-shop-links');
    expect(slugify('127.0.0.1 Links')).toBe('127-0-0-1-links');
  });

  it('lets a dash stand while typing', () => {
    expect(slugWhileTyping('My API ')).toBe('my-api-');
    expect(slugWhileTyping('--x')).toBe('x');
  });
});
