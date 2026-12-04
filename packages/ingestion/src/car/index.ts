/**
 * CAR (Climate Action Reserve) ingestion entry point.
 *
 * Usage:
 *   pnpm --filter @vcm/ingestion ingest:car
 *
 * Environment variables:
 *   CAR_PROJECTS_CSV  — path to CAR projects CSV export
 *   CAR_CREDITS_CSV   — path to CAR credits CSV export
 *
 * Download URL (as of December 2026):
 *   https://thereserve2.apx.com/mymodule/reg/prjList.asp → Export CSV
 *   Credits: https://thereserve2.apx.com/mymodule/reg/tab.asp?tab=issuance → Export
 */

import { resolve } from "node:path";
import { runIngestion } from "../runner.js";
import { mapCarProject, mapCarCredit } from "./mapping.js";

const base = process.env.INIT_CWD ?? process.cwd();
const resolveCsv = (p: string) => resolve(base, p);

const projectsCsv = process.env.CAR_PROJECTS_CSV;
const creditsCsv = process.env.CAR_CREDITS_CSV;

if (!projectsCsv) {
  console.error("Error: CAR_PROJECTS_CSV environment variable is required");
  console.error("  Example: CAR_PROJECTS_CSV=./data/car-projects.csv pnpm ingest:car");
  process.exit(1);
}

await runIngestion({
  registry: "car",
  projectsCsvPath: resolveCsv(projectsCsv),
  creditsCsvPath: creditsCsv ? resolveCsv(creditsCsv) : undefined,
  mapProject: mapCarProject,
  mapCredit: mapCarCredit,
});
