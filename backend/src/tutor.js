import { generateSolutionSteps, generateTutorReply } from '../services/tutorService.js';

function tutorError(status, message) {
  return Object.assign(new Error(message), { status });
}

function readMode(body, fallback) {
  const mode = body?.mode === undefined ? fallback : body.mode;
  if (mode !== 'hint' && mode !== 'full') {
    throw tutorError(400, 'Chế độ phải là hint hoặc full.');
  }
  return mode;
}

function changedProblem() {
  return tutorError(409, 'Đề bài đã thay đổi. Hãy tải lại trang và thử lại.');
}

function requireConfirmed(problem, expectedRevision) {
  if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) {
    throw tutorError(400, 'Phiên bản đề bài không hợp lệ.');
  }
  if (expectedRevision !== undefined && expectedRevision !== problem.confirmed_revision) throw changedProblem();
  if (!problem.confirmed_text?.trim()) throw tutorError(409, 'Hãy xác nhận đề bài trước khi dùng gia sư.');
}

function hasCompleteSteps(steps, mode) {
  return steps.length >= 2 && (mode === 'hint' || steps.at(-1)?.status === 'conclusion');
}

export function createTutorHandlers(db) {
  const findWork = db.prepare('SELECT ocr_text FROM problems WHERE id = ? AND image_path IS NOT NULL');
  const getRevision = db.prepare('SELECT confirmed_revision FROM problems WHERE id = ?').pluck();
  const findSteps = db.prepare(`
    SELECT * FROM solution_steps WHERE problem_id = ? AND problem_revision = ?
    ORDER BY mode, step_number
  `);
  const findStepsByMode = db.prepare(`
    SELECT * FROM solution_steps WHERE problem_id = ? AND problem_revision = ? AND mode = ?
    ORDER BY step_number
  `);
  const findMessages = db.prepare(`
    SELECT * FROM chat_messages WHERE problem_id = ? AND problem_revision = ? ORDER BY id
  `);
  const findArchivedSteps = db.prepare(`
    SELECT * FROM solution_steps WHERE problem_id = ? AND problem_revision < ?
    ORDER BY problem_revision DESC, mode, step_number
  `);
  const findArchivedMessages = db.prepare(`
    SELECT * FROM chat_messages WHERE problem_id = ? AND problem_revision < ?
    ORDER BY problem_revision DESC, id
  `);
  const getLastMessageId = db.prepare(`
    SELECT id FROM chat_messages WHERE problem_id = ? AND problem_revision = ? ORDER BY id DESC LIMIT 1
  `).pluck();
  const insertStep = db.prepare(`
    INSERT INTO solution_steps (problem_id, problem_revision, mode, step_number, content, explanation, status)
    VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *
  `);
  const removeIncompleteSteps = db.prepare('DELETE FROM solution_steps WHERE problem_id = ? AND problem_revision = ? AND mode = ?');
  const insertMessage = db.prepare(`
    INSERT INTO chat_messages (problem_id, problem_revision, mode, step_number, role, content)
    VALUES (?, ?, ?, ?, ?, ?) RETURNING *
  `);

  const readContext = (id, revision) => ({
    solution_steps: findSteps.all(id, revision),
    chat_messages: findMessages.all(id, revision),
  });
  const getContext = db.transaction(readContext);

  const getHistory = db.transaction((id, revision) => {
    const sessions = new Map();
    const archivedRows = {
      solution_steps: findArchivedSteps.all(id, revision),
      chat_messages: findArchivedMessages.all(id, revision),
    };
    for (const [collection, rows] of Object.entries(archivedRows)) {
      for (const row of rows) {
        const archivedRevision = row.problem_revision;
        if (!sessions.has(archivedRevision)) {
          sessions.set(archivedRevision, { revision: archivedRevision, solution_steps: [], chat_messages: [] });
        }
        sessions.get(archivedRevision)[collection].push(row);
      }
    }
    return {
      ...readContext(id, revision),
      archived_sessions: [...sessions.values()].sort((left, right) => right.revision - left.revision),
    };
  });

  const saveSteps = db.transaction((id, revision, mode, steps) => {
    if (getRevision.get(id) !== revision) throw changedProblem();
    const existing = findStepsByMode.all(id, revision, mode);
    if (hasCompleteSteps(existing, mode)) return existing;
    if (existing.length) removeIncompleteSteps.run(id, revision, mode);
    return steps.map(({ content, explanation, status }, index) => insertStep.get(id, revision, mode, index + 1, content, explanation, status));
  });

  const saveTurn = db.transaction((id, revision, mode, stepNumber, lastMessageId, message, answer) => {
    if (getRevision.get(id) !== revision) throw changedProblem();
    if (getLastMessageId.get(id, revision) !== lastMessageId) {
      throw tutorError(409, 'Cuộc trò chuyện vừa cập nhật. Hãy tải lại trang và gửi lại câu hỏi.');
    }
    return {
      user_message: insertMessage.get(id, revision, mode, stepNumber, 'user', message),
      assistant_message: insertMessage.get(id, revision, mode, stepNumber, 'assistant', answer),
    };
  });

  async function solve(req, res) {
    const mode = readMode(req.body);
    requireConfirmed(req.problem, req.body?.revision);
    const { id, confirmed_text: text, confirmed_revision: revision } = req.problem;
    let steps = findStepsByMode.all(id, revision, mode);
    if (!hasCompleteSteps(steps, mode)) {
      const generated = await generateSolutionSteps(text, mode);
      steps = saveSteps.immediate(id, revision, mode, generated);
    }
    res.json({ problem_id: id, revision, mode, steps });
  }

  async function chat(req, res) {
    const mode = readMode(req.body, 'hint');
    requireConfirmed(req.problem, req.body?.revision);
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) throw tutorError(400, 'Hãy nhập câu hỏi hoặc bước làm của bạn.');

    const stepNumber = req.body?.step_number ?? null;
    if (stepNumber !== null && (!Number.isSafeInteger(stepNumber) || stepNumber < 1)) {
      throw tutorError(400, 'Số bước không hợp lệ.');
    }

    const { id, confirmed_text: problemText, confirmed_revision: revision } = req.problem;
    const { solution_steps: steps, chat_messages: history } = getContext(id, revision);
    if (stepNumber !== null && !steps.some((step) => step.mode === mode && step.step_number === stepNumber)) {
      throw tutorError(400, 'Bước đã chọn không có trong chế độ hiện tại.');
    }

    const workId = req.body?.work_id;
    let workText;
    if (workId !== undefined) {
      if (!Number.isSafeInteger(workId) || workId < 1) throw tutorError(400, 'Mã bản nháp không hợp lệ.');
      workText = findWork.get(workId)?.ocr_text?.trim();
      if (!workText) throw tutorError(422, 'Bản nháp chưa có nội dung đọc được. Hãy thử quét ảnh rõ hơn.');
    }
    const answer = await generateTutorReply({ problemText, steps, history, message, mode, stepNumber, workText });
    const savedMessage = workText ? `${message}\n\nBản chép từ ảnh nháp #${workId}\n${workText}` : message;
    const turn = saveTurn.immediate(id, revision, mode, stepNumber, history.at(-1)?.id, savedMessage, answer);
    res.json({ problem_id: id, revision, ...turn });
  }

  return { getHistory, solve, chat };
}
