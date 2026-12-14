import { Router } from 'express';

const states = new Set(['OBSERVING', 'NUDGING', 'TUTORING']);

export function createRobotEventsRouter(db) {
  const router = Router();
  const recent = db.prepare('SELECT * FROM robot_events ORDER BY id DESC LIMIT ?');
  const add = db.prepare(`
    INSERT INTO robot_events (problem_id, state, event_type, detail) VALUES (?, ?, ?, ?) RETURNING *
  `);

  router.get('/', (req, res) => {
    const limit = req.query.limit ?? '30';
    if (typeof limit !== 'string' || !/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > 100) {
      return res.status(400).json({ error: 'Giới hạn nhật ký phải từ 1 đến 100.' });
    }
    res.json(recent.all(Number(limit)));
  });

  router.post('/', (req, res) => {
    if (req.is('application/json') === false) {
      return res.status(415).json({ error: 'Hãy gửi sự kiện dưới dạng JSON.' });
    }
    const { problem_id: problemId = null, state, event_type: type, detail = '' } = req.body ?? {};
    if (!states.has(state) || typeof type !== 'string' || (type !== 'AUTO_NUDGE_TRIGGERED' && !/^[a-z][a-z0-9_]{0,47}$/.test(type))
        || typeof detail !== 'string' || detail.length > 500
        || (problemId !== null && (!Number.isSafeInteger(problemId) || problemId < 1))) {
      return res.status(400).json({ error: 'Thông tin sự kiện robot không hợp lệ.' });
    }
    try {
      res.status(201).json(add.get(problemId, state, type, detail.trim()));
    } catch (error) {
      if (error.code !== 'SQLITE_CONSTRAINT_FOREIGNKEY') throw error;
      res.status(404).json({ error: 'Không tìm thấy bài học của sự kiện này.' });
    }
  });
  return router;
}
