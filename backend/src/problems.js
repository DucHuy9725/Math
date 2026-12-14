import { rm } from 'node:fs/promises';
import { Router } from 'express';
import { transcribeProblemImage } from '../services/aiService.js';
import { suggestFromNotebook } from '../services/autoNudge.js';
import { normalizeProblemImage, rotateProblemImage, wrapAngle } from '../services/imageNormalization.js';
import { createTutorHandlers } from './tutor.js';
import { createDraftChecker } from './draftChecks.js';
import { getImageFormat, getProblemImageUrl, readOriginalImage, receiveDraftImage, receiveProblemImage, removeProcessedImage, saveProblemImage } from './uploads.js';

const maxNoteLength = 500;
const selectProblems = `
  SELECT problems.*, EXISTS (
    SELECT 1 FROM solution_steps
    WHERE problem_id = problems.id AND problem_revision = problems.confirmed_revision
      AND mode = 'full' AND status = 'conclusion'
  ) AS is_solved
  FROM problems
`;

function formatProblem(problem) {
  return {
    ...problem,
    is_solved: Boolean(problem.is_solved),
    needs_review: Boolean(problem.needs_review),
    image_url: getProblemImageUrl(problem.image_path),
    processed_image_url: getProblemImageUrl(problem.processed_image_path),
  };
}

function readText(value, field, { required = false } = {}) {
  if (value === undefined && !required) return null;

  if (typeof value !== 'string' || !value.trim()) {
    throw Object.assign(new Error(`${field} must be a non-empty string`), { status: 400 });
  }

  return value.trim();
}

function requireJson(req, res, next) {
  if (req.is('application/json') === false) {
    return res.status(415).json({ error: 'Hãy gửi dữ liệu với Content-Type là application/json.' });
  }
  next();
}

