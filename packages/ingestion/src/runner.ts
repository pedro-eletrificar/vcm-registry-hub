/**
 * Shared ingestion runner.
 *
 * Usage:
 *   await runIngestion({
 *     registry: "verra",
 *     projectsCsvPath: "/path/to/projects.csv",
 *     creditsCsvPath:  "/path/to/credits.csv",   // optional
 *     mapProject: mapVerraProject,
 *     mapCredit:  mapVerraCredit,
 *   });
 *
 * Strategy:
 *   - Projects: INSERT … ON CONFLICT (source_registry, source_project_id)
 *     DO UPDATE SET — full field refresh on each run.
 *   - Credits: delete all existing credits for each project then
 *     batch-insert fresh rows. Avoids a composite unique index on the
 *     credits table (serials differ across registries; some have none).
 *   - Each run is logged in ingestion_runs with counts and status.
 */

import { createReadStream } from "node:fs";
import { parse } from "csv-parse";
import { db, closeDb } from "./db.js";
import type { NormalisedProject, NormalisedCredit, RegistryId } from "./types.js";

const BATCH_SIZE = 500;

export interface RunIngestionOptions<P, C> {
  registry: RegistryId;
  projectsCsvPath: string;
  creditsCsvPath?: string;
  mapProject: (row: P) => NormalisedProject;
  mapCredit?: (row: C) => NormalisedCredit;
  /** If true, skip projects whose source_project_id already exists (faster reruns) */
  skipExistingProjects?: boolean;
  /** Alternative to projectsCsvPath: pass pre-parsed rows directly */
  _projectRows?: P[];
  /** Required when _projectRows is used */
  _mapProjectDirect?: (row: P) => NormalisedProject;
}

