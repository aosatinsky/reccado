-- 0037_agent_autosend.sql
-- Mailboxes whose owner lets agents send without approving each message.
--
-- A row is that permission and nothing else is: no row, a deleted row or a row
-- another owner made means every agent send waits for approval, as before. Only the
-- owner's web session writes here (src/api/agent-autosend-routes.ts); no MCP tool
-- does, so an agent cannot give itself the permission.
CREATE TABLE agent_autosend (
  mailbox_id TEXT PRIMARY KEY REFERENCES mailboxes(mailbox_id),
  -- Automatic sends in any 24 hours. Past it, sends ask for approval again.
  daily_limit INTEGER NOT NULL CHECK (daily_limit BETWEEN 1 AND 1000),
  enabled_by TEXT NOT NULL,
  enabled_at TEXT NOT NULL
);
