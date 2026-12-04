/**
 * ACR (American Carbon Registry) CSV → CDOP + ICVCM field mapping.
 *
 * Source: ICE GreenTrace API (greentrace.ice.com) — ACR migrated from APX in 2026.
 * Legacy APX columns are kept for backward compatibility with pre-migration exports.
 *
 * ICVCM gaps in source data:
 *   - retirement_purpose: not in GreenTrace public API; available in download (auth required)
 *   - beneficial_owner_name: not in public API
 *   - buffer pool: GreenTrace has a separate buffer-pool endpoint
 *   - serial numbers: GreenTrace API uses credit block ranges, not individual serials
 */

import type { NormalisedProject, NormalisedCredit, RetirementPurpose } from "../types.js";

/** ICE GreenTrace API row (current as of Dec 2026). */
export interface AcrGreenTraceProjectRow {
  projectId: string;            // "ACR1299"
  projectKey: string;           // internal GreenTrace key
  projectName: string;
  projectStatus: string;        // "ACTIVE", "INACTIVE", etc.
  projectMethodology: string;   // full protocol name
  projectType: string;          // "Ozone Depleting Substances", "Forests"…
  projectDeveloper: string;
  creditingProgram: string;     // "American Carbon Registry" or compliance program
  country: string;              // ISO 3166-1 alpha-2
  issuedCredits: number;
}

/** Legacy APX CSV row (pre-2026 exports). */
export interface AcrProjectRow {
  "Project ID": string;
  "Project Name": string;
  "Project Developer": string;
  "Protocol": string;
  "Project Type": string;
  "State/Country": string;
  "Project Status": string;
  "Registration Date": string;
  "Crediting Period Start": string;
  "Crediting Period End": string;
  "Total ERTs Issued": string;
  "Total ERTs Retired/Cancelled": string;
  "Total ERTs Buffered": string;
  "Project Link": string;
}

export interface AcrCreditRow {
  "Project ID": string;
  "Vintage": string;
  "ERTs Issued": string;
  "Serial Start": string;
  "Serial End": string;
  "Status": string;              // "Active", "Retired", "Cancelled", "Buffered"
  "Retirement Date": string;
  "Account Holder": string;
  "Retirement Reason": string;   // present but inconsistently filled
}

/** Map a GreenTrace API project row to the normalised schema. */
export function mapAcrGreenTraceProject(row: AcrGreenTraceProjectRow): NormalisedProject {
  return {
    source_registry: "acr",
    source_project_id: row.projectId?.trim(),
    project_name: row.projectName?.trim(),
    project_description: null,
    project_design_document_url: null,
    current_registry_project_url: row.projectKey
      ? `https://greentrace.ice.com/acr/projects/${row.projectKey}`
      : null,
    project_registration_date: null, // not in API; available in project detail
    crediting_program: row.creditingProgram?.trim() || "American Carbon Registry (ACR)",
    methodology_name: row.projectMethodology?.trim() || null,
    methodology_version: null,
    mitigation_type: row.projectType?.trim() || null,
    project_sector: null,
    project_type: row.projectType?.trim() || null,
    project_status: row.projectStatus?.trim() || null,
    country_iso2: row.country?.trim() || null,
    project_developer_name: row.projectDeveloper?.trim() || null,

    has_design_document: false,
    has_calculation_spreadsheet: false,
    calculation_spreadsheet_url: null,
    has_monitoring_report: false,
    monitoring_report_url: null,
    has_validation_report: false,
    has_verification_report: false,
    has_stakeholder_consultation: false,
    ccp_approved_category: null,
    is_legacy_credit: false,
  };
}

