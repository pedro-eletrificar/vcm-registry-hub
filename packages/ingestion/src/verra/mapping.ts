/**
 * Verra / VCS registry CSV → CDOP + ICVCM field mapping.
 *
 * Source: Verra Registry (registry.verra.org) — new S&P Global platform,
 * launched July 2026. Fields based on the publicly available CSV export
 * schema. Column names may change; the mapping below reflects the
 * December 2026 export format.
 *
 * ICVCM gaps in source data:
 *   - retirement_purpose: field exists but inconsistently populated
 *   - beneficial_owner_name: not in export; only account holder recorded
 *   - buffer pool ledger: pool totals only; no per-serial breakdown
 */

import type { NormalisedProject, NormalisedCredit, RetirementPurpose } from "../types.js";

// ─── Project-level mapping ────────────────────────────────────────────────────

/** Column names from Verra Registry project CSV export (December 2026 format) */
export interface VerraProjectRow {
  "ID": string;                        // → source_project_id
  "Name": string;                      // → project_name
  "Proponent": string;                 // → project_developer_name
  "Methodology": string;               // → methodology_name (VM0xxx)
  "Protocol": string;                  // alias for Methodology
  "Type": string;                      // → project_type / mitigation_type
  "AFOLU Activity": string;            // → mitigation_type (for AFOLU)
  "Sector": string;                    // → project_sector
  "Country/Area": string;              // → country_iso2 (needs lookup)
  "Status": string;                    // → project_status
  "Registration Date": string;         // → project_registration_date
  "Crediting Period Start": string;
  "Crediting Period End": string;
  "Total Credits Issued": string;      // numeric string
  "Total Credits Retired/Cancelled": string;
  "Total Credits Remaining": string;
  "Registry Link": string;             // → current_registry_project_url
  "PD Link": string;                   // → project_design_document_url
}

export function mapVerraProject(row: VerraProjectRow): NormalisedProject {
  const hasDesignDoc = Boolean(row["PD Link"]?.trim());

  return {
    source_registry: "verra",
    source_project_id: row["ID"]?.trim(),
    project_name: row["Name"]?.trim(),
    project_description: null, // not in CSV export; available in PDD
    project_design_document_url: row["PD Link"]?.trim() || null,
    current_registry_project_url: row["Registry Link"]?.trim() || null,
    project_registration_date: parseDate(row["Registration Date"]),
    crediting_program: "Verified Carbon Standard (VCS)",
    methodology_name: (row["Methodology"] || row["Protocol"])?.trim() || null,
    methodology_version: null, // not in project CSV; in PDD
    mitigation_type: row["AFOLU Activity"]?.trim() || row["Type"]?.trim() || null,
    project_sector: row["Sector"]?.trim() || null,
    project_type: row["Type"]?.trim() || null,
    project_status: normaliseStatus(row["Status"]),
    country_iso2: countryNameToIso2(row["Country/Area"]),
    project_developer_name: row["Proponent"]?.trim() || null,

    // Criterion 3.1 — documentation completeness
    // Verra publishes PDDs and calculation spreadsheets for most projects.
    // Spreadsheet availability must be confirmed by probing the registry page;
    // we default has_calculation_spreadsheet to false until verified by the
    // enrichment job (see apps/api/src/jobs/enrich-documentation.ts).
    has_design_document: hasDesignDoc,
    has_calculation_spreadsheet: false, // enrichment job sets this
    calculation_spreadsheet_url: null,
    has_monitoring_report: false,
    monitoring_report_url: null,
    has_validation_report: false,
    has_verification_report: false,
    has_stakeholder_consultation: false,
    ccp_approved_category: null, // set by CCP approval reference table
    is_legacy_credit: isLegacy(row["Registration Date"]),
  };
}

// ─── Credit/unit-level mapping ────────────────────────────────────────────────

/** Column names from Verra Registry issuance/retirement CSV export */
export interface VerraCreditRow {
  "Project ID": string;
  "Vintage": string;                   // year string e.g. "2021"
  "Quantity Issued": string;
  "Serial Number": string;             // block format "VCS-123-456-789"
  "Credit Status": string;             // "Issued", "Retired", "Cancelled"
  "Retirement/Cancellation Date": string;
  "Retirement Beneficiary": string;    // account holder (not beneficial owner)
  "Retirement Reason": string;         // inconsistently filled
  "Unit Type": string;                 // "VCU"
}

