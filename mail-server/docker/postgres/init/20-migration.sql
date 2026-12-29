BEGIN;

ALTER TABLE domains
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending_dns','dns_verified','active','disabled','error')),
  ADD COLUMN IF NOT EXISTS provisioning_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS provisioning_error text,
  ADD COLUMN IF NOT EXISTS mail_hostname text,
  ADD COLUMN IF NOT EXISTS public_dkim_value text,
  ADD COLUMN IF NOT EXISTS dns_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
UPDATE domains SET status = CASE WHEN active THEN 'active' ELSE 'disabled' END WHERE status = 'active';

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by text,
  ADD COLUMN IF NOT EXISTS original_folder text,
  ADD COLUMN IF NOT EXISTS delivery_status text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS bounced_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_delivery_error text;
CREATE INDEX IF NOT EXISTS messages_scope_list ON messages (mailbox_id, received_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS messages_deleted_list ON messages (deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_delivery_status ON messages (delivery_status) WHERE direction = 'outbound';

CREATE TABLE IF NOT EXISTS domain_dns_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domain_id uuid NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  record_type text NOT NULL,
  host text NOT NULL,
  value text NOT NULL,
  priority integer,
  purpose text NOT NULL,
  source text NOT NULL DEFAULT 'generated',
  required boolean NOT NULL DEFAULT true,
  last_status text NOT NULL DEFAULT 'pending' CHECK (last_status IN ('pending','found','mismatch','error','not_configured')),
  observed_value text,
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(domain_id, record_type, host, value)
);

CREATE TABLE IF NOT EXISTS retention_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  retention_days integer NOT NULL DEFAULT 30 CHECK (retention_days BETWEEN 1 AND 3650),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
INSERT INTO retention_settings (id, enabled, retention_days) VALUES (1, false, 30) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS protected_senders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender citext NOT NULL UNIQUE,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id bigserial PRIMARY KEY,
  actor_id text NOT NULL DEFAULT 'system',
  actor_role text NOT NULL DEFAULT 'system',
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_resource ON audit_logs (resource_type, resource_id, created_at DESC);

CREATE TABLE IF NOT EXISTS mail_test_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  test_type text NOT NULL DEFAULT 'standard',
  mailbox_id uuid NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
  recipient text NOT NULL,
  expected_subject text NOT NULL,
  message_id text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','queued','passed','bounced','failed','expired')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
ALTER TABLE mail_test_runs ADD COLUMN IF NOT EXISTS test_type text NOT NULL DEFAULT 'standard';
CREATE INDEX IF NOT EXISTS mail_test_runs_status ON mail_test_runs (status, created_at DESC);
CREATE INDEX IF NOT EXISTS mail_test_runs_mailbox_type ON mail_test_runs (mailbox_id, test_type, created_at DESC);

CREATE TABLE IF NOT EXISTS delivery_events (
  id bigserial PRIMARY KEY,
  event_id text NOT NULL UNIQUE,
  message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
  provider_message_id text,
  event_type text NOT NULL,
  recipient text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  received_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure the mailapp database role has least-privilege access to all new tables and sequences.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailapp') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      domain_dns_records,
      retention_settings,
      protected_senders,
      audit_logs,
      mail_test_runs,
      delivery_events
    TO mailapp;

    GRANT USAGE, SELECT ON SEQUENCE
      audit_logs_id_seq,
      delivery_events_id_seq
    TO mailapp;
  END IF;
END $$;

COMMIT;
