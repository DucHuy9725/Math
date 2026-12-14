import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';

const uploadDirectory = fileURLToPath(new URL('../uploads/', import.meta.url));
const imageFilename = /^(?:processed_)?[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\.(?:jpg|png|webp)$/;
const makeImageUpload = (fields) => multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields, fieldSize: 32 },
}).single('image');

const uploadImage = makeImageUpload(0);
const uploadDraft = makeImageUpload(1);

export function receiveProblemImage(req, res, next) {
  return receiveImage(req, res, next, uploadImage);
}

export function receiveDraftImage(req, res, next) {
  return receiveImage(req, res, next, uploadDraft);
}

function receiveImage(req, res, next, upload) {
  if (req.is('application/json')) return next();
  if (!req.is('multipart/form-data')) {
    return res.status(415).json({ error: 'Hãy gửi ảnh bằng multipart/form-data với trường image.' });
  }

  // The browser sends this request from the local page, including through Vite's proxy.
  const origin = req.get('origin');
  const localHost = ['127.0.0.1', 'localhost'].includes(req.hostname);
  if (origin && (!localHost || origin !== `http://${req.get('host')}`)) {
    return res.status(403).json({ error: 'Chỉ có thể tải ảnh từ ứng dụng trên máy này.' });
  }

  upload(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Ảnh vượt quá giới hạn 8 MB.' });
    }
    return res.status(400).json({ error: 'Hãy gửi đúng một tệp ảnh trong trường image.' });
  });
}

export function getImageFormat(buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  return null;
}

export async function saveProblemImage(buffer, extension, { processed = false } = {}) {
  const filename = `${processed ? 'processed_' : ''}${randomUUID()}.${extension}`;
  const diskPath = join(uploadDirectory, filename);
  await mkdir(uploadDirectory, { recursive: true });
  await writeFile(diskPath, buffer, { flag: 'wx' });
  return { diskPath, imagePath: `uploads/${filename}`, imageUrl: `/api/uploads/${filename}` };
}

function storedFilename(imagePath) {
  if (!imagePath?.startsWith('uploads/')) return null;
  const filename = imagePath.slice('uploads/'.length);
  return imageFilename.test(filename) ? filename : null;
}

export function getProblemImageUrl(imagePath) {
  const filename = storedFilename(imagePath);
  return filename ? `/api/uploads/${filename}` : null;
}

export async function readOriginalImage(imagePath) {
  const filename = storedFilename(imagePath);
  if (!filename || filename.startsWith('processed_')) return null;
  try {
    return await readFile(join(uploadDirectory, filename));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function removeProcessedImage(imagePath) {
  const filename = storedFilename(imagePath);
  if (filename?.startsWith('processed_')) await rm(join(uploadDirectory, filename), { force: true });
}

export function serveProblemImage(req, res, next) {
  const { filename } = req.params;
  if (!imageFilename.test(filename)) return next();

  res.set('X-Content-Type-Options', 'nosniff');
  res.sendFile(filename, { root: uploadDirectory }, (error) => {
    if (error?.status === 404) return next();
    if (error) next(error);
  });
}
