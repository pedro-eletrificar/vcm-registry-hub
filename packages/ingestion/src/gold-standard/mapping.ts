/**
 * Gold Standard registry CSV → CDOP + ICVCM field mapping.
 *
 * Source: registry.goldstandard.org public CSV exports. Gold Standard
 * uses a project-based structure; credits are called "VERs" (Verified
 * Emission Reductions) or "GS VERs". The registry was migrated to a
 * new platform in 2024; column names below reflect the post-migration
 * export format.
 *
 * ICVCM gaps in source data:
 *   - retirement_purpose: captured in "Retirement Reason" but free-text
 *     and inconsistently populated
 *   - beneficial_owner_name: not in export
 *   - buffer reserve: Gold Standard uses a permanence buffer for
 *     land-based projects; totals published but not disaggregated by
 *     vintage or activity
 *   - stakeholder consultation: GS requires SDG Impact documents and
 *     community consultation reports; URLs not in CSV export
 */

import type { NormalisedProject, NormalisedCredit, RetirementPurpose } from "../types.js";

/** Actual columns from registry.goldstandard.org CSV export (Dec 2026). */
export interface GsProjectRow {
  "GSID": string;
  "Project Name": string;
  "Project Developer Name": string;
  "Status": string;                    // "Listed", "Registered", "Completed", etc.
  "Sustainable Development Goals": string;  // comma-separated SDG numbers e.g. "5,15,13"
  "Project Type": string;
  "Country": string;                   // country name
  "Description": string;
  "Estimated Annual Credits": string;
  "Methodology": string;
  "Size": string;                      // "Large Scale", "Small Scale"
  "Programme of Activities": string;   // "POA", "VPA", or empty
  "POA GSID": string;                  // parent POA id if this is a VPA
}

/** Actual columns from registry.goldstandard.org credits CSV export (Dec 2026). */
export interface GsCreditRow {
  "Vintage": string;                   // year as string e.g. "2025"
  "Credit Status": string;             // "Issued", "Retired", "Cancelled"
  "Quantity": string;
  "GSID": string;                      // project ID
  "Project Name": string;
  "Project Developer": string;
  "Country": string;
  "Product Type": string;              // "VER", "CER"
  "Project Type": string;
  "Methodology": string;
  "Programme of Activities": string;
  "POA GSID": string;
  "Issuance Date": string;             // YYYY-MM-DD
  "Retirement Date": string;
  "Monitoring Period Start": string;
  "Monitoring Period End": string;
  "Serial Number": string;             // e.g. "GS1-1-IN-GS12019-16-2025-31325-1-13467"
  "Note": string;
  "Aeroplane Operator Name": string;
  "Label": string;
  "Use Case": string;                  // "Emission Reduction", "Removal"
  "Using Entity": string;              // retirement beneficiary
  "Article Six Authorization": string;
}

export function mapGsProject(row: GsProjectRow): NormalisedProject {
  const gsid = row["GSID"]?.trim();
  const registryUrl = gsid
    ? `https://registry.goldstandard.org/projects/details/${gsid}`
    : null;

  return {
    source_registry: "gold_standard",
    source_project_id: gsid,
    project_name: row["Project Name"]?.trim(),
    project_description: row["Description"]?.trim() || null,
    project_design_document_url: null, // not in CSV; available via registry page
    current_registry_project_url: registryUrl,
    project_registration_date: null,   // not in CSV export
    crediting_program: "Gold Standard for the Global Goals",
    methodology_name: row["Methodology"]?.trim() || null,
    methodology_version: null,
    mitigation_type: row["Project Type"]?.trim() || null,
    project_sector: row["Project Type"]?.trim() || null,
    project_type: row["Project Type"]?.trim() || null,
    project_status: normaliseStatus(row["Status"]),
    country_iso2: countryNameToIso2(row["Country"]),
    project_developer_name: row["Project Developer Name"]?.trim() || null,

    has_design_document: false, // available via registry page, not in CSV
    has_calculation_spreadsheet: false,
    calculation_spreadsheet_url: null,
    has_monitoring_report: false,
    monitoring_report_url: null,
    has_validation_report: false,
    has_verification_report: false,
    // GS requires SDG Impact reports for all projects; proxy on non-empty SDG field
    has_stakeholder_consultation: Boolean(row["Sustainable Development Goals"]?.trim()),
    ccp_approved_category: null,
    is_legacy_credit: false, // no registration date in export; enriched later
  };
}

