import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { AppError } from '../../core/AppError.js';
import { storage } from './storage.js';

const MB = 1024 * 1024;
export const MAX_UPLOAD_BYTES = 10 * MB;
const MAX_IMAGE_BYTES = 5 * MB;
const FORMATS = { jpeg: 'jpg', png: 'png', webp: 'webp' };
const VARIANT_WIDTHS = [480, 960, 1600];

const invalid = (message) => AppError.validation(message, [{ path: 'file', message }]);
const image = (buffer) => sharp(buffer, { limitInputPixels: 40_000_000 });

/** The type is decided from the bytes; the client's file name and MIME type are not trusted. */
export async function inspect(buffer) {
  if (buffer.subarray(0, 5).toString() === '%PDF-') return { kind: 'file', ext: 'pdf', mimeType: 'application/pdf', body: buffer };
  let format;
  try { ({ format } = await image(buffer).metadata()); } catch { format = null; }
  if (!FORMATS[format]) throw invalid('Only JPG, PNG, WebP and PDF files are allowed');
  if (buffer.length > MAX_IMAGE_BYTES) throw invalid('Images must be 5 MB or smaller');
  try {
    // Re-encoding applies the camera orientation and drops EXIF data (including GPS location).
    const { data, info } = await image(buffer).rotate().toFormat(format, format === 'png' ? {} : { quality: 90 }).toBuffer({ resolveWithObject: true });
    return { kind: 'image', ext: FORMATS[format], mimeType: `image/${format}`, body: data, width: info.width, height: info.height };
  } catch {
    throw invalid('The image is damaged or too large');
  }
}

export const keysOf = (asset) => [asset.key, ...(asset.variants ?? []).map((v) => v.key)].filter(Boolean);
export const removeFiles = (keys, log) =>
  Promise.all(keys.map((k) => storage.remove(k).catch((err) => log?.error({ err, key: k }, 'Orphaned media file'))));

/** Writes the original and WebP variants; cleans up if any write fails. */
export async function store(file) {
  const base = `${new Date().getUTCFullYear()}/${randomUUID()}`;
  const key = `${base}.${file.ext}`;
  const written = [];
  try {
    written.push(key);
    await storage.put(key, file.body, file.mimeType);
    const variants = [];
    for (const width of file.kind === 'image' ? VARIANT_WIDTHS.filter((w) => w < file.width) : []) {
      const { data, info } = await sharp(file.body).resize({ width }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
      const vKey = `${base}-${width}.webp`;
      written.push(vKey);
      await storage.put(vKey, data, 'image/webp');
      variants.push({ width, height: info.height, key: vKey, url: storage.url(vKey) });
    }
    return { kind: file.kind, mimeType: file.mimeType, size: file.body.length, width: file.width, height: file.height, key, url: storage.url(key), variants };
  } catch (err) {
    await removeFiles(written);
    throw err;
  }
}
