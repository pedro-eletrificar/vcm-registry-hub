-- vcm-registry-hub: base schema
-- CDOP v2.1.0 core tables + ICVCM CCP extension columns
--
-- Design notes:
--   - Each table maps directly to one CDOP schema object; ICVCM extension
--     fields are co-located in the same table (no joins for the common case)
--   - source_registry + source_project_id form a stable natural key across
--     all four registries; internal UUIDs are used for FK references
--   - All ICVCM-extension columns are nullable so legacy rows ingested before
--     the enrichment job runs remain valid
--   - Text search index on project_name for the /v2/projects?q= endpoint

-- ─── Extensions ───────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pg_trgm;  -- for text similarity search

-- ─── Enumerations ─────────────────────────────────────────────────────────────

CREATE TYPE registry_id AS ENUM ('verra', 'gold_standard', 'acr', 'car');

CREATE TYPE credit_status AS ENUM (
  'issued', 'retired', 'cancelled', 'buffer', 'pending', 'suspended'
);

-- ICVCM Criterion 2.1(a.2): standardised retirement purpose vocabulary
CREATE TYPE retirement_purpose AS ENUM (
  'voluntary_offsetting',
  'net_zero_claim',
  'compliance_offsetting',
  'domestic_policy',
  'donation',
  'permanent_retirement',
  'buffer_replacement',
  'erroneous_issuance_remedy',
  'other'
);

-- ICVCM Criterion 2.1(a.1): who is making the offsetting claim
CREATE TYPE beneficial_owner_type AS ENUM (
  'corporation',
  'financial_institution',
  'government',
  'ngo',
  'individual',
  'airline',       -- CORSIA compliance
  'other'
);

-- ─── projects ─────────────────────────────────────────────────────────────────
-- Corresponds to CDOP Project_Approach_Details (PAD) + Location_Details

CREATE TABLE projects (
  id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  source_registry             registry_id NOT NULL,
  source_project_id           TEXT NOT NULL,

  -- CDOP PAD core fields
  project_name                TEXT NOT NULL,
  project_description         TEXT,
  project_design_document_url TEXT,
  current_registry_project_url TEXT,
  project_registration_date   DATE,
  crediting_program           TEXT,
  methodology_name            TEXT,
  methodology_version         TEXT,
  mitigation_type             TEXT,
  project_sector              TEXT,
  project_type                TEXT,
  project_status              TEXT,
  country_iso2                CHAR(2),
  project_developer_name      TEXT,

  -- ICVCM Criterion 3.1 — documentation completeness
  has_design_document         BOOLEAN NOT NULL DEFAULT FALSE,
  has_calculation_spreadsheet BOOLEAN NOT NULL DEFAULT FALSE,
  calculation_spreadsheet_url TEXT,
  has_monitoring_report       BOOLEAN NOT NULL DEFAULT FALSE,
  monitoring_report_url       TEXT,
  monitoring_report_date      DATE,
  has_validation_report       BOOLEAN NOT NULL DEFAULT FALSE,
  has_verification_report     BOOLEAN NOT NULL DEFAULT FALSE,
  has_stakeholder_consultation BOOLEAN NOT NULL DEFAULT FALSE,

  -- ICVCM program/category approval status
  ccp_approved_category       BOOLEAN,
  ccp_approval_date           DATE,
  ccp_label_eligible          BOOLEAN,
  is_legacy_credit            BOOLEAN NOT NULL DEFAULT TRUE,

  -- Computed documentation score (0–100); updated by enrichment job
  documentation_completeness_score INTEGER,
  documentation_last_assessed_at   TIMESTAMPTZ,

  -- Housekeeping
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  raw_csv_row                 JSONB,  -- the original CSV row for debugging

  CONSTRAINT projects_registry_id_uq UNIQUE (source_registry, source_project_id)
);

CREATE INDEX projects_country_idx ON projects (country_iso2);
CREATE INDEX projects_name_trgm_idx ON projects USING gin (project_name gin_trgm_ops);
CREATE INDEX projects_registry_idx ON projects (source_registry);
CREATE INDEX projects_ccp_idx ON projects (ccp_approved_category, is_legacy_credit);

-- ─── credits ──────────────────────────────────────────────────────────────────
-- Corresponds to CDOP Unit_Description

