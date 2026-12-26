/**
 * Pictures and sound recordings attached to a message for the assistant.
 *
 * Plain logic only: what counts as a picture or a recording, how much room
 * one takes in the model's context window, and how sound is written out as a
 * WAV file. Reading the files themselves needs the browser and is done in the
 * panel (sidepanel/attach.ts).
 */

export type MediaKind = 'image' | 'audio';

export interface Attachment {
  kind: MediaKind;
  /** The file's name, for the conversation. */
  name: string;
  /** What `data` is: image/png, image/jpeg or audio/wav. */
  mime: string;
  /** The bytes that go to the model, as base64. */
  data: string;
  /** Roughly how many tokens it takes in the model's context window. */
  tokens: number;
  /** How long a recording is, in seconds. */
  seconds?: number;
  /** A small copy of a picture to show in the conversation: a data: address. */
  preview?: string;
}

/** What a model can take besides text. null: the server does not say. */
export interface Senses {
  images: boolean | null;
  audio: boolean | null;
}

export const UNKNOWN_SENSES: Senses = { images: null, audio: null };

/** The most files on one message. */
export const MAX_FILES = 4;
/** Larger files are not read at all. */
export const MAX_SOURCE_BYTES = 40 * 1024 * 1024;
/** Pictures are made smaller until their longer side is this many pixels. Models look at no more. */
export const MAX_IMAGE_SIDE = 1568;
/** A picture file at most this large is sent as it is, when it needs no shrinking. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** Sound is sent as speech models hear it: one channel, 16 000 samples a second. */
export const AUDIO_RATE = 16_000;
/** The longest recording on one message, in seconds. */
export const MAX_AUDIO_SECONDS = 600;
/** Attachments may take this share of what fits in the model's context window. */
export const MAX_SHARE = 0.6;

const IMAGE_ENDINGS = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;
const AUDIO_ENDINGS = /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac|weba|webm)$/i;

/** Whether a file is a picture or a recording, by its type or, without one, its name. */
export function kindOf(mime: string, name: string): MediaKind | null {
  const type = mime.toLowerCase();
  if (type === 'image/svg+xml') return null;
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('audio/')) return 'audio';
  if (type && type !== 'application/octet-stream' && type !== 'video/webm' && type !== 'application/ogg') return null;
  if (IMAGE_ENDINGS.test(name)) return 'image';
  if (AUDIO_ENDINGS.test(name)) return 'audio';
  return null;
}

/** A size no larger than `max` on its longer side, with the same proportions. */
export function fitInside(width: number, height: number, max = MAX_IMAGE_SIDE): { width: number; height: number } {
  const longer = Math.max(width, height);
  if (longer <= max) return { width, height };
  const scale = max / longer;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Tokens a picture takes. Models differ (some use a fixed number, most go by
 * its size); this is the common size-based rule, and the server's own count
 * corrects the estimate after the first reply.
 */
export const imageTokens = (width: number, height: number) => Math.max(85, Math.min(1600, Math.round((width * height) / 750)));

/** Tokens a recording takes: speech models use about 25 for each second. */
export const audioTokens = (seconds: number) => Math.max(25, Math.round(seconds * 25));

export const tokensOf = (files: readonly Attachment[] | undefined) => (files ?? []).reduce((sum, file) => sum + file.tokens, 0);

/** 75 → "1:15" */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** One attachment in words: picture "plan.png", recording "memo.m4a" (1:15). */
export function describeFile(file: Pick<Attachment, 'kind' | 'name' | 'seconds'>): string {
  if (file.kind === 'image') return `picture "${file.name}"`;
  return `recording "${file.name}"${file.seconds ? ` (${clock(file.seconds)})` : ''}`;
}

export const describeFiles = (files: readonly Pick<Attachment, 'kind' | 'name' | 'seconds'>[]) => files.map(describeFile).join(', ');

/** All channels of a recording mixed into one. */
export function mixDown(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first;
  const mixed = new Float32Array(first.length);
  for (const channel of channels) {
    for (let at = 0; at < mixed.length; at++) mixed[at]! += (channel[at] ?? 0) / channels.length;
  }
  return mixed;
}

/** Sound samples (-1 to 1, one channel) as a 16-bit WAV file. */
export function encodeWav(samples: Float32Array, rate = AUDIO_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // size of the format block
  view.setUint16(20, 1, true); // plain samples (PCM)
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); // bytes a second
  view.setUint16(32, 2, true); // bytes a sample
  view.setUint16(34, 16, true); // bits a sample
  ascii(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let at = 0; at < samples.length; at++) {
    const value = Math.max(-1, Math.min(1, samples[at]!));
    view.setInt16(44 + at * 2, Math.round(value < 0 ? value * 0x8000 : value * 0x7fff), true);
  }
  return bytes;
}

/** Bytes as base64, in pieces so that large files do not overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

/**
 * Why these files cannot go to this model, in words, or null when they can.
 * `room`: the most tokens a request may take.
 */
export function refusal(files: readonly Attachment[], senses: Senses, room: number, model: string): string | null {
  if (senses.images === false && files.some((file) => file.kind === 'image')) {
    return `${model} cannot look at pictures. Take the picture off, or connect a model that can (a "vision" model).`;
  }
  if (senses.audio === false && files.some((file) => file.kind === 'audio')) {
    return `${model} cannot listen to recordings. Take the recording off, or connect a model that takes sound.`;
  }
  if (files.length > MAX_FILES) return `No more than ${MAX_FILES} files on one message.`;
  const seconds = files.reduce((sum, file) => sum + (file.seconds ?? 0), 0);
  if (seconds > MAX_AUDIO_SECONDS) return `Recordings on one message can be ${clock(MAX_AUDIO_SECONDS)} long at most; these are ${clock(seconds)}.`;
  if (Number.isFinite(room) && tokensOf(files) > room * MAX_SHARE) {
    return 'These files are more than the model can take in at once. Attach fewer or shorter ones, or give the model a larger context.';
  }
  return null;
}
