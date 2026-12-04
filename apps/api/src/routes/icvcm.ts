/**
 * ICVCM CCP transparency endpoints.
 *
 * These routes expose the data required to assess compliance with the
 * ICVCM Core Carbon Principles Assessment Framework v2 (January 2024).
 *
 * Criterion coverage:
 *   Criterion 2.1  — /retirements (retirement tracking + beneficial owner)
 *   Criterion 3.1  — /projects/:id/documentation-completeness
 *   Criterion 6.1  — /cross-registry/duplicates
 *   Criterion 9.4  — /buffer-reserve
 *   General        — /projects/:id/icvcm-compliance (combined view)
 */

import { Hono } from "hono";
import { db } from "../db/client.js";
import type { RegistryId } from "../db/schema.js";
import { sql } from "kysely";

export const icvcmRouter = new Hono();

// ─── GET /v2/projects/:id/icvcm-compliance ────────────────────────────────────
// Combined ICVCM compliance view for a single project.
// Covers Criteria 3.1 (documentation) and program-level CCP status.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

icvcmRouter.get("/projects/:id/icvcm-compliance", async (c) => {
  const { id } = c.req.param();
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid project id" }, 400);

  const project = await db
    .selectFrom("projects")
    .select([
      "id",
      "source_registry",
      "source_project_id",
      "project_name",
      "country_iso2",
      "is_legacy_credit",
      "ccp_approved_category",
      "ccp_approval_date",
      "ccp_label_eligible",
      "has_design_document",
      "has_calculation_spreadsheet",
      "calculation_spreadsheet_url",
      "has_monitoring_report",
      "monitoring_report_url",
      "monitoring_report_date",
      "has_validation_report",
      "has_verification_report",
      "has_stakeholder_consultation",
      "documentation_completeness_score",
      "documentation_last_assessed_at",
    ])
    .where("id", "=", id)
    .executeTakeFirst();

  if (!project) return c.json({ error: "Project not found" }, 404);

  const openRequests = await db
    .selectFrom("missing_information_requests")
    .select(["id", "request_date", "information_requested", "status"])
    .where("project_id", "=", id)
    .where("status", "=", "open")
    .execute();

  return c.json({
    project_id: project.id,
    source_registry: project.source_registry,
    source_project_id: project.source_project_id,
    project_name: project.project_name,
    country_iso2: project.country_iso2,
    is_legacy_credit: project.is_legacy_credit,
    ccp_status: {
      ccp_approved_category: project.ccp_approved_category,
      ccp_approval_date: project.ccp_approval_date,
      ccp_label_eligible: project.ccp_label_eligible,
    },
    // Criterion 3.1
    documentation_completeness: {
      score: project.documentation_completeness_score,
      last_assessed: project.documentation_last_assessed_at,
      has_design_document: project.has_design_document,
      has_calculation_spreadsheet: project.has_calculation_spreadsheet,
      calculation_spreadsheet_url: project.calculation_spreadsheet_url,
      has_monitoring_report: project.has_monitoring_report,
      monitoring_report_url: project.monitoring_report_url,
      monitoring_report_date: project.monitoring_report_date,
      has_validation_report: project.has_validation_report,
      has_verification_report: project.has_verification_report,
      has_stakeholder_consultation: project.has_stakeholder_consultation,
    },
    // Criterion 3.1(b)
    open_information_requests: openRequests.length,
    open_information_request_ids: openRequests.map(r => r.id),
  });
});

// ─── GET /v2/retirements ──────────────────────────────────────────────────────
// Criterion 2.1: list retirements with optional filters.
// Query params:
//   purpose: RetirementPurpose
//   beneficial_owner: name substring (case-insensitive)
//   registry: RegistryId
//   vintage: year integer
//   limit, offset (pagination)

