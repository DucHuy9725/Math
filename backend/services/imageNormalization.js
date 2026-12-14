import sharp from 'sharp';
import { detectReadingDirection } from './aiService.js';

const maxInputPixels = 32_000_000;
const maxSide = 1900;
const white = '#ffffff';

export function wrapAngle(angle) {
  const clockwise = ((angle % 360) + 360) % 360;
  return clockwise > 180 ? clockwise - 360 : clockwise;
}

async function decodeImage(buffer) {
  try {
    return await sharp(buffer, { limitInputPixels: maxInputPixels })
      .autoOrient().flatten({ background: white })
      .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  } catch {
    throw Object.assign(new Error('Không mở được ảnh. Hãy chọn ảnh JPG, PNG hoặc WebP hợp lệ, tối đa 32 megapixel.'), { status: 422 });
  }
}

function inkPoints(data, width, height) {
  const stride = width + 1;
  const area = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      sum += data[y * width + x];
      area[(y + 1) * stride + x + 1] = area[y * stride + x + 1] + sum;
    }
  }

  const points = [];
  const radius = 5;
  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      const left = x - radius;
      const right = x + radius + 1;
      const top = (y - radius) * stride;
      const bottom = (y + radius + 1) * stride;
      const localMean = (area[bottom + right] - area[top + right] - area[bottom + left] + area[top + left]) / 121;
      const contrast = localMean - data[y * width + x];
      if (contrast >= 10) points.push([x - width / 2, y - height / 2, Math.min(contrast, 65)]);
    }
  }
  return points;
}

export async function estimateDeskew(image) {
  const { data, info } = await sharp(image).resize(360, 360, { fit: 'inside', withoutEnlargement: true })
    .greyscale().raw().toBuffer({ resolveWithObject: true });
  const points = inkPoints(data, info.width, info.height);
  if (points.length < 90) return 0;

  const radius = Math.ceil(Math.hypot(info.width, info.height) / 2) + 2;
  function score(angle) {
    const radians = angle * Math.PI / 180;
    const sine = Math.sin(radians);
    const cosine = Math.cos(radians);
    const rows = new Float64Array(2 * radius);
    const columns = new Float64Array(2 * radius);
    for (const [x, y, weight] of points) {
      rows[Math.round(sine * x + cosine * y) + radius] += weight;
      columns[Math.round(cosine * x - sine * y) + radius] += weight;
    }
    // One of the projections can represent the text lines before the reading direction is known.
    const energy = (bins) => bins.reduce((sum, count) => sum + count * count, 0);
    return Math.max(energy(rows), energy(columns));
  }

  const zeroScore = score(0);
  let bestAngle = 0;
  let bestScore = zeroScore;
  function consider(angle) {
    const value = score(angle);
    if (value > bestScore) { bestScore = value; bestAngle = angle; }
  }
  for (let angle = -45; angle < 45; angle += 3) consider(angle);
  const coarse = bestAngle;
  for (let offset = -2.5; offset <= 2.5; offset += 0.5) consider(coarse + offset);
  if (bestScore < zeroScore * 1.04) return 0;
  return ((bestAngle + 45 + 90) % 90) - 45;
}

async function enhance(image, angle) {
  const { data, info } = await sharp(image).rotate(angle, { background: white }).greyscale().raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const raw = { width, height, channels: 1 };
  const thumbnail = await sharp(data, { raw }).resize(64, 64, { fit: 'inside' }).blur(2).png().toBuffer();
  const background = await sharp(thumbnail).resize(width, height, { fit: 'fill' }).greyscale().raw().toBuffer();
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const lighting = Math.max(0, Math.min(36, (247 - background[index]) * 0.7));
      data[index] = Math.round(Math.min(255, Math.max(0, 255 - (255 - data[index] - lighting) * 1.08)));
      if (data[index] >= 240) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }

  const output = sharp(data, { raw });
  if (right >= left && bottom >= top) {
    const margin = Math.max(12, Math.round(Math.min(width, height) * 0.045));
    left = Math.max(0, left - margin);
    top = Math.max(0, top - margin);
    output.extract({ left, top, width: Math.min(width, right + margin + 1) - left, height: Math.min(height, bottom + margin + 1) - top });
  }
  return output.resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
}

export async function normalizeProblemImage(original, { signal } = {}) {
  const image = await decodeImage(original);
  const deskew = await estimateDeskew(image);
  const candidates = await Promise.all([0, 90, 180, 270].map((angle) => (
    sharp(image).rotate(deskew + angle, { background: white }).resize(620, 620, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 84 }).toBuffer()
  )));
  signal?.throwIfAborted();
  const direction = await detectReadingDirection(candidates, signal);
  const angle = wrapAngle(deskew + (direction ?? 0));
  return { buffer: await enhance(image, angle), angle, uncertain: direction === null };
}

export async function prepareNotebookRegion(original) {
  const image = await decodeImage(original);
  return enhance(image, await estimateDeskew(image));
}

export async function rotateProblemImage(original, totalAngle) {
  return enhance(await decodeImage(original), totalAngle);
}
