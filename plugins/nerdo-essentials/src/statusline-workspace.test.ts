import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const statusline = join(import.meta.dir, "statusline.ts");
let base: string;
let defaultRoot: string;
let childRoot: string;

function sh(cwd: string, cmd: string[]): void {
  const r = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")} failed: ${r.stderr.toString()}`);
}

function renderIn(cwd: string): string {
  const input = JSON.stringify({
    model: { display_name: "Test Model" },
    output_style: { name: "default" },
    workspace: { current_dir: cwd, project_dir: cwd },
  });
  const r = Bun.spawnSync(["bun", statusline], { cwd, stdin: Buffer.from(input), stdout: "pipe" });
  return r.stdout.toString();
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "statusline-ws-"));
  defaultRoot = join(base, "shop");
  childRoot = join(base, "shop.cart-totals.default");
  sh(base, ["jj", "git", "init", defaultRoot]);
  sh(defaultRoot, ["jj", "workspace", "add", "--name", "cart-totals", childRoot]);
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

test("the status line names the jj workspace when the session works in one other than default", () => {
  expect(renderIn(childRoot)).toContain("workspace cart-totals");
});

test("the status line shows no workspace label in the default workspace", () => {
  expect(renderIn(defaultRoot)).not.toContain("workspace ");
});
