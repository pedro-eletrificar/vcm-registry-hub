/**
 * Verra / VCS ingestion entry point.
 *
 * Usage:
 *   pnpm --filter @vcm/ingestion ingest:verra
 *
 * Environment variables:
 *   VERRA_PROJECTS_CSV  — path to the Verra projects CSV export
 *   VERRA_CREDITS_CSV   — path to the Verra issuances/retirements CSV export
 *   PGHOST / PGPORT / PGDATABASE / PGUSER / PGPASSWORD (optional, defaults to localhost:5432/vcm_registry/vcm/vcm)
 *
 * Download URLs (as of December 2026):
 *   Projects: https://registry.verra.org/api/search/vcs/details (export button → CSV)
 *   Credits:  https://registry.verra.org/api/search/vcs/issuances (export button → CSV)
 *
 * Both files are ~200–500 MB uncompressed for the full registry.
 */

import { resolve } from "node:path";
import { runIngestion } from "../runner.js";
import { mapVerraProject, mapVerraCredit } from "./mapping.js";

// pnpm --filter changes cwd to the package directory; INIT_CWD stays at the
// directory where the user invoked pnpm, so relative paths in env vars work.
const base = process.env.INIT_CWD ?? process.cwd();
const resolveCsv = (p: string) => resolve(base, p);

const projectsCsv = process.env.VERRA_PROJECTS_CSV;
const creditsCsv = process.env.VERRA_CREDITS_CSV;

if (!projectsCsv) {
  console.error("Error: VERRA_PROJECTS_CSV environment variable is required");
  console.error("  Example: VERRA_PROJECTS_CSV=./data/verra-projects.csv pnpm ingest:verra");
  process.exit(1);
}

await runIngestion({
  registry: "verra",
  projectsCsvPath: resolveCsv(projectsCsv),
  creditsCsvPath: creditsCsv ? resolveCsv(creditsCsv) : undefined,
  mapProject: mapVerraProject,
  mapCredit: mapVerraCredit,
});
