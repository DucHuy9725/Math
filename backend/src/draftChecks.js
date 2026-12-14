import { Router } from 'express';
import { diagnoseDraft } from '../services/draftDiagnosis.js';
import { normalizeProblemImage, prepareNotebookRegion } from '../services/imageNormalization.js';
import { getImageFormat } from './uploads.js';

export function createDraftChecker(db) {
  const getRevision = db.prepare('SELECT confirmed_revision FROM problems WHERE id = ?').pluck();
  const storeMistake = db.prepare(`
    INSERT INTO mistake_patterns (problem_id, error_type, stuck_point, hint_given)
    VALUES (?, ?, ?, ?) RETURNING id
  `).pluck();
  const storeEvent = db.prepare(`
    INSERT INTO robot_events (problem_id, state, event_type, detail) VALUES (?, ?, ?, ?)
  `);
  const save = db.transaction((problem, result, source) => {
    if (getRevision.get(problem.id) !== problem.confirmed_revision) {
      throw Object.assign(new Error('Đề bài vừa thay đổi. Hãy mở đề đã xác nhận và thử lại.'), { status: 409 });
    }
    const patternId = result.error_type ? storeMistake.get(problem.id, result.error_type, result.error_step, result.hint) : null;
    const state = source === 'auto_watch' ? 'NUDGING' : 'TUTORING';
    storeEvent.run(problem.id, state, 'draft_checked', [source, result.status, result.error_type].filter(Boolean).join(' · '));
    return patternId;
  });

  return async (req, res) => {
    const problem = req.problem;
    if (!problem.confirmed_text?.trim()) return res.status(409).json({ error: 'Hãy xác nhận đề bài trước khi kiểm tra bài nháp.' });

    const source = req.body?.triggerSource ?? 'manual';
    if (source !== 'manual' && source !== 'auto_watch') {
      return res.status(400).json({ error: 'Nguồn kiểm tra bài nháp không hợp lệ.' });
    }
    const original = req.file?.buffer;
    const draftText = typeof req.body?.draftText === 'string' ? req.body.draftText.trim() : '';
    if ((!original && !draftText) || (original && draftText)) {
      return res.status(400).json({ error: 'Hãy gửi một ảnh hoặc nhập nội dung bài nháp.' });
    }
    if (draftText.length > 12_000) return res.status(400).json({ error: 'Bài nháp văn bản vượt quá 12.000 ký tự.' });
    if (original && !getImageFormat(original)) return res.status(415).json({ error: 'Hãy chọn ảnh JPG, PNG hoặc WebP.' });

    const controller = new AbortController();
    const onClose = () => controller.abort();
    res.once('close', onClose);
    try {
      let image;
      if (original) {
        image = source === 'auto_watch'
          ? await prepareNotebookRegion(original)
          : (await normalizeProblemImage(original, { signal: controller.signal })).buffer;
      }
      if (controller.signal.aborted) return;
      const result = await diagnoseDraft({ problemText: problem.confirmed_text, draftText, image, source, signal: controller.signal });
      if (controller.signal.aborted) return;
      const mistakeId = save.immediate(problem, result, source);
      res.json({ ...result, problem_id: problem.id, triggerSource: source, mistake_id: mistakeId });
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      res.off('close', onClose);
    }
  };
}

export function createMistakesRouter(db) {
  const router = Router();
  const mostCommon = db.prepare(`
    SELECT error_type, COUNT(*) AS count FROM mistake_patterns
    GROUP BY error_type ORDER BY count DESC, error_type
  `);
  const recent = db.prepare('SELECT * FROM mistake_patterns ORDER BY id DESC LIMIT ?');

  router.get('/', (req, res) => {
    const limit = req.query.limit ?? '10';
    if (typeof limit !== 'string' || !/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > 100) {
      return res.status(400).json({ error: 'Giới hạn thống kê phải từ 1 đến 100.' });
    }
    res.json({ most_common: mostCommon.all(), recent: recent.all(Number(limit)) });
  });
  return router;
}
