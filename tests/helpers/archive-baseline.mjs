import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Wording and interaction regressions use the recovered snapshot. Routine live
// archive additions and provisional revisions must not change these fixtures.
const directory = await mkdtemp(join(tmpdir(), "mu-archive-baseline-"));
let rows;
try {
  const output = join(directory, "games.json");
  const exporter = fileURLToPath(new URL("../../scripts/archive/export_site.py", import.meta.url));
  const result = spawnSync("python3", [exporter, "--baseline-only", "--output", output], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || "Baseline export failed");
  rows = JSON.parse(await readFile(output, "utf8"));
} finally {
  await rm(directory, { recursive: true, force: true });
}

export default rows;
