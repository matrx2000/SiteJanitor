/** "192.168.1.5:8787/" -> "http://192.168.1.5:8787" */
export function normalizeAddress(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

/** "Outdoor Shop: Links" -> "outdoor-shop-links" (what the server accepts as a name). */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

/** The same, but forgiving while someone is still typing (a trailing dash may stay). */
export function slugWhileTyping(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 60);
}

/** A query parameter of the page address that can be made a changing part. */
export interface AddressPart {
  /** Position in the query string. */
  index: number;
  /** As written in the address, e.g. "q". */
  name: string;
  /** Decoded value, e.g. "camping tents". */
  value: string;
  /** The placeholder name it would get, e.g. "q". */
  placeholder: string;
}

const RESERVED = ['key', 'maxage', 'wait'];

function decode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

function split(url: string): { base: string; pairs: string[]; hash: string } {
  const hashAt = url.indexOf('#');
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  const rest = hashAt < 0 ? url : url.slice(0, hashAt);
  const queryAt = rest.indexOf('?');
  if (queryAt < 0) return { base: rest, pairs: [], hash };
  return { base: rest.slice(0, queryAt), pairs: rest.slice(queryAt + 1).split('&').filter(Boolean), hash };
}

/** The query parameters of an address, each with the placeholder name it would get. */
export function addressParts(url: string): AddressPart[] {
  const taken = new Set<string>();
  return split(url).pairs.map((pair, index) => {
    const [rawName = '', ...rawValue] = pair.split('=');
    const name = decode(rawName);
    let placeholder =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^[^a-z]+|_+$/g, '')
        .slice(0, 24) || 'part';
    if (RESERVED.includes(placeholder)) placeholder = `${placeholder}_value`;
    const stem = placeholder;
    for (let n = 2; taken.has(placeholder); n++) placeholder = `${stem}_${n}`;
    taken.add(placeholder);
    return { index, name, value: decode(rawValue.join('=')), placeholder };
  });
}

/**
 * The address with the chosen query parameters turned into {placeholders},
 * and the current value of each as its default.
 * "…/search?q=tents&page=2" with q chosen -> "…/search?q={q}&page=2", { q: "tents" }
 */
export function templateAddress(url: string, chosen: ReadonlySet<number>): { url: string; params: Record<string, string> } {
  const { base, pairs, hash } = split(url);
  const params: Record<string, string> = {};
  const parts = addressParts(url);
  const rebuilt = pairs.map((pair, index) => {
    const part = parts[index];
    if (!part || !chosen.has(index)) return pair;
    params[part.placeholder] = part.value;
    return `${pair.split('=')[0]}={${part.placeholder}}`;
  });
  return { url: base + (rebuilt.length ? `?${rebuilt.join('&')}` : '') + hash, params };
}
