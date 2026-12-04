/**
 * ACR (American Carbon Registry) ingestion entry point.
 *
 * Usage:
 *   # GreenTrace JSON (current platform, Dec 2026+):
 *   ACR_PROJECTS_JSON=./data/acr/projects.json pnpm --filter @vcm/ingestion ingest:acr
 *
 *   # Legacy APX CSV export (pre-2026):
 *   ACR_PROJECTS_CSV=./data/acr-projects.csv ACR_CREDITS_CSV=./data/acr-credits.csv \
 *     pnpm --filter @vcm/ingestion ingest:acr
 *
 * Download (GreenTrace API, public endpoint, rate-limited):
 *   See scripts/download-acr.sh — fetches from greentrace.ice.com in batches.
 */

import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { runIngestion } from "../runner.js";
import { mapAcrProject, mapAcrCredit, mapAcrGreenTraceProject } from "./mapping.js";
import type { AcrGreenTraceProjectRow } from "./mapping.js";

const base = process.env.INIT_CWD ?? process.cwd();
const resolvePath = (p: string) => resolve(base, p);

const projectsCsv = process.env.ACR_PROJECTS_CSV;
const projectsJson = process.env.ACR_PROJECTS_JSON;
const creditsCsv = process.env.ACR_CREDITS_CSV;

if (!projectsCsv && !projectsJson) {
  console.error("Error: ACR_PROJECTS_CSV or ACR_PROJECTS_JSON environment variable is required");
  console.error("  CSV (legacy APX): ACR_PROJECTS_CSV=./data/acr-projects.csv");
  console.error("  JSON (GreenTrace): ACR_PROJECTS_JSON=./data/acr/projects.json");
  process.exit(1);
}

if (projectsJson) {
  // GreenTrace JSON path — no credits in public API without auth
  const rows: AcrGreenTraceProjectRow[] = JSON.parse(
    readFileSync(resolvePath(projectsJson), "utf-8")
  );
  console.log(`Loaded ${rows.length} ACR projects from GreenTrace JSON`);
  await runIngestion({
    registry: "acr",
    projectsCsvPath: null as never,
    mapProject: null as never,
    _projectRows: rows as never,
    _mapProjectDirect: mapAcrGreenTraceProject as never,
  });
} else {
  await runIngestion({
    registry: "acr",
    projectsCsvPath: resolvePath(projectsCsv!),
    creditsCsvPath: creditsCsv ? resolvePath(creditsCsv) : undefined,
    mapProject: mapAcrProject,
    mapCredit: mapAcrCredit,
  });
}
