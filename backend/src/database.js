import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const backendDirectory = fileURLToPath(new URL('../', import.meta.url));
const configuredPath = process.env.SQLITE_PATH ?? 'data/math-tutor.sqlite';
const databasePath = configuredPath === ':memory:'
  ? configuredPath
  : resolve(backendDirectory, configuredPath);

function addMissingColumns(db, table, definitions) {
  const columns = db.pragma(`table_info(${table})`);
  for (const [name, definition] of Object.entries(definitions)) {
    if (!columns.some((column) => column.name === name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
}

export function openDatabase() {
  if (databasePath !== ':memory:') {
    mkdirSync(dirname(databasePath), { recursive: true });
  }

  const db = new Database(databasePath);
  try {
    db.pragma('foreign_keys = ON');
    db.pragma('journal_mode = WAL');
    const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
    db.transaction(() => {
      const stepColumns = db.pragma('table_info(solution_steps)');
      const migrateSteps = stepColumns.length > 0 && !stepColumns.some(({ name }) => name === 'mode');
      if (migrateSteps) db.exec('ALTER TABLE solution_steps RENAME TO previous_solution_steps');

      db.exec(schema);
      addMissingColumns(db, 'problems', {
        confidence_note: 'TEXT',
        confirmed_revision: 'INTEGER NOT NULL DEFAULT 1 CHECK (confirmed_revision > 0)',
        needs_review: 'INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1))',
        mistake_note: 'TEXT',
        processed_image_path: 'TEXT',
        detected_angle: 'REAL',
        manual_angle: 'REAL NOT NULL DEFAULT 0',
      });
      addMissingColumns(db, 'chat_messages', {
        problem_revision: 'INTEGER NOT NULL DEFAULT 1 CHECK (problem_revision > 0)',
        mode: "TEXT CHECK (mode IN ('hint', 'full'))",
        step_number: 'INTEGER CHECK (step_number > 0)',
      });

      if (migrateSteps) {
        db.exec(`
          INSERT INTO solution_steps (id, problem_id, step_number, content, explanation, status)
          SELECT id, problem_id, step_number, content, explanation, status FROM previous_solution_steps;
          DROP TABLE previous_solution_steps;
        `);
      }
    }).immediate();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
