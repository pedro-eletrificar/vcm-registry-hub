/**
 * Kysely type definitions mirroring the SQL schema in
 * supabase/migrations/0001_base.sql.
 *
 * Generated manually — run `kysely-codegen` or `kanel` to keep in sync
 * once the schema stabilises.
 */

import type { Generated, Insertable, Selectable, Updateable } from "kysely";

export type RegistryId = "verra" | "gold_standard" | "acr" | "car";
export type CreditStatus = "issued" | "retired" | "cancelled" | "buffer" | "pending" | "suspended";
export type RetirementPurpose =
  | "voluntary_offsetting" | "net_zero_claim" | "compliance_offsetting"
  | "domestic_policy" | "donation" | "permanent_retirement"
  | "buffer_replacement" | "erroneous_issuance_remedy" | "other";
export type BeneficialOwnerType =
  | "corporation" | "financial_institution" | "government"
  | "ngo" | "individual" | "airline" | "other";

export interface ProjectsTable {
  id: Generated<string>;
  source_registry: RegistryId;
  source_project_id: string;
  project_name: string;
  project_description: string | null;
  project_design_document_url: string | null;
  current_registry_project_url: string | null;
  project_registration_date: Date | null;
  crediting_program: string | null;
  methodology_name: string | null;
  methodology_version: string | null;
  mitigation_type: string | null;
  project_sector: string | null;
  project_type: string | null;
  project_status: string | null;
  country_iso2: string | null;
  project_developer_name: string | null;
  has_design_document: boolean;
  has_calculation_spreadsheet: boolean;
  calculation_spreadsheet_url: string | null;
  has_monitoring_report: boolean;
  monitoring_report_url: string | null;
  monitoring_report_date: Date | null;
  has_validation_report: boolean;
  has_verification_report: boolean;
  has_stakeholder_consultation: boolean;
  ccp_approved_category: boolean | null;
  ccp_approval_date: Date | null;
  ccp_label_eligible: boolean | null;
  is_legacy_credit: boolean;
  documentation_completeness_score: number | null;
  documentation_last_assessed_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  raw_csv_row: unknown | null;
}

export interface CreditsTable {
  id: Generated<string>;
  project_id: string;
  source_registry: RegistryId;
  source_project_id: string;
  serial_number: string | null;
  serial_block_start: string | null;
  serial_block_end: string | null;
  quantity: bigint;
  vintage_year: number | null;
  unit_type: string | null;
  status: CreditStatus;
  retirement_account_holder: string | null;
  retirement_date: Date | null;
  retirement_purpose: RetirementPurpose | null;
  retirement_purpose_detail: string | null;
  beneficial_owner_name: string | null;
  beneficial_owner_country: string | null;
  beneficial_owner_type: BeneficialOwnerType | null;
  corresponding_adjustment_authorised: boolean | null;
  is_buffer_credit: boolean;
  buffer_vintage_year: number | null;
  buffer_activity_type: string | null;
  buffer_entry_date: Date | null;
  buffer_release_date: Date | null;
  buffer_release_reason: string | null;
  cad_trust_project_id: string | null;
  double_issuance_flag: boolean | null;
  double_issuance_check_date: Date | null;
  overlapping_registry: RegistryId | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  raw_csv_row: unknown | null;
}

export interface MissingInformationRequestsTable {
  id: Generated<string>;
  project_id: string;
  request_date: Date;
  information_requested: string;
  response_date: Date | null;
  response_url: string | null;
  status: "open" | "responded" | "closed_no_response";
  created_at: Generated<Date>;
}

export interface CcpCategoryApprovalsTable {
  id: Generated<string>;
  registry: RegistryId;
  category_name: string;
  approval_date: Date;
  ccp_label: string | null;
  source_url: string | null;
  created_at: Generated<Date>;
}

export interface IngestionRunsTable {
  id: Generated<string>;
  registry: RegistryId;
  started_at: Generated<Date>;
  finished_at: Date | null;
  status: "running" | "completed" | "failed";
  projects_upserted: number | null;
  credits_upserted: number | null;
  error_message: string | null;
  source_file: string | null;
}

export interface DB {
  projects: ProjectsTable;
  credits: CreditsTable;
  missing_information_requests: MissingInformationRequestsTable;
  ccp_category_approvals: CcpCategoryApprovalsTable;
  ingestion_runs: IngestionRunsTable;
}

export type Project = Selectable<ProjectsTable>;
export type NewProject = Insertable<ProjectsTable>;
export type ProjectUpdate = Updateable<ProjectsTable>;
export type Credit = Selectable<CreditsTable>;
export type NewCredit = Insertable<CreditsTable>;
