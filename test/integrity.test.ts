import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { assertAsarIntegrityDisabled } from "../src/installer/integrity.ts";
import { fixtureMachO, fixtureWire } from "./fuse-fixture.ts";

function fixtureInstall(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "zc-integrity-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, exe: join(dir, "ZCode"), asar: join(dir, "app.asar") };
}

test("the Windows and Linux integrity checks only accept a confirmed disabled fuse", (t) => {
  const install = fixtureInstall(t);
  for (const platform of ["win32", "linux"] as const) {
    const fuseAtChunkBoundary = Buffer.concat([Buffer.alloc(1024 * 1024 - 5), fixtureWire()]);
    writeFileSync(install.exe, fuseAtChunkBoundary);
    assert.doesNotThrow(() => assertAsarIntegrityDisabled(install, platform));
    assert.deepEqual(readFileSync(install.exe), fuseAtChunkBoundary);

    writeFileSync(install.exe, fixtureWire(0x31));
    assert.throws(() => assertAsarIntegrityDisabled(install, platform), /已开启 ASAR 完整性校验/);
  }
});

test("missing, duplicate, truncated, unsupported, and unknown fuse records fail closed", (t) => {
  const install = fixtureInstall(t);
  const versionTwo = fixtureWire();
  versionTwo[versionTwo.length - 10] = 2;
  const complete = fixtureWire();
  for (const [label, bytes] of [
    ["missing", Buffer.alloc(64)],
    ["duplicate", Buffer.concat([complete, complete])],
    ["truncated wire", complete.subarray(0, -1)],
    ["truncated header", complete.subarray(0, -9)],
    ["unsupported version", versionTwo],
    ["removed", fixtureWire(0x72)],
    ["unknown state", fixtureWire(0x90)],
  ] as const) {
    writeFileSync(install.exe, bytes);
    assert.throws(() => assertAsarIntegrityDisabled(install, "win32"), /无法确认.*ASAR 完整性校验状态/, label);
  }
  rmSync(install.exe);
  assert.throws(() => assertAsarIntegrityDisabled(install, "linux"), /无法确认.*ASAR 完整性校验状态/);
});

function fixtureUniversal(slices: Buffer[], wide: boolean): Buffer {
  const entrySize = wide ? 32 : 20;
  const header = Buffer.alloc(8 + slices.length * entrySize);
  header.writeUInt32BE(wide ? 0xcafebabf : 0xcafebabe, 0);
  header.writeUInt32BE(slices.length, 4);
  let start = header.length;
  for (const [index, slice] of slices.entries()) {
    const entry = 8 + index * entrySize;
    if (wide) {
      header.writeBigUInt64BE(BigInt(start), entry + 8);
      header.writeBigUInt64BE(BigInt(slice.length), entry + 16);
    } else {
      header.writeUInt32BE(start, entry + 8);
      header.writeUInt32BE(slice.length, entry + 12);
    }
    start += slice.length;
  }
  return Buffer.concat([header, ...slices]);
}

test("macOS uses the Electron Framework fuse, independent of plist hash metadata", (t) => {
  const install = fixtureInstall(t);
  const framework = join(install.dir, "Contents", "Frameworks", "Electron Framework.framework", "Electron Framework");
  mkdirSync(dirname(framework), { recursive: true });
  // The launcher is deliberately not an Electron fuse carrier.
  writeFileSync(install.exe, "launcher");
  const disabled = fixtureMachO(fixtureWire());
  const enabled = fixtureMachO(fixtureWire(0x31));

  writeFileSync(framework, enabled);
  assert.throws(() => assertAsarIntegrityDisabled(install, "darwin"), /已开启 ASAR 完整性校验/);
  writeFileSync(join(install.dir, "Contents", "Info.plist"),
    `<plist><dict><key>ElectronAsarIntegrity</key><dict><key>Resources/app.asar</key><dict><key>algorithm</key><string>SHA256</string><key>hash</key><string>${"a".repeat(64)}</string></dict></dict></dict></plist>`);
  writeFileSync(framework, disabled);
  assert.doesNotThrow(() => assertAsarIntegrityDisabled(install, "darwin"));

  for (const wide of [false, true]) {
    writeFileSync(framework, fixtureUniversal([disabled, disabled], wide));
    assert.doesNotThrow(() => assertAsarIntegrityDisabled(install, "darwin"));
    writeFileSync(framework, fixtureUniversal([disabled, enabled], wide));
    assert.throws(() => assertAsarIntegrityDisabled(install, "darwin"), /已开启 ASAR 完整性校验/);
    writeFileSync(framework, fixtureUniversal([disabled, fixtureMachO(Buffer.alloc(0))], wide));
    assert.throws(() => assertAsarIntegrityDisabled(install, "darwin"), /无法确认.*ASAR 完整性校验状态/);
  }
});