icvcmRouter.get("/retirements", async (c) => {
  const { purpose, beneficial_owner, registry, vintage, limit: lim, offset: off } = c.req.query();
  const limit = Math.min(parseInt(lim ?? "50", 10), 500);
  const offset = parseInt(off ?? "0", 10);

  let query = db
    .selectFrom("credits")
    .innerJoin("projects", "credits.project_id", "projects.id")
    .select([
      "credits.id",
      "credits.source_registry",
      "credits.source_project_id",
      "projects.project_name",
      "projects.country_iso2",
      "credits.serial_block_start",
      "credits.serial_block_end",
      "credits.quantity",
      "credits.vintage_year",
      "credits.retirement_date",
      "credits.retirement_account_holder",
      "credits.retirement_purpose",
      "credits.retirement_purpose_detail",
      "credits.beneficial_owner_name",
      "credits.beneficial_owner_country",
      "credits.beneficial_owner_type",
      "credits.corresponding_adjustment_authorised",
    ])
    .where("credits.status", "=", "retired");

  if (purpose) query = query.where("credits.retirement_purpose", "=", purpose as any);
  if (registry) query = query.where("credits.source_registry", "=", registry as RegistryId);
  if (vintage) query = query.where("credits.vintage_year", "=", parseInt(vintage, 10));
  if (beneficial_owner) {
    const pattern = "%" + beneficial_owner.toLowerCase() + "%";
    query = query.where(
      sql<boolean>`lower(credits.beneficial_owner_name) like ${pattern}`
    );
  }

  const rows = await query.limit(limit).offset(offset).execute();

  return c.json({
    count: rows.length,
    limit,
    offset,
    // Flag structural gap: how many retirements lack a beneficial_owner_name
    icvcm_gap_note: "beneficial_owner_name is structurally absent in all four registry CSV exports; nulls reflect source data, not an ingestion gap. See Criterion 2.1(a.1).",
    results: rows,
  });
});

// ─── GET /v2/buffer-reserve ───────────────────────────────────────────────────
// Criterion 9.4: buffer pool ledger disaggregated by vintage and activity type.
// Query params: vintage, activity_type, registry, project_id

icvcmRouter.get("/buffer-reserve", async (c) => {
  const { vintage, activity_type, registry, project_id } = c.req.query();

  let query = db
    .selectFrom("credits")
    .innerJoin("projects", "credits.project_id", "projects.id")
    .select([
      "credits.source_registry",
      "credits.source_project_id",
      "projects.project_name",
      "credits.buffer_vintage_year",
      "credits.buffer_activity_type",
      "credits.serial_block_start",
      "credits.serial_block_end",
      "credits.quantity",
      "credits.buffer_entry_date",
      "credits.buffer_release_date",
      "credits.buffer_release_reason",
    ])
    .where("credits.is_buffer_credit", "=", true);

  if (vintage) query = query.where("credits.buffer_vintage_year", "=", parseInt(vintage, 10));
  if (activity_type) query = query.where("credits.buffer_activity_type", "=", activity_type);
  if (registry) query = query.where("credits.source_registry", "=", registry as RegistryId);
  if (project_id) query = query.where("credits.project_id", "=", project_id);

  const rows = await query.execute();

  // Aggregate summary for the response
  const totalInBuffer = rows.reduce((sum, r) => sum + Number(r.quantity), 0);

  return c.json({
    count: rows.length,
    total_in_buffer_tco2e: totalInBuffer,
    icvcm_gap_note: "Per-vintage, per-activity disaggregation (Criterion 9.4) is derived from credit-level status fields. Registries do not publish a dedicated buffer ledger by vintage; this view is a best-effort reconstruction. ACR/CAR pool aggregate totals may exceed what is captured here.",
    results: rows,
  });
});

// ─── GET /v2/cross-registry/duplicates ───────────────────────────────────────
// Criterion 6.1: credits flagged as potential double issuances across registries.
// Also includes credits with a CAD Trust project ID for verified deduplication.

