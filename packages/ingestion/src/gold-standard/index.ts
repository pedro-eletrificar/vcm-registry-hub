/**
 * Gold Standard ingestion entry point.
 *
 * Usage:
 *   pnpm --filter @vcm/ingestion ingest:gold-standard
 *
 * Environment variables:
 *   GS_PROJECTS_CSV  — path to Gold Standard projects CSV export
 *   GS_CREDITS_CSV   — path to Gold Standard credits CSV export
 *
 * Download URL (as of December 2026):
 *   https://registry.goldstandard.org/projects  → Export → CSV
 *   Credits are under "Issued Credits" → Export → CSV
 */

import { resolve } from "node:path";
import { runIngestion } from "../runner.js";
import { mapGsProject, mapGsCredit } from "./mapping.js";

const base = process.env.INIT_CWD ?? process.cwd();
const resolveCsv = (p: string) => resolve(base, p);

const projectsCsv = process.env.GS_PROJECTS_CSV;
const creditsCsv = process.env.GS_CREDITS_CSV;

if (!projectsCsv) {
  console.error("Error: GS_PROJECTS_CSV environment variable is required");
  console.error("  Example: GS_PROJECTS_CSV=./data/gs-projects.csv pnpm ingest:gold-standard");
  process.exit(1);
}

await runIngestion({
  registry: "gold_standard",
  projectsCsvPath: resolveCsv(projectsCsv),
  creditsCsvPath: creditsCsv ? resolveCsv(creditsCsv) : undefined,
  mapProject: mapGsProject,
  mapCredit: mapGsCredit,
});
