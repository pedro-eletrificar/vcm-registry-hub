/**
 * CAR (Climate Action Reserve) registry HTML scrape → CDOP + ICVCM field mapping.
 *
 * Source: thereserve2.apx.com public HTML reports (r=111 projects, r=112 issued,
 * r=206 retired, r=706 buffer pool). CAR is US-focused but accepts international
 * projects under select protocols. Credits are "CRTs" (Climate Reserve Tonnes).
 *
 * ICVCM notes:
 *   - ICVCM CCP Eligible: included in r=112 and r=206 (Criterion 3.1)
 *   - retirement_purpose: mapped from "Retirement Reason" / "Cancellation Reason"
 *   - beneficial_owner_name: not in public data
 *   - serial numbers: CAR uses block ranges; full serial string in r=206
 *   - Corresponding Adjustment: captured in r=112 / r=206 (Criterion 6.1)
 */

import type { NormalisedProject, NormalisedCredit, RetirementPurpose } from "../types.js";

/** Project row from r=111 (Projects report). */
export interface CarProjectRow {
  "Project ID": string;
  "Compliance Program ID": string;
  "Cooperative/ Aggregate ID": string;
  "Project Developer": string;
  "Project Owner": string;
  "Project Name": string;
  "Offset Project Operator": string;
  "Authorized Project Designee": string;
  "Verification Body": string;
  "Project Type": string;
  "Status": string;
  "Compliance Program Status": string;
  "Project Site Location": string;
  "Project Site State": string;
  "Project Site Country": string;
  "Additional Certification(s)": string;
  "SDG Impact": string;
  "Project Notes": string;
  "Total Number of Offset Credits Registered": string;
  "Project Listed Date": string;
  "Project Registered Date": string;
  "Documents": string;
  "Data": string;
  "Project Website": string;
}

/** Credit row from r=112 (Issued Credits report). */
export interface CarIssuedCreditRow {
  "Date Issued": string;
  "Project ID": string;
  "Project Name": string;
  "Project Developer": string;
  "Project Owner": string;
  "Project Type": string;
  "Reduction/Removal": string;
  "Protocol and Version": string;
  "ARB Eligible": string;
  "ICVCM CCP Eligible": string;
  "Corresponding Adjustment": string;
  "Crediting Period": string;
  "Vintage": string;
  "Total Offset Credits Issued": string;
  "Offset Credits Currently in Reserve Buffer Pool": string;
  "Offset Credits Intended for Compliance Buffer Pool": string;
  "Canceled": string;
  "Project Site State": string;
  "Project Site Country": string;
  "Activity Area Type": string;
  "Additional Certification(s)": string;
  "Verification Body": string;
  "Project Website": string;
}

/** Credit row from r=206 (Retired Credits report). */
export interface CarRetiredCreditRow {
  "Vintage": string;
  "Offset Credit Serial Numbers": string;   // e.g. "CAR-1-MX-1429-42-1978-TA-2026-10791-2626 to 4880"
  "Quantity of Offset Credits": string;
  "Status Effective": string;               // retirement date
  "Project ID": string;
  "Project Name": string;
  "Project Type": string;
  "Reduction/Removal": string;
  "Protocol and Version": string;
  "Project Site State": string;
  "Project Site Country": string;
  "Activity Area Type": string;
  "Additional Certification(s)": string;
  "ICVCM CCP Eligible": string;
  "Corresponding Adjustment": string;
  "Account Holder": string;
  "Retirement Reason": string;
  "Retirement Reason Details": string;
}

/** Buffer pool row from r=706. */
export interface CarBufferPoolRow {
  "Project ID": string;
  "Project Name": string;
  "Project Developer": string;
  "Project Type": string;
  "Reduction/Removal": string;
  "Project SiteState": string;
  "Project SiteCountry": string;
  "Activity Area Type": string;
  "ICVCM CCP Eligible": string;
  "Vintage": string;
  "Deposit Date": string;
  "Offset Credits Deposited": string;
  "Offset Credits Released": string;
  "Offset Credits Retired": string;
  "Offset Credits Canceled": string;
  "Buffer Pool Balance": string;
}

export function mapCarProject(row: CarProjectRow): NormalisedProject {
  const hasWebsite = Boolean(row["Project Website"]?.trim());
  return {
    source_registry: "car",
    source_project_id: row["Project ID"]?.trim(),
    project_name: row["Project Name"]?.trim(),
    project_description: null,
    project_design_document_url: null,
    current_registry_project_url: row["Project Website"]?.trim() || null,
    project_registration_date: parseDate(row["Project Registered Date"] || row["Project Listed Date"]),
    crediting_program: row["Compliance Program ID"]?.trim() || "Climate Action Reserve (CAR)",
    methodology_name: row["Project Type"]?.trim() || null,
    methodology_version: null,
    mitigation_type: row["Project Type"]?.trim() || null,
    project_sector: null,
    project_type: row["Project Type"]?.trim() || null,
    project_status: row["Status"]?.trim() || null,
    country_iso2: countryCode(row["Project Site Country"], row["Project Site State"]),
    project_developer_name: row["Project Developer"]?.trim() || null,

    has_design_document: hasWebsite,
    has_calculation_spreadsheet: false,
    calculation_spreadsheet_url: null,
    has_monitoring_report: false,
    monitoring_report_url: null,
    has_validation_report: false,
    has_verification_report: false,
    has_stakeholder_consultation: Boolean(row["SDG Impact"]?.trim()),
    // CAR has not received CCP approval as of December 2026
    ccp_approved_category: false,
    is_legacy_credit: isLegacy(row["Project Registered Date"] || row["Project Listed Date"]),
  };
}