/** Map a legacy APX CSV project row to the normalised schema. */
export function mapAcrProject(row: AcrProjectRow): NormalisedProject {
  const hasLink = Boolean(row["Project Link"]?.trim());
  return {
    source_registry: "acr",
    source_project_id: row["Project ID"]?.trim(),
    project_name: row["Project Name"]?.trim(),
    project_description: null,
    project_design_document_url: null, // available via project page, not CSV
    current_registry_project_url: row["Project Link"]?.trim() || null,
    project_registration_date: parseDate(row["Registration Date"]),
    crediting_program: "American Carbon Registry (ACR)",
    methodology_name: row["Protocol"]?.trim() || null,
    methodology_version: null,
    mitigation_type: row["Project Type"]?.trim() || null,
    project_sector: null,
    project_type: row["Project Type"]?.trim() || null,
    project_status: row["Project Status"]?.trim() || null,
    country_iso2: parseStateCountry(row["State/Country"]),
    project_developer_name: row["Project Developer"]?.trim() || null,

    has_design_document: hasLink,
    has_calculation_spreadsheet: false,
    calculation_spreadsheet_url: null,
    has_monitoring_report: false,
    monitoring_report_url: null,
    has_validation_report: false,
    has_verification_report: false,
    has_stakeholder_consultation: false,
    ccp_approved_category: null,
    is_legacy_credit: isLegacy(row["Registration Date"]),
  };
}

export function mapAcrCredit(row: AcrCreditRow): NormalisedCredit {
  const isBuffer = row["Status"]?.toLowerCase().includes("buffer");
  return {
    source_registry: "acr",
    source_project_id: row["Project ID"]?.trim(),
    serial_number: null, // ACR serials are block-based
    serial_block_start: row["Serial Start"]?.trim() || null,
    serial_block_end: row["Serial End"]?.trim() || null,
    quantity: parseInt(row["ERTs Issued"] ?? "0", 10),
    vintage_year: parseInt(row["Vintage"] ?? "0", 10),
    unit_type: "ERT",
    status: normaliseCreditStatus(row["Status"]),

    retirement_account_holder: row["Account Holder"]?.trim() || null,
    retirement_date: parseDate(row["Retirement Date"]),
    retirement_purpose: mapRetirementReason(row["Retirement Reason"]),
    retirement_purpose_detail: row["Retirement Reason"]?.trim() || null,
    beneficial_owner_name: null,
    beneficial_owner_country: null,

    // ACR buffer credits identified by status; vintage/activity from project row
    is_buffer_credit: isBuffer,
    buffer_vintage_year: isBuffer ? parseInt(row["Vintage"] ?? "0", 10) : null,
    buffer_activity_type: null, // enriched from project type
    buffer_entry_date: null,

    cad_trust_project_id: null,
  };
}

function parseDate(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const mmddyyyy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mmddyyyy) return `${mmddyyyy[3]}-${mmddyyyy[1].padStart(2,"0")}-${mmddyyyy[2].padStart(2,"0")}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
  return null;
}

function isLegacy(reg: string | undefined): boolean {
  const d = parseDate(reg);
  return d ? d < "2023-01-01" : false;
}

function normaliseCreditStatus(raw: string | undefined) {
  const s = raw?.toLowerCase() ?? "";
  if (s === "active" || s === "issued") return "issued" as const;
  if (s.includes("retire")) return "retired" as const;
  if (s.includes("cancel")) return "cancelled" as const;
  if (s.includes("buffer")) return "buffer" as const;
  return "issued" as const;
}

function mapRetirementReason(raw: string | undefined): RetirementPurpose | null {
  if (!raw?.trim()) return null;
  const s = raw.toLowerCase();
  if (s.includes("net zero") || s.includes("net-zero")) return "net_zero_claim";
  if (s.includes("corsia") || s.includes("compliance")) return "compliance_offsetting";
  if (s.includes("donat")) return "donation";
  if (s.includes("buffer") || s.includes("reversal")) return "buffer_replacement";
  if (s.includes("voluntar") || s.includes("offset")) return "voluntary_offsetting";
  if (s.trim()) return "other";
  return null;
}

function parseStateCountry(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  // ACR format is often "State, Country" for US projects, or just country
  const parts = raw.split(",").map(p => p.trim());
  const country = parts[parts.length - 1];
  if (country === "United States" || country === "USA" || parts.length > 1) return "US";
  const map: Record<string, string> = {
    "Brazil": "BR", "Colombia": "CO", "Peru": "PE", "Kenya": "KE",
    "Canada": "CA", "Chile": "CL", "Mexico": "MX", "India": "IN",
  };
  return map[country] ?? null;
}