icvcmRouter.get("/cross-registry/duplicates", async (c) => {
  const rows = await db
    .selectFrom("credits")
    .innerJoin("projects", "credits.project_id", "projects.id")
    .select([
      "credits.id",
      "credits.source_registry",
      "credits.source_project_id",
      "projects.project_name",
      "projects.country_iso2",
      "credits.vintage_year",
      "credits.quantity",
      "credits.double_issuance_flag",
      "credits.double_issuance_check_date",
      "credits.overlapping_registry",
      "credits.cad_trust_project_id",
    ])
    .where((eb) =>
      eb.or([
        eb("credits.double_issuance_flag", "=", true),
        eb("credits.cad_trust_project_id", "is not", null),
      ])
    )
    .execute();

  return c.json({
    count: rows.length,
    icvcm_criterion: "6.1 — No double counting / No double issuance",
    icvcm_gap_note: "Intra-registry double issuance is not detectable from public CSV exports alone. double_issuance_flag is populated by the CAD Trust sync job and by the cross-registry deduplication job that compares project boundary polygons and crediting periods. A null flag means the check has not yet run, not that there is no overlap.",
    results: rows,
  });
});

// ─── GET /v2/registry/:registry/documentation-completeness ───────────────────
// Registry-wide summary of Criterion 3.1 documentation gaps.

icvcmRouter.get("/registry/:registry/documentation-completeness", async (c) => {
  const registry = c.req.param("registry") as RegistryId;
  const validRegistries: RegistryId[] = ["verra", "gold_standard", "acr", "car"];
  if (!validRegistries.includes(registry)) {
    return c.json({ error: `Unknown registry: ${registry}` }, 400);
  }

  const rows = await db
    .selectFrom("projects")
    .select([
      sql<number>`count(*)`.as("total_projects"),
      sql<number>`sum(case when has_design_document then 1 else 0 end)`.as("has_pdd"),
      sql<number>`sum(case when has_calculation_spreadsheet then 1 else 0 end)`.as("has_spreadsheet"),
      sql<number>`sum(case when has_monitoring_report then 1 else 0 end)`.as("has_monitoring_report"),
      sql<number>`sum(case when has_validation_report then 1 else 0 end)`.as("has_validation"),
      sql<number>`sum(case when has_verification_report then 1 else 0 end)`.as("has_verification"),
      sql<number>`sum(case when has_stakeholder_consultation then 1 else 0 end)`.as("has_stakeholder_consultation"),
      sql<number>`sum(case when is_legacy_credit then 1 else 0 end)`.as("legacy_projects"),
      sql<number>`sum(case when ccp_approved_category then 1 else 0 end)`.as("ccp_approved"),
      sql<number>`avg(documentation_completeness_score)`.as("avg_completeness_score"),
    ])
    .where("source_registry", "=", registry)
    .executeTakeFirstOrThrow();

  const total = Number(rows.total_projects);

  const pct = (n: number) => total > 0 ? Math.round((Number(n) / total) * 1000) / 10 : null;

  return c.json({
    registry,
    total_projects: total,
    ccp_approved_projects: Number(rows.ccp_approved),
    legacy_projects: Number(rows.legacy_projects),
    avg_documentation_completeness_score: rows.avg_completeness_score
      ? Math.round(Number(rows.avg_completeness_score) * 10) / 10
      : null,
    criterion_3_1_coverage: {
      has_project_design_document: { count: Number(rows.has_pdd), pct: pct(rows.has_pdd) },
      has_calculation_spreadsheet: { count: Number(rows.has_spreadsheet), pct: pct(rows.has_spreadsheet) },
      has_monitoring_report: { count: Number(rows.has_monitoring_report), pct: pct(rows.has_monitoring_report) },
      has_validation_report: { count: Number(rows.has_validation), pct: pct(rows.has_validation) },
      has_verification_report: { count: Number(rows.has_verification), pct: pct(rows.has_verification) },
      has_stakeholder_consultation: { count: Number(rows.has_stakeholder_consultation), pct: pct(rows.has_stakeholder_consultation) },
    },
  });
});
