import express from 'express';
import { openDatabase } from './database.js';
import { createProblemsRouter } from './problems.js';
import { createRobotEventsRouter } from './robotEvents.js';
import { createMistakesRouter } from './draftChecks.js';
import { serveProblemImage } from './uploads.js';

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 5000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer from 1 to 65535');
}

const db = openDatabase();
const app = express();
const localHostnames = new Set([host, 'localhost']);
app.disable('x-powered-by');
app.use((req, res, next) => {
  if (!localHostnames.has(req.hostname?.toLowerCase())) {
    return res.status(403).json({ error: 'Hãy truy cập API qua localhost hoặc 127.0.0.1.' });
  }
  next();
});
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/problems', createProblemsRouter(db));
app.use('/api/robot/events', createRobotEventsRouter(db));
app.use('/api/mistakes', createMistakesRouter(db));
app.get('/api/uploads/:filename', serveProblemImage);
app.use((_req, res) => res.status(404).json({ error: 'Route not found' }));

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Dữ liệu gửi lên không phải JSON hợp lệ. Hãy thử lại.' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Dữ liệu JSON vượt quá giới hạn 100 KB.' });
  }
  const clientError = error.status >= 400 && error.status < 500;
  const exposedServerError = error.expose && error.status >= 500 && error.status < 600;
  if (clientError || exposedServerError) {
    return res.status(error.status).json({ error: error.message, code: error.expose ? error.code : undefined });
  }
  console.error(error);
  res.status(500).json({ error: 'Máy chủ gặp lỗi. Hãy thử lại hoặc kiểm tra terminal backend.' });
});

const server = app.listen(port, host, () => {
  console.log(`API listening at http://${host}:${port}`);
});

server.on('error', (error) => {
  db.close();
  console.error(error.message);
  process.exitCode = 1;
});