CREATE TABLE credits (
  id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id                  UUID NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  source_registry             registry_id NOT NULL,
  source_project_id           TEXT NOT NULL,

  -- CDOP Unit_Description core fields
  serial_number               TEXT,
  serial_block_start          TEXT,
  serial_block_end            TEXT,
  quantity                    BIGINT NOT NULL DEFAULT 0,
  vintage_year                SMALLINT,
  unit_type                   TEXT,
  status                      credit_status NOT NULL DEFAULT 'issued',

  -- Retirement tracking (CDOP id 142 + ICVCM Criterion 2.1 extensions)
  retirement_account_holder   TEXT,       -- the registry account holder
  retirement_date             DATE,
  retirement_purpose          retirement_purpose,            -- ICVCM Criterion 2.1(a.2)
  retirement_purpose_detail   TEXT,                          -- free-text from source
  beneficial_owner_name       TEXT,                          -- ICVCM Criterion 2.1(a.1)
  beneficial_owner_country    CHAR(2),                       -- ICVCM Criterion 2.1(a.1)
  beneficial_owner_type       beneficial_owner_type,         -- ICVCM Criterion 2.1(a.1)

  -- Corresponding adjustment (ICVCM Criterion 6.1)
  corresponding_adjustment_authorised BOOLEAN,

  -- Buffer pool membership (ICVCM Criterion 9.4)
  is_buffer_credit            BOOLEAN NOT NULL DEFAULT FALSE,
  buffer_vintage_year         SMALLINT,
  buffer_activity_type        TEXT,
  buffer_entry_date           DATE,
  buffer_release_date         DATE,
  buffer_release_reason       TEXT,

  -- Cross-registry deduplication (ICVCM Criterion 6.1)
  cad_trust_project_id        TEXT,
  double_issuance_flag        BOOLEAN,
  double_issuance_check_date  DATE,
  overlapping_registry        registry_id,

  -- Housekeeping
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  raw_csv_row                 JSONB
);

CREATE INDEX credits_project_idx ON credits (project_id);
CREATE INDEX credits_registry_project_idx ON credits (source_registry, source_project_id);
CREATE INDEX credits_vintage_idx ON credits (vintage_year);
CREATE INDEX credits_status_idx ON credits (status);
CREATE INDEX credits_retirement_purpose_idx ON credits (retirement_purpose);
CREATE INDEX credits_beneficial_owner_idx ON credits (beneficial_owner_name) WHERE beneficial_owner_name IS NOT NULL;
CREATE INDEX credits_buffer_idx ON credits (is_buffer_credit, buffer_vintage_year, buffer_activity_type) WHERE is_buffer_credit;
CREATE INDEX credits_double_issuance_idx ON credits (double_issuance_flag) WHERE double_issuance_flag = TRUE;

-- ─── missing_information_requests ─────────────────────────────────────────────
-- ICVCM Criterion 3.1(b): log of public requests for missing documentation

CREATE TABLE missing_information_requests (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id            UUID NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  request_date          DATE NOT NULL,
  information_requested TEXT NOT NULL,
  response_date         DATE,
  response_url          TEXT,
  status                TEXT NOT NULL DEFAULT 'open'
                          CHECK (status IN ('open', 'responded', 'closed_no_response')),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX mir_project_idx ON missing_information_requests (project_id);
CREATE INDEX mir_status_idx ON missing_information_requests (status) WHERE status = 'open';

-- ─── ccp_category_approvals ───────────────────────────────────────────────────
-- Reference table: which ICVCM categories have been approved and when.
-- Used to populate ccp_approved_category and ccp_label_eligible on projects.

CREATE TABLE ccp_category_approvals (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  registry        registry_id NOT NULL,
  category_name   TEXT NOT NULL,
  approval_date   DATE NOT NULL,
  ccp_label       TEXT,              -- e.g. "CCP-Approved"
  source_url      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ccp_registry_category_uq UNIQUE (registry, category_name)
);

-- ─── ingestion_runs ───────────────────────────────────────────────────────────
-- Audit log for each ingest cycle

CREATE TABLE ingestion_runs (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  registry        registry_id NOT NULL,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at     TIMESTAMPTZ,
  status          TEXT NOT NULL DEFAULT 'running'
                    CHECK (status IN ('running', 'completed', 'failed')),
  projects_upserted   INTEGER,
  credits_upserted    INTEGER,
  error_message   TEXT,
  source_file     TEXT   -- path or URL of the ingested CSV
);

-- ─── updated_at trigger ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER projects_updated_at
  BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER credits_updated_at
  BEFORE UPDATE ON credits
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