export async function runIngestion<P extends Record<string, string>, C extends Record<string, string>>(
  opts: RunIngestionOptions<P, C>
): Promise<void> {
  const { registry, projectsCsvPath, creditsCsvPath, mapProject, mapCredit,
          _projectRows, _mapProjectDirect } = opts;

  const runId = await startRun(registry, projectsCsvPath ?? "<direct>");
  let projectsUpserted = 0;
  let creditsUpserted = 0;

  try {
    // ── 1. Ingest projects ───────────────────────────────────────────────────
    let projectRows: P[];
    let effectiveMapProject: (row: P) => NormalisedProject;
    if (_projectRows && _mapProjectDirect) {
      projectRows = _projectRows;
      effectiveMapProject = _mapProjectDirect;
      console.log(`[${registry}] Using ${projectRows.length} pre-loaded project rows`);
    } else {
      console.log(`[${registry}] Reading projects from ${projectsCsvPath}`);
      projectRows = await parseCsv<P>(projectsCsvPath);
      effectiveMapProject = mapProject;
    }
    console.log(`[${registry}] Parsed ${projectRows.length} project rows`);

    for (let i = 0; i < projectRows.length; i += BATCH_SIZE) {
      const batch = projectRows.slice(i, i + BATCH_SIZE).map(effectiveMapProject);
      await upsertProjects(batch);
      projectsUpserted += batch.length;
      process.stdout.write(`\r[${registry}] projects ${projectsUpserted}/${projectRows.length}`);
    }
    console.log(); // newline after progress

    // ── 2. Ingest credits ────────────────────────────────────────────────────
    if (creditsCsvPath && mapCredit) {
      console.log(`[${registry}] Reading credits from ${creditsCsvPath}`);
      const creditRows = await parseCsv<C>(creditsCsvPath);
      console.log(`[${registry}] Parsed ${creditRows.length} credit rows`);

      // Group by project to delete+insert atomically per project
      const byProject = new Map<string, NormalisedCredit[]>();
      for (const row of creditRows) {
        const credit = mapCredit(row);
        const key = credit.source_project_id;
        if (!byProject.has(key)) byProject.set(key, []);
        byProject.get(key)!.push(credit);
      }

      // Deduplicate credits per project by serial_number (keeps last occurrence)
      for (const [pid, list] of byProject) {
        const seen = new Map<string, NormalisedCredit>();
        for (const c of list) {
          const key = c.serial_number ?? `${c.vintage_year}:${c.quantity}:${c.status}:${list.indexOf(c)}`;
          seen.set(key, c);
        }
        byProject.set(pid, [...seen.values()]);
      }

      for (const [projectId, credits] of byProject) {
        // Resolve internal UUID for the project
        const project = await db
          .selectFrom("projects")
          .select("id")
          .where("source_registry", "=", registry)
          .where("source_project_id", "=", projectId)
          .executeTakeFirst();

        if (!project) {
          console.warn(`[${registry}] Project ${projectId} not found in DB; skipping ${credits.length} credits`);
          continue;
        }

        // Delete existing credits for this project (full refresh)
        await db.deleteFrom("credits").where("project_id", "=", project.id).execute();

        // Insert in batches
        for (let i = 0; i < credits.length; i += BATCH_SIZE) {
          const batch = credits.slice(i, i + BATCH_SIZE).map(c => ({
            project_id: project.id,
            source_registry: c.source_registry,
            source_project_id: c.source_project_id,
            serial_number: c.serial_number,
            serial_block_start: c.serial_block_start,
            serial_block_end: c.serial_block_end,
            quantity: BigInt(c.quantity),
            vintage_year: c.vintage_year || null,
            unit_type: c.unit_type,
            status: c.status,
            retirement_account_holder: c.retirement_account_holder,
            retirement_date: c.retirement_date ?? null,
            retirement_purpose: c.retirement_purpose ?? null,
            retirement_purpose_detail: c.retirement_purpose_detail,
            beneficial_owner_name: c.beneficial_owner_name,
            beneficial_owner_country: c.beneficial_owner_country,
            is_buffer_credit: c.is_buffer_credit,
            buffer_vintage_year: c.buffer_vintage_year ?? null,
            buffer_activity_type: c.buffer_activity_type,
            buffer_entry_date: c.buffer_entry_date ?? null,
            cad_trust_project_id: c.cad_trust_project_id,
          }));
          await db.insertInto("credits").values(batch).execute();
          creditsUpserted += batch.length;
        }
        process.stdout.write(`\r[${registry}] credits ${creditsUpserted}/${creditRows.length}`);
      }
      console.log();
    }

    await finishRun(runId, "completed", projectsUpserted, creditsUpserted);
    console.log(`[${registry}] Done — ${projectsUpserted} projects, ${creditsUpserted} credits`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[${registry}] Ingestion failed: ${msg}`);
    await finishRun(runId, "failed", projectsUpserted, creditsUpserted, msg);
    throw err;
  } finally {
    await closeDb();
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseCsv<T>(filePath: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const rows: T[] = [];
    createReadStream(filePath)
      .pipe(parse({ columns: true, skip_empty_lines: true, trim: true, bom: true }))
      .on("data", (row: T) => rows.push(row))
      .on("end", () => resolve(rows))
      .on("error", reject);
  });
}

async function upsertProjects(projects: NormalisedProject[]): Promise<void> {
  await db
    .insertInto("projects")
    .values(
      projects.map(p => ({
        source_registry: p.source_registry,
        source_project_id: p.source_project_id,
        project_name: p.project_name,
        project_description: p.project_description,
        project_design_document_url: p.project_design_document_url,
        current_registry_project_url: p.current_registry_project_url,
        project_registration_date: p.project_registration_date ?? null,
        crediting_program: p.crediting_program,
        methodology_name: p.methodology_name,
        methodology_version: p.methodology_version,
        mitigation_type: p.mitigation_type,
        project_sector: p.project_sector,
        project_type: p.project_type,
        project_status: p.project_status,
        country_iso2: p.country_iso2,
        project_developer_name: p.project_developer_name,
        has_design_document: p.has_design_document,
        has_calculation_spreadsheet: p.has_calculation_spreadsheet,
        calculation_spreadsheet_url: p.calculation_spreadsheet_url,
        has_monitoring_report: p.has_monitoring_report,
        monitoring_report_url: p.monitoring_report_url,
        has_validation_report: p.has_validation_report,
        has_verification_report: p.has_verification_report,
        has_stakeholder_consultation: p.has_stakeholder_consultation,
        ccp_approved_category: p.ccp_approved_category,
        is_legacy_credit: p.is_legacy_credit,
      }))
    )
    .onConflict(oc =>
      oc.constraint("projects_registry_id_uq").doUpdateSet(eb => ({
        project_name: eb.ref("excluded.project_name"),
        project_description: eb.ref("excluded.project_description"),
        project_design_document_url: eb.ref("excluded.project_design_document_url"),
        current_registry_project_url: eb.ref("excluded.current_registry_project_url"),
        project_registration_date: eb.ref("excluded.project_registration_date"),
        methodology_name: eb.ref("excluded.methodology_name"),
        mitigation_type: eb.ref("excluded.mitigation_type"),
        project_sector: eb.ref("excluded.project_sector"),
        project_type: eb.ref("excluded.project_type"),
        project_status: eb.ref("excluded.project_status"),
        country_iso2: eb.ref("excluded.country_iso2"),
        project_developer_name: eb.ref("excluded.project_developer_name"),
        has_design_document: eb.ref("excluded.has_design_document"),
        has_calculation_spreadsheet: eb.ref("excluded.has_calculation_spreadsheet"),
        has_monitoring_report: eb.ref("excluded.has_monitoring_report"),
        has_validation_report: eb.ref("excluded.has_validation_report"),
        has_verification_report: eb.ref("excluded.has_verification_report"),
        has_stakeholder_consultation: eb.ref("excluded.has_stakeholder_consultation"),
        ccp_approved_category: eb.ref("excluded.ccp_approved_category"),
        is_legacy_credit: eb.ref("excluded.is_legacy_credit"),
      }))
    )
    .execute();
}

async function startRun(registry: RegistryId, sourceFile: string): Promise<string> {
  const result = await db
    .insertInto("ingestion_runs")
    .values({ registry, status: "running", source_file: sourceFile })
    .returning("id")
    .executeTakeFirstOrThrow();
  return result.id;
}

async function finishRun(
  id: string,
  status: "completed" | "failed",
  projectsUpserted: number,
  creditsUpserted: number,
  errorMessage?: string
): Promise<void> {
  await db
    .updateTable("ingestion_runs")
    .set({
      status,
      finished_at: new Date(),
      projects_upserted: projectsUpserted,
      credits_upserted: creditsUpserted,
      error_message: errorMessage ?? null,
    })
    .where("id", "=", id)
    .execute();
}