export function mapCarIssuedCredit(row: CarIssuedCreditRow): NormalisedCredit {
  const qty = parseQuantity(row["Total Offset Credits Issued"]);
  const bufferQty = parseQuantity(row["Offset Credits Currently in Reserve Buffer Pool"]);
  const isBuffer = bufferQty > 0 && qty === 0;
  return {
    source_registry: "car",
    source_project_id: row["Project ID"]?.trim(),
    serial_number: null,
    serial_block_start: null,
    serial_block_end: null,
    quantity: qty,
    vintage_year: parseInt(row["Vintage"] ?? "0", 10),
    unit_type: "CRT",
    status: isBuffer ? "buffer" : "issued",

    retirement_account_holder: null,
    retirement_date: null,
    retirement_purpose: null,
    retirement_purpose_detail: null,
    beneficial_owner_name: null,
    beneficial_owner_country: null,

    is_buffer_credit: isBuffer,
    buffer_vintage_year: isBuffer ? parseInt(row["Vintage"] ?? "0", 10) : null,
    buffer_activity_type: row["Activity Area Type"]?.trim() || null,
    buffer_entry_date: parseDate(row["Date Issued"]),

    cad_trust_project_id: null,
  };
}

export function mapCarRetiredCredit(row: CarRetiredCreditRow): NormalisedCredit {
  const serial = row["Offset Credit Serial Numbers"]?.trim();
  // Extract block start/end from "CAR-…-NNN to NNN" format
  const blockMatch = serial?.match(/(.+?)\s+to\s+(\d+)$/);
  const serialStart = blockMatch ? blockMatch[1] : (serial || null);
  const serialEnd = blockMatch ? `${blockMatch[1].replace(/\d+$/, "")}${blockMatch[2]}` : null;

  return {
    source_registry: "car",
    source_project_id: row["Project ID"]?.trim(),
    serial_number: serial || null,
    serial_block_start: serialStart,
    serial_block_end: serialEnd,
    quantity: parseQuantity(row["Quantity of Offset Credits"]),
    vintage_year: parseInt(row["Vintage"] ?? "0", 10),
    unit_type: "CRT",
    status: "retired",

    retirement_account_holder: row["Account Holder"]?.trim() || null,
    retirement_date: parseDate(row["Status Effective"]),
    retirement_purpose: mapRetirementReason(row["Retirement Reason"]),
    retirement_purpose_detail: row["Retirement Reason Details"]?.trim() || row["Retirement Reason"]?.trim() || null,
    beneficial_owner_name: null,
    beneficial_owner_country: null,

    is_buffer_credit: false,
    buffer_vintage_year: null,
    buffer_activity_type: null,
    buffer_entry_date: null,

    cad_trust_project_id: null,
  };
}

// Keep original mapCarCredit as alias for the issued-credit mapper (used by runner)
export const mapCarCredit = mapCarIssuedCredit;

function parseDate(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const mmddyyyy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mmddyyyy) return `${mmddyyyy[3]}-${mmddyyyy[1].padStart(2,"0")}-${mmddyyyy[2].padStart(2,"0")}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
  return null;
}

function parseQuantity(raw: string | undefined): number {
  return parseInt((raw ?? "0").replace(/,/g, ""), 10) || 0;
}

function isLegacy(reg: string | undefined): boolean {
  const d = parseDate(reg);
  return d ? d < "2023-01-01" : false;
}

function mapRetirementReason(raw: string | undefined): RetirementPurpose | null {
  if (!raw?.trim()) return null;
  const s = raw.toLowerCase();
  if (s.includes("net zero") || s.includes("carbon neutral")) return "net_zero_claim";
  if (s.includes("corsia") || s.includes("compliance")) return "compliance_offsetting";
  if (s.includes("buffer") || s.includes("reversal")) return "buffer_replacement";
  if (s.includes("erroneous") || s.includes("error")) return "erroneous_issuance_remedy";
  if (s.includes("donat")) return "donation";
  if (s.includes("voluntar") || s.includes("offset") || s.includes("retire")) return "voluntary_offsetting";
  if (s.trim()) return "other";
  return null;
}

function countryCode(country: string | undefined, state: string | undefined): string | null {
  const c = country?.trim();
  if (!c) return state?.trim() ? "US" : null;
  if (c === "US" || c === "United States" || c === "USA") return "US";
  const map: Record<string, string> = {
    "MX": "MX", "Mexico": "MX", "CA": "CA", "Canada": "CA",
    "BR": "BR", "Brazil": "BR", "CL": "CL", "Chile": "CL",
    "CO": "CO", "Colombia": "CO",
  };
  return map[c] ?? c.slice(0, 2).toUpperCase();
}
