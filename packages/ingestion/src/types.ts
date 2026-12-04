/**
 * Shared types for the registry ingestion layer.
 *
 * Each registry ingestor transforms its native CSV row into a NormalisedProject
 * and zero or more NormalisedCredit records. These are then stored in the DB
 * and served through the CDOP + ICVCM extension API.
 */

// ─── CDOP core + ICVCM extension ─────────────────────────────────────────────

export interface NormalisedProject {
  // PAD — Project Approach & Details (CDOP field IDs in comments)
  source_registry: RegistryId;         // id 82 origin_registry
  source_project_id: string;           // id 56 project_id
  project_name: string;                // id 54
  project_description: string | null;  // id 57
  project_design_document_url: string | null; // id 58
  current_registry_project_url: string | null; // id 65
  project_registration_date: string | null;    // id 69, ISO date
  crediting_program: string | null;    // id 44 crediting_program_name
  methodology_name: string | null;     // id 50
  methodology_version: string | null;  // id 51
  mitigation_type: string | null;      // id 62
  project_sector: string | null;       // id 63
  project_type: string | null;         // id 64
  project_status: string | null;       // id 66
  country_iso2: string | null;         // from Location_Details
  project_developer_name: string | null; // id 73

  // ICVCM — Criterion 3.1 documentation completeness
  has_design_document: boolean;
  has_calculation_spreadsheet: boolean;
  calculation_spreadsheet_url: string | null;
  has_monitoring_report: boolean;
  monitoring_report_url: string | null;
  has_validation_report: boolean;
  has_verification_report: boolean;
  has_stakeholder_consultation: boolean;
  ccp_approved_category: boolean | null;
  is_legacy_credit: boolean; // issued before 2023
}

export interface NormalisedCredit {
  source_registry: RegistryId;
  source_project_id: string;
  serial_number: string | null;        // id 144
  serial_block_start: string | null;   // id 152
  serial_block_end: string | null;     // id 151
  quantity: number;                    // id 150 (tCO2e)
  vintage_year: number;                // id 153
  unit_type: string | null;            // id 149 (VCU, CRT, etc.)
  status: CreditStatus;               // id 146

  // Retirement (Criterion 2.1)
  retirement_account_holder: string | null;  // id 142 retirement_beneficiary (account holder)
  retirement_date: string | null;
  retirement_purpose: RetirementPurpose | null;         // ICVCM extension
  retirement_purpose_detail: string | null;             // ICVCM extension
  beneficial_owner_name: string | null;                 // ICVCM extension (Criterion 2.1(a.1))
  beneficial_owner_country: string | null;              // ICVCM extension

  // Buffer pool (Criterion 9.4) — for reversal-risk credits held in buffer
  is_buffer_credit: boolean;
  buffer_vintage_year: number | null;
  buffer_activity_type: string | null;
  buffer_entry_date: string | null;

  // Cross-registry deduplication (Criterion 6.1)
  cad_trust_project_id: string | null;
}

// ─── Enumerations ─────────────────────────────────────────────────────────────

export type RegistryId = "verra" | "gold_standard" | "acr" | "car";

export type CreditStatus =
  | "issued"
  | "retired"
  | "cancelled"
  | "buffer"
  | "pending"
  | "suspended";

/** Standardised vocabulary for retirement purpose (Criterion 2.1(a.2)) */
export type RetirementPurpose =
  | "voluntary_offsetting"     // general voluntary claim, beneficial owner unspecified
  | "net_zero_claim"           // SBTi, net-zero target, or equivalent commitment
  | "compliance_offsetting"    // CORSIA, EU ETS, or other regulated scheme
  | "domestic_policy"          // host-country domestic compliance
  | "donation"                 // donated for public benefit, no commercial claim
  | "permanent_retirement"     // permanent cancellation, no claim
  | "buffer_replacement"       // replacing reversed buffer credits
  | "erroneous_issuance_remedy"
  | "other";
