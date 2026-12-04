import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const script = join(import.meta.dir, "sync-upstream-skills.ts");

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(
    ["git", "-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args],
    { cwd },
  );
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

function writeFiles(root: string, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

// A local git repository standing in for the upstream skills repository.
function createUpstream(files: Record<string, string>) {
  const path = mkdtempSync(join(tmpdir(), "upstream-"));
  git(path, "init", "-q", "-b", "master");
  writeFiles(path, files);
  git(path, "add", "-A");
  git(path, "commit", "-q", "-m", "initial");
  return {
    path,
    commit: () => git(path, "rev-parse", "HEAD"),
    change(write: Record<string, string>, remove: string[] = []) {
      writeFiles(path, write);
      for (const p of remove) rmSync(join(path, p), { recursive: true });
      git(path, "add", "-A");
      git(path, "commit", "-q", "-m", "change");
    },
  };
}

// The plugin side: a manifest naming the upstream, and a skills folder.
function createPlugin(repo: string, manifestSkills: string[] = []) {
  const root = mkdtempSync(join(tmpdir(), "plugin-"));
  const skillsDir = join(root, "skills");
  mkdirSync(skillsDir);
  const manifestPath = join(root, "upstream-skills.json");
  writeFileSync(
    manifestPath,
    JSON.stringify({
      sources: [{ repo, ref: "master", license: "LICENSE.md", commit: "", skills: manifestSkills }],
    }),
  );
  return { skillsDir, manifestPath };
}

function runSync(plugin: { skillsDir: string; manifestPath: string }) {
  const result = Bun.spawnSync([
    "bun", "run", script, "--manifest", plugin.manifestPath, "--skills-dir", plugin.skillsDir,
  ]);
  return { exitCode: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

const startingFiles = {
  "LICENSE.md": "MIT license text",
  "README.md": "not a skill",
  "alpha/SKILL.md": "alpha v1",
  "alpha/notes.md": "alpha notes",
};

test("copies each upstream skill folder into the skills folder", () => {
  const upstream = createUpstream(startingFiles);
  const plugin = createPlugin(upstream.path);

  runSync(plugin);

  expect(readFileSync(join(plugin.skillsDir, "alpha", "SKILL.md"), "utf8")).toBe("alpha v1");
});

test("puts the upstream license file beside each copied skill", () => {
  const upstream = createUpstream(startingFiles);
  const plugin = createPlugin(upstream.path);

  runSync(plugin);

  expect(readFileSync(join(plugin.skillsDir, "alpha", "LICENSE.md"), "utf8")).toBe("MIT license text");
});

test("records the upstream commit it copied in the manifest", () => {
  const upstream = createUpstream(startingFiles);
  const plugin = createPlugin(upstream.path);

  runSync(plugin);

  const manifest = JSON.parse(readFileSync(plugin.manifestPath, "utf8"));
  expect(manifest.sources[0].commit).toBe(upstream.commit());
});

test("updates a previously copied skill to the upstream content", () => {
  const upstream = createUpstream(startingFiles);
  const plugin = createPlugin(upstream.path);
  runSync(plugin);
  upstream.change({ "alpha/SKILL.md": "alpha v2" });

  runSync(plugin);

  expect(readFileSync(join(plugin.skillsDir, "alpha", "SKILL.md"), "utf8")).toBe("alpha v2");
});

test("removes files from a copied skill that upstream deleted", () => {
  const upstream = createUpstream(startingFiles);
  const plugin = createPlugin(upstream.path);
  runSync(plugin);
  expect(existsSync(join(plugin.skillsDir, "alpha", "notes.md")), "precondition: the first sync copied notes.md").toBe(true);
  upstream.change({}, ["alpha/notes.md"]);

  runSync(plugin);

  expect(existsSync(join(plugin.skillsDir, "alpha", "notes.md"))).toBe(false);
});

test("removes a copied skill whose folder upstream deleted", () => {
  const upstream = createUpstream({ ...startingFiles, "beta/SKILL.md": "beta v1" });
  const plugin = createPlugin(upstream.path);
  runSync(plugin);
  expect(existsSync(join(plugin.skillsDir, "beta")), "precondition: the first sync copied beta").toBe(true);
  upstream.change({}, ["beta"]);

  runSync(plugin);

  expect(existsSync(join(plugin.skillsDir, "beta"))).toBe(false);
});

test("leaves a skill that did not come from upstream untouched when upstream adds one with the same name", () => {
  const upstream = createUpstream(startingFiles);
  const plugin = createPlugin(upstream.path);
  writeFiles(plugin.skillsDir, { "alpha/SKILL.md": "hand-written alpha" });

  runSync(plugin);

  expect(readFileSync(join(plugin.skillsDir, "alpha", "SKILL.md"), "utf8")).toBe("hand-written alpha");
});

test("exits with an error naming the skill when upstream adds a skill whose name is already taken", () => {
  const upstream = createUpstream(startingFiles);
  const plugin = createPlugin(upstream.path);
  writeFiles(plugin.skillsDir, { "alpha/SKILL.md": "hand-written alpha" });

  const result = runSync(plugin);

  expect({ exitCode: result.exitCode, namesSkill: result.stderr.includes("alpha") }).toEqual({
    exitCode: 1,
    namesSkill: true,
  });
});

test("reports which skills it added, updated, and removed", () => {
  const upstream = createUpstream({ ...startingFiles, "beta/SKILL.md": "beta v1" });
  const plugin = createPlugin(upstream.path);
  runSync(plugin);
  upstream.change({ "alpha/SKILL.md": "alpha v2", "gamma/SKILL.md": "gamma v1" }, ["beta"]);

  const result = runSync(plugin);

  expect(result.stdout).toContain("added: gamma\nupdated: alpha\nremoved: beta");
});