export function mapGsCredit(row: GsCreditRow): NormalisedCredit {
  const useCase = row["Use Case"]?.trim().toLowerCase() ?? "";
  const note = row["Note"]?.trim().toLowerCase() ?? "";
  return {
    source_registry: "gold_standard",
    source_project_id: row["GSID"]?.trim(),
    serial_number: row["Serial Number"]?.trim() || null,
    serial_block_start: null,
    serial_block_end: null,
    quantity: parseInt((row["Quantity"] ?? "0").replace(/,/g, ""), 10),
    vintage_year: parseInt(row["Vintage"] ?? "0", 10),
    unit_type: row["Product Type"]?.trim() || "VER",
    status: normaliseCreditStatus(row["Credit Status"]),

    retirement_account_holder: row["Using Entity"]?.trim() || null,
    retirement_date: parseDate(row["Retirement Date"]),
    retirement_purpose: mapRetirementReason(useCase, note),
    retirement_purpose_detail: row["Use Case"]?.trim() || null,
    beneficial_owner_name: null,
    beneficial_owner_country: null,

    is_buffer_credit: false,
    buffer_vintage_year: null,
    buffer_activity_type: null,
    buffer_entry_date: null,

    cad_trust_project_id: null,
  };
}


function parseDate(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const mmddyyyy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mmddyyyy) return `${mmddyyyy[3]}-${mmddyyyy[1].padStart(2,"0")}-${mmddyyyy[2].padStart(2,"0")}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
  // DD-Mon-YYYY
  const ddmonyyyy = raw.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (ddmonyyyy) {
    const months: Record<string, string> = {
      jan:"01",feb:"02",mar:"03",apr:"04",may:"05",jun:"06",
      jul:"07",aug:"08",sep:"09",oct:"10",nov:"11",dec:"12"
    };
    const m = months[ddmonyyyy[2].toLowerCase()];
    if (m) return `${ddmonyyyy[3]}-${m}-${ddmonyyyy[1].padStart(2,"0")}`;
  }
  return null;
}

function isLegacy(reg: string | undefined): boolean {
  const d = parseDate(reg);
  return d ? d < "2023-01-01" : false;
}

function normaliseStatus(raw: string | undefined): string | null {
  const s = raw?.trim().toLowerCase() ?? "";
  if (s.includes("list") || s.includes("activ") || s.includes("regist")) return "Listed";
  if (s.includes("complet")) return "Completed";
  if (s.includes("suspend")) return "Suspended";
  return raw?.trim() || null;
}

function normaliseCreditStatus(raw: string | undefined) {
  const s = raw?.toLowerCase() ?? "";
  if (s === "issued") return "issued" as const;
  if (s.includes("retire")) return "retired" as const;
  if (s.includes("cancel")) return "cancelled" as const;
  return "issued" as const;
}

function mapRetirementReason(useCase: string, note: string): RetirementPurpose | null {
  const s = `${useCase} ${note}`;
  if (!s.trim()) return null;
  if (s.includes("net zero") || s.includes("net-zero") || s.includes("carbon neutral")) return "net_zero_claim";
  if (s.includes("corsia") || s.includes("compliance")) return "compliance_offsetting";
  if (s.includes("donat") || s.includes("charity")) return "donation";
  if (s.includes("buffer") || s.includes("reversal")) return "buffer_replacement";
  if (s.includes("removal")) return "permanent_retirement";
  if (s.includes("voluntar") || s.includes("offset") || s.includes("emission reduction")) return "voluntary_offsetting";
  if (s.trim()) return "other";
  return null;
}

function countryNameToIso2(name: string | undefined): string | null {
  if (!name?.trim() || name.trim() === "International") return null;
  const map: Record<string, string> = {
    "Angola": "AO", "Argentina": "AR", "Armenia": "AM", "Aruba": "AW",
    "Australia": "AU", "Azerbaijan": "AZ", "Bahamas": "BS", "Bangladesh": "BD",
    "Belgium": "BE", "Belize": "BZ", "Benin": "BJ", "Bhutan": "BT",
    "Bolivia Plurinational State of": "BO", "Botswana": "BW", "Brazil": "BR",
    "Bulgaria": "BG", "Burkina Faso": "BF", "Burundi": "BI", "Cambodia": "KH",
    "Cameroon": "CM", "Canada": "CA", "Cape Verde": "CV",
    "Central African Republic": "CF", "Chad": "TD", "Chile": "CL",
    "China": "CN", "Colombia": "CO", "Comoros": "KM", "Congo": "CG",
    "Congo the Democratic Republic of the": "CD", "Costa Rica": "CR",
    "Croatia": "HR", "Côte d'Ivoire": "CI", "Djibouti": "DJ",
    "Dominican Republic": "DO", "Ecuador": "EC", "Egypt": "EG",
    "El Salvador": "SV", "Eritrea": "ER", "Ethiopia": "ET", "France": "FR",
    "Gabon": "GA", "Gambia": "GM", "Georgia": "GE", "Germany": "DE",
    "Ghana": "GH", "Greece": "GR", "Guam": "GU", "Guatemala": "GT",
    "Guinea": "GN", "Haiti": "HT", "Honduras": "HN", "Iceland": "IS",
    "India": "IN", "Indonesia": "ID", "Iraq": "IQ", "Italy": "IT",
    "Jamaica": "JM", "Japan": "JP", "Kazakhstan": "KZ", "Kenya": "KE",
    "Korea Republic of": "KR", "Kosovo Republic of": "XK", "Kyrgyzstan": "KG",
    "Lao People's Democratic Republic": "LA", "Latvia": "LV", "Lesotho": "LS",
    "Madagascar": "MG", "Malawi": "MW", "Malaysia": "MY", "Maldives": "MV",
    "Mali": "ML", "Mauritius": "MU", "Mayotte": "YT", "Mexico": "MX",
    "Mongolia": "MN", "Morocco": "MA", "Mozambique": "MZ", "Myanmar": "MM",
    "Namibia": "NA", "Nepal": "NP", "Netherlands": "NL", "New Caledonia": "NC",
    "New Zealand": "NZ", "Nicaragua": "NI", "Nigeria": "NG",
    "North Macedonia Republic of": "MK", "Pakistan": "PK", "Panama": "PA",
    "Papua New Guinea": "PG", "Paraguay": "PY", "Peru": "PE",
    "Philippines": "PH", "Romania": "RO", "Russian Federation": "RU",
    "Rwanda": "RW", "Senegal": "SN", "Serbia": "RS", "Sierra Leone": "SL",
    "Somalia": "SO", "South Africa": "ZA", "Spain": "ES", "Sri Lanka": "LK",
    "Sudan": "SD", "Switzerland": "CH", "Taiwan": "TW",
    "Tanzania United Republic of": "TZ", "Thailand": "TH", "Timor-Leste": "TL",
    "Togo": "TG", "Tunisia": "TN", "Turkey": "TR", "Uganda": "UG",
    "United Arab Emirates": "AE", "United Kingdom": "GB", "United States": "US",
    "USA": "US", "Uzbekistan": "UZ", "Viet Nam": "VN", "Vietnam": "VN",
    "Yemen": "YE", "Zambia": "ZM", "Zimbabwe": "ZW",
  };
  return map[name.trim()] ?? null;
}
