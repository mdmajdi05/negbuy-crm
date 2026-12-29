-- CRM Multi-Database PostgreSQL Schema Migration (001_crm_multidb.sql)
-- Idempotent migration for selectable CRM modules (Leads & Tasks) + status/attribution tracking.
-- Does NOT modify existing Mail Server tables.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS crm_schema_migrations (
  id text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm_leads (
  id text PRIMARY KEY,
  name text NOT NULL,
  first_name text,
  last_name text,
  email text NOT NULL,
  phone text,
  company text,
  website text,
  country text,
  state text,
  city text,
  product text,
  part_number text,
  quantity integer,
  budget text,
  subject text,
  message text,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'NEW',
  priority text NOT NULL DEFAULT 'MEDIUM',
  department text NOT NULL DEFAULT 'SALES',
  source_type text NOT NULL DEFAULT 'MANUAL',
  website_id text,
  website_domain text,
  website_name text,
  form_id text,
  form_name text,
  integration_id text,
  submission_id text,
  landing_page_url text,
  referrer_url text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,
  first_touch jsonb,
  last_touch jsonb,
  assigned_team_id text,
  assigned_user_id text,
  follow_up_date timestamptz,
  is_duplicate boolean NOT NULL DEFAULT false,
  duplicate_of_id text,
  spam_score integer NOT NULL DEFAULT 0,
  risk_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  assignment_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  status_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_leads_created_idx ON crm_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS crm_leads_email_idx ON crm_leads (lower(email));
CREATE INDEX IF NOT EXISTS crm_leads_status_idx ON crm_leads (status);
CREATE INDEX IF NOT EXISTS crm_leads_website_idx ON crm_leads (website_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_leads_assignee_idx ON crm_leads (assigned_user_id);

CREATE TABLE IF NOT EXISTS crm_tasks (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'TODO',
  priority text NOT NULL DEFAULT 'MEDIUM',
  due_date text,
  assignee_id text NOT NULL,
  team_id text,
  email_id text,
  lead_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_tasks_assignee_idx ON crm_tasks (assignee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_tasks_status_idx ON crm_tasks (status);

INSERT INTO crm_schema_migrations (id) VALUES ('001_crm_multidb')
ON CONFLICT (id) DO NOTHING;

COMMIT;
