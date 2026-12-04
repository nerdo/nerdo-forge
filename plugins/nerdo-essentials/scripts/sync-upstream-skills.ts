/**
 * Copies skills from upstream git repositories into this plugin's skills folder.
 *
 * Each source in upstream-skills.json names a repository, a branch, and the license
 * file to keep beside every skill copied from it. A skill is any top-level folder in
 * the repository that holds a SKILL.md. The script replaces each copied skill whole,
 * removes skills the repository no longer has, and records the commit it copied.
 * It refuses to overwrite a skill folder that did not come from that source.
 *
 * Usage: bun run skills:sync [--manifest <path>] [--skills-dir <path>]
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { type } from "arktype";

const Source = type({
  repo: "string > 0",
  ref: "string > 0",
  license: "string > 0",
  commit: "string",
  skills: "string[]",
});

const Manifest = type({ sources: Source.array() });
type Manifest = typeof Manifest.infer;
type Source = typeof Source.infer;

export class ManifestInvalidError extends Error {
  constructor(path: string, summary: string) {
    super(`${path} is not a valid upstream skills manifest:\n${summary}`);
    this.name = "ManifestInvalidError";
  }
}

export class SkillNameTakenError extends Error {
  constructor(skill: string, repo: string) {
    super(
      `${repo} has a skill named "${skill}", but the skills folder already holds a "${skill}" that did not come from it. ` +
        `Rename or remove the local skill, then run the sync again.`,
    );
    this.name = "SkillNameTakenError";
  }
}

export class GitCommandError extends Error {
  constructor(args: string[], stderr: string) {
    super(`git ${args.join(" ")} failed:\n${stderr}`);
    this.name = "GitCommandError";
  }
}

interface SourceReport {
  repo: string;
  commit: string;
  added: string[];
  updated: string[];
  removed: string[];
}

function git(args: string[]): string {
  const result = Bun.spawnSync(["git", ...args]);
  if (result.exitCode !== 0) throw new GitCommandError(args, result.stderr.toString());
  return result.stdout.toString().trim();
}

function readManifest(path: string): Manifest {
  const result = Manifest(JSON.parse(readFileSync(path, "utf8")));
  if (result instanceof type.errors) throw new ManifestInvalidError(path, result.summary);
  return result;
}

// Every file under a folder, keyed by its path inside the folder, so two copies compare by content.
function snapshot(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const path = join(dir, entry);
    if (statSync(path).isFile()) files.set(relative(dir, path), readFileSync(path, "utf8"));
  }
  return files;
}

function sameContent(a: Map<string, string>, b: Map<string, string>): boolean {
  return a.size === b.size && [...a].every(([path, content]) => b.get(path) === content);
}

function upstreamSkillNames(checkout: string): string[] {
  return readdirSync(checkout, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(checkout, entry.name, "SKILL.md")))
    .map((entry) => entry.name)
    .sort();
}

function syncSource(source: Source, skillsDir: string): { source: Source; report: SourceReport } {
  const checkout = mkdtempSync(join(tmpdir(), "upstream-skills-"));
  try {
    git(["clone", "--quiet", "--depth", "1", "--branch", source.ref, source.repo, checkout]);
    const commit = git(["-C", checkout, "rev-parse", "HEAD"]);
    const names = upstreamSkillNames(checkout);

    // Check every name before writing anything, so a refusal leaves the skills folder as it was.
    for (const name of names) {
      if (!source.skills.includes(name) && existsSync(join(skillsDir, name))) {
        throw new SkillNameTakenError(name, source.repo);
      }
    }

    const report: SourceReport = { repo: source.repo, commit, added: [], updated: [], removed: [] };
    for (const name of names) {
      const target = join(skillsDir, name);
      const before = snapshot(target);
      rmSync(target, { recursive: true, force: true });
      cpSync(join(checkout, name), target, { recursive: true });
      cpSync(join(checkout, source.license), join(target, source.license));
      if (!source.skills.includes(name)) report.added.push(name);
      else if (!sameContent(before, snapshot(target))) report.updated.push(name);
    }
    for (const name of source.skills) {
      if (!names.includes(name)) {
        rmSync(join(skillsDir, name), { recursive: true, force: true });
        report.removed.push(name);
      }
    }
    return { source: { ...source, commit, skills: names }, report };
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
}

function formatReport(report: SourceReport): string {
  const list = (names: string[]) => (names.length ? names.join(", ") : "none");
  return [
    `${report.repo} @ ${report.commit}`,
    `added: ${list(report.added)}`,
    `updated: ${list(report.updated)}`,
    `removed: ${list(report.removed)}`,
  ].join("\n");
}

export function syncUpstreamSkills(manifestPath: string, skillsDir: string): SourceReport[] {
  const sources = [...readManifest(manifestPath).sources];
  const reports: SourceReport[] = [];
  for (const [index, source] of sources.entries()) {
    const result = syncSource(source, skillsDir);
    sources[index] = result.source;
    reports.push(result.report);
    // Record each source as soon as its files change, so a later refusal cannot orphan them.
    writeFileSync(manifestPath, JSON.stringify({ sources }, null, 2) + "\n");
  }
  return reports;
}

if (import.meta.main) {
  const pluginRoot = join(import.meta.dirname, "..");
  const { values } = parseArgs({
    options: {
      manifest: { type: "string", default: join(pluginRoot, "upstream-skills.json") },
      "skills-dir": { type: "string", default: join(pluginRoot, "skills") },
    },
  });
  try {
    const reports = syncUpstreamSkills(values.manifest, values["skills-dir"]);
    console.log(reports.map(formatReport).join("\n\n"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
