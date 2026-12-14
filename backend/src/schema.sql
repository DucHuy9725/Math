CREATE TABLE IF NOT EXISTS problems (
  id INTEGER PRIMARY KEY,
  image_path TEXT,
  ocr_text TEXT,
  confirmed_text TEXT,
  topic TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confidence_note TEXT,
  confirmed_revision INTEGER NOT NULL DEFAULT 1 CHECK (confirmed_revision > 0),
  needs_review INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1)),
  mistake_note TEXT,
  processed_image_path TEXT,
  detected_angle REAL,
  manual_angle REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS solution_steps (
  id INTEGER PRIMARY KEY,
  problem_id INTEGER NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  problem_revision INTEGER NOT NULL DEFAULT 1 CHECK (problem_revision > 0),
  mode TEXT NOT NULL DEFAULT 'full' CHECK (mode IN ('hint', 'full')),
  step_number INTEGER NOT NULL CHECK (step_number > 0),
  content TEXT NOT NULL,
  explanation TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  UNIQUE (problem_id, problem_revision, mode, step_number)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  problem_id INTEGER NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  problem_revision INTEGER NOT NULL DEFAULT 1 CHECK (problem_revision > 0),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  mode TEXT CHECK (mode IN ('hint', 'full')),
  step_number INTEGER CHECK (step_number > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_problem_id
  ON chat_messages(problem_id);

CREATE TABLE IF NOT EXISTS robot_events (
  id INTEGER PRIMARY KEY,
  problem_id INTEGER REFERENCES problems(id) ON DELETE SET NULL,
  state TEXT NOT NULL CHECK (state IN ('OBSERVING', 'NUDGING', 'TUTORING')),
  event_type TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mistake_patterns (
  id INTEGER PRIMARY KEY,
  problem_id INTEGER REFERENCES problems(id) ON DELETE SET NULL,
  error_type TEXT NOT NULL CHECK (error_type IN (
    'sign_error', 'domain_condition', 'integration_bounds', 'algebra_step', 'stuck_point', 'other_error'
  )),
  stuck_point TEXT NOT NULL,
  hint_given TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
