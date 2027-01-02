BEGIN;

-- 003_ses_aws_api_credentials.sql
-- Extends centralized ses_settings so Super Admin can manage AWS IAM API credentials
-- (encrypted with AES-256-GCM using MAIL_SES_ENCRYPTION_KEY) alongside existing SMTP credentials.
-- Preserves all existing SMTP settings, domains, and POSTFIX/SES routing untouched.
-- Idempotent and safe to run multiple times. Do NOT modify migrations 001 or 002.

ALTER TABLE ses_settings
  ADD COLUMN IF NOT EXISTS aws_access_key_id_encrypted text,
  ADD COLUMN IF NOT EXISTS aws_secret_access_key_encrypted text,
  ADD COLUMN IF NOT EXISTS aws_access_key_hint text,
  ADD COLUMN IF NOT EXISTS aws_credentials_configured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS aws_connection_status text NOT NULL DEFAULT 'not_configured',
  ADD COLUMN IF NOT EXISTS aws_last_tested_at timestamptz,
  ADD COLUMN IF NOT EXISTS aws_last_error text,
  ADD COLUMN IF NOT EXISTS aws_config_version integer NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ses_settings_aws_connection_status_check'
      AND conrelid = 'ses_settings'::regclass
  ) THEN
    ALTER TABLE ses_settings
      ADD CONSTRAINT ses_settings_aws_connection_status_check
      CHECK (aws_connection_status IN ('not_configured', 'configured', 'healthy', 'failed'));
  END IF;
END $$;

-- Re-assert least-privilege grants for mailapp (matches migrations 001 & 002).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailapp') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ses_settings TO mailapp;
  END IF;
END $$;

COMMIT;
