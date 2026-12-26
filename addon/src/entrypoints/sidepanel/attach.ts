import {
  type Attachment,
  AUDIO_RATE,
  audioTokens,
  clock,
  encodeWav,
  fitInside,
  imageTokens,
  kindOf,
  MAX_AUDIO_SECONDS,
  MAX_IMAGE_BYTES,
  MAX_SOURCE_BYTES,
  mixDown,
  toBase64,
} from '@/lib/attachments';

/**
 * Reading a file you attach for the assistant, here in the panel.
 *
 * Pictures are made small enough for a model (and turned into JPEG when
 * they are of a kind model servers do not read). Sound of any kind the
 * browser can play is turned into what speech models hear: a WAV file with
 * one channel at 16 000 samples a second. Nothing leaves the panel here.
 */

/** A problem with a file, in words for the user. */
export class AttachError extends Error {}

function canvasOf(bitmap: ImageBitmap, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  if (!pen) throw new AttachError('This browser could not prepare the picture.');
  // JPEG has no see-through: what was transparent becomes white, not black.
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, width, height);
  pen.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

const asJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new AttachError('This browser could not prepare the picture.'))), 'image/jpeg', 0.85),
  );

async function readImage(file: File): Promise<Attachment> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new AttachError(`${file.name} is not a picture this browser can read.`);
  }
  try {
    const size = fitInside(bitmap.width, bitmap.height);
    const asItIs = size.width === bitmap.width && file.size <= MAX_IMAGE_BYTES && (file.type === 'image/png' || file.type === 'image/jpeg');
    const sent = asItIs ? file : await asJpeg(canvasOf(bitmap, size.width, size.height));
    const small = fitInside(bitmap.width, bitmap.height, 96);
    return {
      kind: 'image',
      name: file.name || 'picture',
      mime: asItIs ? file.type : 'image/jpeg',
      data: toBase64(new Uint8Array(await sent.arrayBuffer())),
      tokens: imageTokens(size.width, size.height),
      preview: canvasOf(bitmap, small.width, small.height).toDataURL('image/jpeg', 0.7),
    };
  } finally {
    bitmap.close();
  }
}

async function readAudio(file: File): Promise<Attachment> {
  let sound: AudioBuffer;
  try {
    // Decoding into a context that runs at 16 kHz gives the samples at that rate.
    sound = await new OfflineAudioContext(1, 1, AUDIO_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new AttachError(`${file.name} is not a sound file this browser can read. MP3, WAV, M4A, OGG and FLAC usually work.`);
  }
  const samples = mixDown(Array.from({ length: sound.numberOfChannels }, (_, channel) => sound.getChannelData(channel)));
  const seconds = samples.length / sound.sampleRate;
  if (seconds > MAX_AUDIO_SECONDS) {
    throw new AttachError(`${file.name} is ${clock(seconds)} long. A recording can be ${clock(MAX_AUDIO_SECONDS)} at most: cut out the part that matters.`);
  }
  return {
    kind: 'audio',
    name: file.name || 'recording',
    mime: 'audio/wav',
    data: toBase64(encodeWav(samples, sound.sampleRate)),
    tokens: audioTokens(seconds),
    seconds,
  };
}

/**
 * A picture the browser took of the page (a data: address), made small
 * enough for a model: its longer side at most `max` pixels.
 */
export async function readShot(dataUrl: string, max: number): Promise<{ file: Attachment; width: number; height: number }> {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (char) => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  try {
    const size = fitInside(bitmap.width, bitmap.height, max);
    const sent = await asJpeg(canvasOf(bitmap, size.width, size.height));
    return {
      file: {
        kind: 'image',
        name: 'screenshot.jpg',
        mime: 'image/jpeg',
        data: toBase64(new Uint8Array(await sent.arrayBuffer())),
        tokens: imageTokens(size.width, size.height),
      },
      ...size,
    };
  } finally {
    bitmap.close();
  }
}

/** Whether a file is something the assistant can be given at all. */
export const mediaKind = (file: File) => kindOf(file.type, file.name);

/** Read one picture or recording, ready to send. Throws an AttachError that says what is wrong. */
export async function readAttachment(file: File): Promise<Attachment> {
  const kind = mediaKind(file);
  if (!kind) throw new AttachError(`${file.name} is neither a picture nor a sound recording.`);
  if (file.size > MAX_SOURCE_BYTES) throw new AttachError(`${file.name} is too large (${Math.round(file.size / 1024 / 1024)} MB).`);
  if (!file.size) throw new AttachError(`${file.name} is empty.`);
  try {
    return await (kind === 'image' ? readImage(file) : readAudio(file));
  } catch (error) {
    if (error instanceof AttachError) throw error;
    throw new AttachError(`${file.name} could not be read.`);
  }
}