export function mapVerraCredit(row: VerraCreditRow): NormalisedCredit {
  const { start, end } = parseVerraSerial(row["Serial Number"]);

  return {
    source_registry: "verra",
    source_project_id: row["Project ID"]?.trim(),
    serial_number: row["Serial Number"]?.trim() || null,
    serial_block_start: start,
    serial_block_end: end,
    quantity: parseInt(row["Quantity Issued"] ?? "0", 10),
    vintage_year: parseInt(row["Vintage"] ?? "0", 10),
    unit_type: "VCU",
    status: normaliseCreditStatus(row["Credit Status"]),

    // Criterion 2.1 — retirement tracking
    // retirement_beneficiary in source = account holder; beneficial_owner = unknown from CSV
    retirement_account_holder: row["Retirement Beneficiary"]?.trim() || null,
    retirement_date: parseDate(row["Retirement/Cancellation Date"]),
    retirement_purpose: mapRetirementReason(row["Retirement Reason"]),
    retirement_purpose_detail: row["Retirement Reason"]?.trim() || null,
    beneficial_owner_name: null,        // ICVCM gap: not in Verra CSV
    beneficial_owner_country: null,     // ICVCM gap: not in Verra CSV

    // Criterion 9.4 — buffer pool (not in credit CSV; maintained separately)
    is_buffer_credit: false,
    buffer_vintage_year: null,
    buffer_activity_type: null,
    buffer_entry_date: null,

    // Criterion 6.1 — cross-registry deduplication
    cad_trust_project_id: null, // populated by CAD Trust sync job
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseDate(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  // Handle MM/DD/YYYY and YYYY-MM-DD
  const mmddyyyy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mmddyyyy) return `${mmddyyyy[3]}-${mmddyyyy[1].padStart(2, "0")}-${mmddyyyy[2].padStart(2, "0")}`;
  const iso = raw.match(/^\d{4}-\d{2}-\d{2}$/);
  if (iso) return raw.trim();
  return null;
}

function isLegacy(registrationDate: string | undefined): boolean {
  const d = parseDate(registrationDate);
  if (!d) return false;
  return d < "2023-01-01";
}

function normaliseStatus(raw: string | undefined): string | null {
  const s = raw?.trim().toLowerCase() ?? "";
  if (s.includes("register")) return "Registered";
  if (s.includes("valid")) return "Under Validation";
  if (s.includes("list")) return "Listed";
  if (s.includes("complet")) return "Completed";
  if (s.includes("reject")) return "Rejected";
  return raw?.trim() || null;
}

function normaliseCreditStatus(raw: string | undefined) {
  const s = raw?.trim().toLowerCase() ?? "";
  if (s === "issued") return "issued" as const;
  if (s === "retired") return "retired" as const;
  if (s === "cancelled") return "cancelled" as const;
  if (s === "buffer") return "buffer" as const;
  return "issued" as const;
}

/** Maps Verra's free-text retirement reason to the standardised ICVCM vocabulary */
function mapRetirementReason(raw: string | undefined): RetirementPurpose | null {
  if (!raw?.trim()) return null;
  const s = raw.toLowerCase();
  if (s.includes("net zero") || s.includes("net-zero")) return "net_zero_claim";
  if (s.includes("corsia") || s.includes("compliance")) return "compliance_offsetting";
  if (s.includes("donat")) return "donation";
  if (s.includes("buffer") || s.includes("reversal")) return "buffer_replacement";
  if (s.includes("erroneous") || s.includes("error")) return "erroneous_issuance_remedy";
  if (s.includes("voluntar") || s.includes("offset")) return "voluntary_offsetting";
  if (s.trim()) return "other";
  return null;
}

function parseVerraSerial(serial: string | undefined): { start: string | null; end: string | null } {
  if (!serial?.trim()) return { start: null, end: null };
  // Verra serial format: VCS-ProjectID-Start-End or similar; return as-is
  return { start: serial.trim(), end: null };
}

/** Minimal country name → ISO 3166-1 alpha-2 lookup for the most common VCM countries */
function countryNameToIso2(name: string | undefined): string | null {
  if (!name?.trim()) return null;
  const map: Record<string, string> = {
    "Brazil": "BR", "Colombia": "CO", "Peru": "PE", "Indonesia": "ID",
    "Kenya": "KE", "Zimbabwe": "ZW", "Cambodia": "KH", "India": "IN",
    "China": "CN", "Chile": "CL", "Mexico": "MX", "Uganda": "UG",
    "Tanzania": "TZ", "Mozambique": "MZ", "Ghana": "GH", "Myanmar": "MM",
    "Vietnam": "VN", "Philippines": "PH", "Thailand": "TH", "Bolivia": "BO",
    "Ecuador": "EC", "Zambia": "ZM", "Ethiopia": "ET", "Rwanda": "RW",
    "Democratic Republic of the Congo": "CD", "Republic of Congo": "CG",
    "United States": "US", "USA": "US", "Canada": "CA", "Australia": "AU",
    "United Kingdom": "GB", "Germany": "DE", "France": "FR",
  };
  return map[name.trim()] ?? null;
}
