import { rm } from 'node:fs/promises';
import { Router } from 'express';
import { transcribeProblemImage } from '../services/aiService.js';
import { createTutorHandlers } from './tutor.js';
import { getImageFormat, getProblemImageUrl, receiveProblemImage, saveProblemImage } from './uploads.js';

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
    INSERT INTO problems (image_path, ocr_text, topic, confidence_note)
    VALUES (?, ?, ?, ?)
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

      const problem = formatProblem(insertProblem.get(imagePath, ocrText, topic, null));
      return res.status(201).location(`/api/problems/${problem.id}`).json(problem);
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Hãy chọn một ảnh đề bài.' });
    }
    const format = getImageFormat(req.file.buffer);
    if (!format) {
      return res.status(415).json({ error: 'Hãy chọn ảnh định dạng JPG, PNG hoặc WebP hợp lệ.' });
    }

    const transcription = await transcribeProblemImage(req.file.buffer, format.mimeType);
    const { diskPath, imagePath, imageUrl } = await saveProblemImage(req.file.buffer, format.extension);
    let problem;
    try {
      problem = insertProblem.get(imagePath, transcription.ocr_text, null, transcription.confidence_note);
    } catch (error) {
      await rm(diskPath, { force: true }).catch((cleanupError) => console.error(cleanupError.message));
      throw error;
    }

    res.status(201).location(`/api/problems/${problem.id}`).json({
      id: problem.id,
      image_url: imageUrl,
      ...transcription,
    });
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

  return router;
}
