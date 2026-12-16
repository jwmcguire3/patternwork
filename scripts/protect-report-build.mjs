import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Next's absolute exclude globs can miss Windows paths. Apply the same boundary
// to each server file list before packaging, without opening any report files.
const privateRoots = new Set([
  ".qualification", ".report-dev", ".codex-temp", ".tmp", "tmp", "output", "report-runs",
  ".patternwork-rebuild-backups", ".patternwork-repair-backups",
]);

export function isLocalReportFile(root, trace, entry, paths = path) {
  const file = paths.resolve(paths.dirname(trace), entry);
  const [folder] = paths.relative(root, file).split(paths.sep);
  // Preserve the tracked qualification/ fixtures and packages named e.g. node_modules/tmp.
  return privateRoots.has(paths === path.win32 ? folder.toLowerCase() : folder);
}

export async function protectReportBuild(root = process.cwd()) {
  const build = path.join(root, ".next");
  const files = [
    ...await readdir(build, { withFileTypes: true }),
    ...await readdir(path.join(build, "server"), { withFileTypes: true, recursive: true }),
  ].filter(file => file.isFile() && file.name.endsWith(".nft.json"));
  if (!files.length) throw new Error("Missing Next.js server file lists.");
  let removed = 0;
  for (const file of files) {
    const trace = path.join(file.parentPath, file.name);
    const manifest = JSON.parse(await readFile(trace, "utf8"));
    const retained = manifest.files.filter(entry => !isLocalReportFile(root, trace, entry));
    if (retained.length !== manifest.files.length) {
      removed += manifest.files.length - retained.length;
      await writeFile(trace, JSON.stringify({ ...manifest, files: retained }));
    }
  }
  return { checked: files.length, removed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { checked, removed } = await protectReportBuild();
  console.log(`Checked ${checked} server file lists. Excluded ${removed} local report file references.`);
}
