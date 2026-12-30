BEGIN;

-- 002_domain_ses_routing.sql
-- Adds centralized Amazon SES configuration and optional domain-wise outbound routing.
-- All existing and newly added domains default strictly to 'POSTFIX'.
-- Idempotent and safe to run multiple times. Do NOT modify migration 001.

ALTER TABLE domains
  ADD COLUMN IF NOT EXISTS outbound_mode text NOT NULL DEFAULT 'POSTFIX'
    CHECK (outbound_mode IN ('POSTFIX', 'SES')),
  ADD COLUMN IF NOT EXISTS ses_identity_status text NOT NULL DEFAULT 'not_started'
    CHECK (ses_identity_status IN ('not_started', 'pending', 'verified', 'failed', 'temporary_failure')),
  ADD COLUMN IF NOT EXISTS ses_dkim_status text NOT NULL DEFAULT 'not_started'
    CHECK (ses_dkim_status IN ('not_started', 'pending', 'verified', 'failed', 'temporary_failure')),
  ADD COLUMN IF NOT EXISTS ses_dkim_tokens text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS ses_identity_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS ses_last_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS ses_setup_error text;

-- Guarantee every pre-existing domain stays on POSTFIX unless explicitly enabled by an admin.
UPDATE domains
SET outbound_mode = 'POSTFIX'
WHERE outbound_mode IS NULL;

-- Centralized global Amazon SES settings (one AWS account, one region, one SMTP credential pair).
-- SMTP credentials are encrypted at rest with AES-256-GCM using MAIL_SES_ENCRYPTION_KEY.
CREATE TABLE IF NOT EXISTS ses_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  aws_region text,
  smtp_username_encrypted text,
  smtp_password_encrypted text,
  smtp_username_hint text,
  credentials_configured boolean NOT NULL DEFAULT false,
  connection_status text NOT NULL DEFAULT 'not_configured'
    CHECK (connection_status IN ('not_configured', 'configured', 'healthy', 'failed')),
  connection_error text,
  last_tested_at timestamptz,
  config_version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

INSERT INTO ses_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Least-privilege grants for the mailapp database role (matches migration 001 convention).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailapp') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ses_settings TO mailapp;
  END IF;
END $$;

COMMIT;
