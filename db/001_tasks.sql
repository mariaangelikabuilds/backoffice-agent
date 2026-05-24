CREATE TABLE IF NOT EXISTS tasks (
  id          BIGSERIAL PRIMARY KEY,
  task_type   TEXT NOT NULL,
  source_email_id TEXT NOT NULL,
  state       TEXT NOT NULL DEFAULT 'draft'
    CHECK (state IN ('draft', 'awaiting_approval', 'approved', 'rejected', 'sent', 'failed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS tasks_state ON tasks (state);
CREATE INDEX IF NOT EXISTS tasks_created_at ON tasks (created_at DESC);