export function createProblemsRouter(db) {
  const router = Router();
  const tutor = createTutorHandlers(db);
  const listProblems = db.prepare(`${selectProblems} ORDER BY problems.id DESC`);
  const findProblem = db.prepare(`${selectProblems} WHERE problems.id = ?`);
  const insertProblem = db.prepare(`
    INSERT INTO problems (image_path, ocr_text, topic, confidence_note, processed_image_path, detected_angle)
    VALUES (?, ?, ?, ?, ?, ?)
    RETURNING *
  `);
  const updateProcessed = db.prepare(`
    UPDATE problems SET processed_image_path = @processed, manual_angle = @angle,
      ocr_text = @ocr_text, confidence_note = @confidence_note
    WHERE id = @id AND processed_image_path IS @previous
    RETURNING *
  `);
  const updateProblem = db.prepare(`
    UPDATE problems SET
      confirmed_revision = CASE
        WHEN confirmed_text IS NOT NULL AND confirmed_text IS NOT @text THEN confirmed_revision + 1
        ELSE confirmed_revision
      END,
      confirmed_text = @text,
      topic = COALESCE(@topic, topic)
    WHERE id = @id
  `);
  const updateReview = db.prepare(`
    UPDATE problems SET
      needs_review = COALESCE(@needsReview, needs_review),
      mistake_note = CASE WHEN @hasNote THEN @note ELSE mistake_note END
    WHERE id = @id
    RETURNING id, needs_review, mistake_note
  `);

  function problemDetails(problem) {
    return {
      ...formatProblem(problem),
      ...tutor.getHistory(problem.id, problem.confirmed_revision),
    };
  }

  router.param('id', (req, res, next, value) => {
    const id = Number(value);
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(id)) {
      return res.status(400).json({ error: 'Mã bài toán không hợp lệ.' });
    }

    req.problem = findProblem.get(id);
    if (!req.problem) return res.status(404).json({ error: 'Không tìm thấy bài toán này.' });
    next();
  });

  router.get('/', (_req, res) => {
    res.json(listProblems.all().map(formatProblem));
  });

  router.post('/scan', receiveProblemImage, async (req, res) => {
    if (req.is('application/json')) {
      // Keep accepting manually entered drafts from the Step 1 API.
      const imagePath = readText(req.body?.image_path, 'image_path');
      const ocrText = readText(req.body?.ocr_text, 'ocr_text');
      const topic = readText(req.body?.topic, 'topic');
      if (!imagePath && !ocrText) {
        return res.status(400).json({ error: 'Provide image_path or ocr_text' });
      }

      const problem = formatProblem(insertProblem.get(imagePath, ocrText, topic, null, null, null));
      return res.status(201).location(`/api/problems/${problem.id}`).json(problem);
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Hãy chọn một ảnh đề bài.' });
    }
    const format = getImageFormat(req.file.buffer);
    if (!format) {
      return res.status(415).json({ error: 'Hãy chọn ảnh định dạng JPG, PNG hoặc WebP hợp lệ.' });
    }

    const normalized = await normalizeProblemImage(req.file.buffer);
    const transcription = await transcribeProblemImage(normalized.buffer, 'image/jpeg');
    if (normalized.uncertain) {
      transcription.confidence_note = ['Chưa chắc chiều đọc của ảnh. Hãy đối chiếu và xoay tay nếu cần.', transcription.confidence_note].filter(Boolean).join(' ');
    }
    const files = [];
    let problem;
    try {
      const original = await saveProblemImage(req.file.buffer, format.extension);
      files.push(original.diskPath);
      const processed = await saveProblemImage(normalized.buffer, 'jpg', { processed: true });
      files.push(processed.diskPath);
      problem = formatProblem(insertProblem.get(original.imagePath, transcription.ocr_text, null, transcription.confidence_note,
        processed.imagePath, normalized.angle));
    } catch (error) {
      await Promise.allSettled(files.map((path) => rm(path, { force: true })));
      throw error;
    }

    res.status(201).location(`/api/problems/${problem.id}`).json({
      id: problem.id,
      image_url: problem.image_url,
      processed_image_url: problem.processed_image_url,
      detected_angle: problem.detected_angle,
      manual_angle: problem.manual_angle,
      ...transcription,
    });
  });

  router.post('/:id/rotate', requireJson, async (req, res) => {
    const offset = req.body?.angle;
    if (!Number.isInteger(offset) || offset === 0 || offset <= -360 || offset >= 360 || offset % 15 !== 0) {
      return res.status(400).json({ error: 'Góc chỉnh phải là bội số khác 0 của 15°, trong khoảng −360° đến +360°.' });
    }
    const { id, image_path: source, processed_image_path: previous, detected_angle: detected, manual_angle: manual } = req.problem;
    const original = await readOriginalImage(source);
    if (!original) return res.status(404).json({ error: 'Không tìm thấy ảnh gốc để xoay lại.' });

    const angle = wrapAngle(manual + offset);
    const buffer = await rotateProblemImage(original, wrapAngle((detected ?? 0) + angle));
    const transcription = await transcribeProblemImage(buffer, 'image/jpeg');
    const processed = await saveProblemImage(buffer, 'jpg', { processed: true });
    let updated;
    try {
      updated = updateProcessed.get({ id, processed: processed.imagePath, previous, angle, ...transcription });
      if (!updated) throw Object.assign(new Error('Ảnh vừa được chỉnh ở nơi khác. Hãy mở lại bài rồi thử lại.'), { status: 409 });
    } catch (error) {
      await removeProcessedImage(processed.imagePath).catch((failure) => console.error(failure.message));
      throw error;
    }
    await removeProcessedImage(previous).catch((failure) => console.error(failure.message));
    res.json(formatProblem(updated));
  });

  router.get('/:id', (req, res) => {
    res.json(problemDetails(req.problem));
  });

  router.patch('/:id/confirm', requireJson, (req, res) => {
    const confirmedText = readText(req.body?.confirmed_text, 'confirmed_text', { required: true });
    const topic = readText(req.body?.topic, 'topic');
    const { id } = req.problem;
    updateProblem.run({ text: confirmedText, topic, id });
    res.json(problemDetails(findProblem.get(id)));
  });

  router.patch('/:id/flag', requireJson, (req, res) => {
    const body = req.body ?? {};
    const hasFlag = Object.hasOwn(body, 'needs_review');
    const hasNote = Object.hasOwn(body, 'mistake_note');
    if (!hasFlag && !hasNote) {
      return res.status(400).json({ error: 'Hãy gửi trạng thái cần ôn lại hoặc ghi chú lỗi sai.' });
    }
    if (hasFlag && typeof body.needs_review !== 'boolean') {
      return res.status(400).json({ error: 'Trạng thái cần ôn lại phải là true hoặc false.' });
    }
    if (hasNote && body.mistake_note !== null && typeof body.mistake_note !== 'string') {
      return res.status(400).json({ error: 'Ghi chú lỗi sai phải là văn bản hoặc null.' });
    }
    const note = body.mistake_note?.trim() || null;
    if (note && note.length > maxNoteLength) {
      return res.status(400).json({ error: `Ghi chú lỗi sai tối đa ${maxNoteLength} ký tự.` });
    }
    const updated = updateReview.get({
      id: req.problem.id,
      needsReview: hasFlag ? Number(body.needs_review) : null,
      hasNote: Number(hasNote),
      note,
    });
    res.json({ ...updated, needs_review: Boolean(updated.needs_review) });
  });

  router.post('/:id/solve', requireJson, tutor.solve);
  router.post('/:id/chat', requireJson, tutor.chat);
  router.post('/:id/check-draft', receiveDraftImage, createDraftChecker(db));
  router.post('/:id/auto-nudge', receiveProblemImage, async (req, res) => {
    const text = req.problem.confirmed_text?.trim();
    if (!text) return res.status(409).json({ error: 'Hãy xác nhận đề bài trước khi bật gợi ý tự động.' });
    const image = req.file?.buffer;
    const format = image && getImageFormat(image);
    if (!format) return res.status(400).json({ error: 'Hãy gửi một ảnh hợp lệ từ vùng vở.' });
    const controller = new AbortController();
    const onClose = () => controller.abort();
    res.once('close', onClose);
    try {
      const hint = await suggestFromNotebook(text, image, format.mimeType, controller.signal);
      if (!controller.signal.aborted) res.json({ hint });
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      res.off('close', onClose);
    }
  });

  return router;
}
