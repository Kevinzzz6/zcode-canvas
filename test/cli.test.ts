import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { exeName } from "../src/installer/zcode.ts";
import { writeFuseFixture } from "./fuse-fixture.ts";
import { makeArchive } from "./make-archive.ts";

const cli = fileURLToPath(new URL("../src/cli/index.ts", import.meta.url));

function run(home: string, ...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", cli, ...args], { env: { ...process.env, ZCODE_CANVAS_HOME: home }, encoding: "utf8" });
}

test("the CLI sets and clears the pet's desktop mode with the same checks as the panel", () => {
  const home = mkdtempSync(join(tmpdir(), "zc-cli-pet-"));
  const config = () => JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as { pet?: Record<string, unknown> };
  assert.equal(run(home, "set", "pet.desktop", "true").status, 0);
  assert.equal(config().pet?.desktop, true);
  const bad = run(home, "set", "pet.desktop", "yes");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /pet\.desktop 的值 "yes" 无效/);
  assert.equal(config().pet?.desktop, true, "a rejected value leaves the config alone");
  assert.equal(run(home, "unset", "pet.desktop").status, 0);
  assert.equal("desktop" in (config().pet ?? {}), false);
});

test("CLI apply stops before deploying the runtime when ASAR integrity is enabled", (t) => {
  const root = mkdtempSync(join(tmpdir(), "zc-cli-integrity-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "canvas");
  const mac = process.platform === "darwin";
  const dir = join(root, mac ? "ZCode.app" : "ZCode");
  const exe = mac ? join(dir, "Contents", "MacOS", "ZCode") : join(dir, exeName(process.platform));
  const resources = mac ? join(dir, "Contents", "Resources") : join(dir, "resources");
  mkdirSync(dirname(exe), { recursive: true });
  mkdirSync(resources, { recursive: true });
  writeFileSync(exe, "");
  const asar = makeArchive(resources);
  writeFuseFixture({ dir, exe, asar }, 0x31);
  const original = readFileSync(asar);

  // `apply` uses the installed CLI layout to find its package.json.
  const packageRoot = join(root, "package");
  mkdirSync(packageRoot);
  writeFileSync(join(packageRoot, "package.json"), JSON.stringify({ version: "0.0.0-test", type: "module" }));
  const command = join(packageRoot, "dist", "cli.js");
  buildSync({ entryPoints: [cli], outfile: command, bundle: true, platform: "node", format: "esm" });
  const result = spawnSync(process.execPath, [command, "apply", "--zcode", dir], {
    env: { ...process.env, ZCODE_CANVAS_HOME: home },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /已开启 ASAR 完整性校验/);
  assert.equal(existsSync(home), false);
  assert.deepEqual(readFileSync(asar), original);
  assert.equal(existsSync(`${asar}.canvas-tmp`), false);
});
