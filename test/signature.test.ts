import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  keepSignature,
  macSignature,
  putBackInterrupted,
  restoreSignature,
  settlePutBack,
  signatureBackupDir,
  signatureBackupState,
  signedBundleFiles,
  type BundleIdentity,
  type SignatureDependencies,
} from "../src/installer/signature.ts";

// The binaries stand in as files that start with the 64-bit Mach-O magic. After the magic (or at the
// start of a seal) each owned file carries "<version>:<name>", so the "codesign" below can read the
// bundle on any platform: a bundle whose owned files are all official verifies and reads as a
// Developer ID bundle; one with an ad-hoc file among them reads as ad-hoc and does not verify.
const MACHO = Buffer.from([0xcf, 0xfa, 0xed, 0xfe]);
const OFFICIAL = "official";
const ADHOC = "ad-hoc";
const IDENTITY: BundleIdentity = { bundleId: "dev.zcode.app", version: "3.18.2", build: "3.18.2.10627" };

const MAIN = "Contents/MacOS/ZCode";
const FRAMEWORK = "Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework";
const FRAMEWORK_SEAL = "Contents/Frameworks/Electron Framework.framework/Versions/A/_CodeSignature/CodeResources";
const HELPER = "Contents/Frameworks/ZCode Helper.app/Contents/MacOS/ZCode Helper";
const SEAL = "Contents/_CodeSignature/CodeResources";

/** The files codesign --deep owns, what each holds when official, and whether it is a binary. */
const OWNED: Record<string, { name: string; binary: boolean }> = {
  [MAIN]: { name: "main", binary: true },
  [FRAMEWORK]: { name: "framework", binary: true },
  [HELPER]: { name: "helper", binary: true },
  [FRAMEWORK_SEAL]: { name: "nested seal", binary: false },
  [SEAL]: { name: "seal", binary: false },
};
const SORTED = Object.keys(OWNED).sort();

function contentOf(path: string, version: string): Buffer {
  return Buffer.concat([OWNED[path]!.binary ? MACHO : Buffer.alloc(0), Buffer.from(`${version}:${OWNED[path]!.name}`)]);
}

function makeBundle(): string {
  const root = mkdtempSync(join(tmpdir(), "zc-signature-"));
  const bundle = join(root, "ZCode.app");
  const write = (path: string, content: Buffer) => {
    mkdirSync(dirname(join(bundle, path)), { recursive: true });
    writeFileSync(join(bundle, path), content);
  };
  for (const path of SORTED) write(path, contentOf(path, OFFICIAL));
  chmodSync(join(bundle, MAIN), 0o755);
  write("Contents/Info.plist", Buffer.from("plist"));
  write("Contents/Resources/app.asar", Buffer.from("archive"));
  // Mach-O files under Contents/Resources are the app's payload, which codesign --deep leaves alone.
  write("Contents/Resources/app.asar.unpacked/node_modules/x/x.node", Buffer.concat([MACHO, Buffer.from("native module")]));
  write("Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/MacOS/ZCode Computer Use", Buffer.concat([MACHO, Buffer.from("cua helper")]));
  write("Contents/Frameworks/ZCode Helper.app/Contents/Resources/locale.pak", Buffer.from("strings"));
  // A framework links to its current version by name; the link is not followed.
  symlinkSync("Versions/Current/Electron Framework", join(bundle, "Contents/Frameworks/Electron Framework.framework/Electron Framework"));
  return bundle;
}

/** The version marker of an owned file, whatever bytes it starts with. */
function versionOf(bundle: string, path: string): string {
  const offset = OWNED[path]!.binary ? MACHO.length : 0;
  return readFileSync(join(bundle, path)).subarray(offset).toString().split(":")[0]!;
}

const versionsOf = (bundle: string) => SORTED.map((path) => versionOf(bundle, path));
const allAre = (bundle: string, version: string) => versionsOf(bundle).every((found) => found === version);

function codesignOf(bundle: string, identity: BundleIdentity = IDENTITY): SignatureDependencies {
  return {
    details: () =>
      versionsOf(bundle).includes(ADHOC)
        ? "Identifier=dev.zcode.app\nSignature=adhoc\nTeamIdentifier=not set\n"
        : "Identifier=dev.zcode.app\nAuthority=Developer ID Application: Example (8A5X4JJ39T)\nTeamIdentifier=8A5X4JJ39T\n",
    verification: () => (allAre(bundle, OFFICIAL) ? null : "a sealed resource is missing or invalid"),
    identity: () => identity,
  };
}

/** What the ad-hoc re-sign does: every file it owns is rewritten. */
function resignAdHoc(bundle: string): void {
  for (const path of SORTED) {
    mkdirSync(dirname(join(bundle, path)), { recursive: true });
    writeFileSync(join(bundle, path), contentOf(path, ADHOC));
  }
}

function stagedLeftovers(bundle: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else if (/\.canvas-signature-(prev|next)$/.test(entry.name)) found.push(entry.name);
    }
  };
  walk(bundle);
  return found;
}

function cleanup(...dirs: string[]): void {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
}

/** The ad-hoc re-sign as a put-back asks for it: the bundle is rewritten and nothing stands in the way. */
const reSign = (bundle: string): string | null => {
  resignAdHoc(bundle);
  return null;
};

test("signedBundleFiles are the code and the seals outside Contents/Resources, and links are not followed", () => {
  const bundle = makeBundle();
  assert.deepEqual(signedBundleFiles(bundle), SORTED);
  cleanup(dirname(bundle));
});

test("macSignature tells an official bundle from an ad-hoc one", () => {
  const bundle = makeBundle();
  const { details } = codesignOf(bundle);
  assert.equal(macSignature(bundle, details), "developer-id");
  resignAdHoc(bundle);
  assert.equal(macSignature(bundle, details), "adhoc");
  assert.equal(macSignature(bundle, () => "…: bundle format unrecognized, invalid, or unsuitable"), "unknown");
  cleanup(dirname(bundle));
});

/**
 * A bundle and a Canvas home, with the official signature kept and the bundle then re-signed ad-hoc:
 * the state `restore` finds on a Mac where Canvas is applied.
 */
function applied(): { bundle: string; home: string; deps: SignatureDependencies } {
  const bundle = makeBundle();
  const home = mkdtempSync(join(tmpdir(), "zc-signature-home-"));
  const deps = codesignOf(bundle);
  keepSignature(home, bundle, "0.0.0-test", deps);
  resignAdHoc(bundle);
  chmodSync(join(bundle, MAIN), 0o600);
  return { bundle, home, deps };
}

test("keepSignature copies the signed files once per install", () => {
  const bundle = makeBundle();
  const home = mkdtempSync(join(tmpdir(), "zc-signature-home-"));
  const deps = codesignOf(bundle);
  assert.equal(signatureBackupState(home, bundle, deps), "none");

  const saved = keepSignature(home, bundle, "0.6.0-test", deps);
  assert.equal(saved.result, "saved");
  assert.ok(saved.bytes > 0);
  const dir = signatureBackupDir(home, bundle);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as {
    canvasVersion: string;
    identity: BundleIdentity;
    files: { path: string; sha256: string; size: number; mode: number }[];
  };
  assert.equal(manifest.canvasVersion, "0.6.0-test");
  assert.deepEqual(manifest.identity, IDENTITY);
  assert.deepEqual(manifest.files.map((file) => file.path).sort(), SORTED);
  for (const path of SORTED) assert.ok(readFileSync(join(dir, "files", path)).equals(contentOf(path, OFFICIAL)), `${path} was copied as it is`);
  assert.equal(manifest.files.find((file) => file.path === MAIN)?.mode, 0o755);
  assert.equal(signatureBackupState(home, bundle, deps), "ready");

  // Already kept for this install: not made again while the bundle is official.
  const copied = statSync(join(dir, "files", MAIN)).mtimeMs;
  assert.deepEqual(keepSignature(home, bundle, "0.6.1-test", deps), { result: "kept", bytes: saved.bytes });
  assert.equal(statSync(join(dir, "files", MAIN)).mtimeMs, copied);
  // Once re-signed the originals are gone, so there is nothing more to keep; what was kept remains.
  resignAdHoc(bundle);
  assert.deepEqual(keepSignature(home, bundle, "0.6.1-test", deps), { result: "not-official", bytes: 0 });
  assert.equal(signatureBackupState(home, bundle, deps), "ready");
  assert.equal(statSync(join(dir, "files", MAIN)).mtimeMs, copied);

  // Without a backup nothing is kept of an ad-hoc bundle.
  rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(keepSignature(home, bundle, "0.6.1-test", deps), { result: "not-official", bytes: 0 });
  assert.equal(existsSync(dir), false);
  cleanup(dirname(bundle), home);
});

test("restoreSignature puts the official files back, byte for byte and with their modes", () => {
  const { bundle, home, deps } = applied();
  assert.ok(allAre(bundle, ADHOC));
  assert.deepEqual(restoreSignature(home, bundle, reSign, deps), { result: "restored" });
  for (const path of SORTED) assert.ok(readFileSync(join(bundle, path)).equals(contentOf(path, OFFICIAL)), `${path} is official again`);
  assert.equal(statSync(join(bundle, MAIN)).mode & 0o777, 0o755);
  assert.deepEqual(stagedLeftovers(bundle), []);
  // Nothing left to do for a bundle that is official again.
  assert.deepEqual(restoreSignature(home, bundle, reSign, deps), { result: "official" });
  assert.equal(existsSync(join(signatureBackupDir(home, bundle), "restore-in-progress")), false);
  cleanup(dirname(bundle), home);
});

test("without a backup restoreSignature has nothing to put back and leaves the bundle alone", () => {
  const bundle = makeBundle();
  const home = mkdtempSync(join(tmpdir(), "zc-signature-home-"));
  const deps = codesignOf(bundle);
  resignAdHoc(bundle);
  assert.deepEqual(restoreSignature(home, bundle, reSign, deps), { result: "no-backup" });
  assert.ok(allAre(bundle, ADHOC));
  assert.equal(signatureBackupState(home, bundle, deps), "none");
  cleanup(dirname(bundle), home);
});

test("a damaged copy is not used: the outcome says which file, and the bundle stays as it was", () => {
  const { bundle, home, deps } = applied();
  // Damaged in place: the size is unchanged, so only reading it tells.
  const copy = join(signatureBackupDir(home, bundle), "files", FRAMEWORK);
  const bytes = readFileSync(copy);
  bytes[bytes.length - 1] = bytes[bytes.length - 1]! === 0x21 ? 0x22 : 0x21;
  writeFileSync(copy, bytes);
  assert.equal(signatureBackupState(home, bundle, deps), "ready", "a size check cannot see this");
  const result = restoreSignature(home, bundle, reSign, deps);
  assert.equal(result.result, "unusable");
  assert.match(result.detail ?? "", /Electron Framework/);
  assert.ok(allAre(bundle, ADHOC));
  assert.deepEqual(stagedLeftovers(bundle), []);
  cleanup(dirname(bundle), home);
});

test("a missing copy makes the backup unusable", () => {
  const { bundle, home, deps } = applied();
  rmSync(join(signatureBackupDir(home, bundle), "files", SEAL));
  assert.equal(signatureBackupState(home, bundle, deps), "unusable");
  assert.equal(restoreSignature(home, bundle, reSign, deps).result, "unusable");
  assert.ok(allAre(bundle, ADHOC));
  cleanup(dirname(bundle), home);
});

test("a backup from another build of ZCode is not put onto this one", () => {
  const { bundle, home, deps } = applied();
  // An official update replaced the app: another build, in the same place.
  const updated = { ...IDENTITY, build: "3.18.2.11000" };
  assert.equal(signatureBackupState(home, bundle, codesignOf(bundle, updated)), "other-version");
  assert.deepEqual(restoreSignature(home, bundle, reSign, { ...deps, identity: () => updated }), { result: "other-version" });
  assert.ok(allAre(bundle, ADHOC));
  assert.deepEqual(restoreSignature(home, bundle, reSign, { ...deps, identity: () => null }), { result: "other-version" });
  assert.ok(allAre(bundle, ADHOC));
  cleanup(dirname(bundle), home);
});

test("when the put-back does not verify, the bundle is re-signed ad-hoc", () => {
  const { bundle, home, deps } = applied();
  const result = restoreSignature(home, bundle, reSign, { ...deps, verification: () => "a sealed resource is missing or invalid" });
  assert.equal(result.result, "failed");
  assert.equal(result.detail, "a sealed resource is missing or invalid；ZCode 保持 ad-hoc 签名。");
  assert.ok(allAre(bundle, ADHOC));
  assert.deepEqual(stagedLeftovers(bundle), []);
  assert.equal(putBackInterrupted(home, bundle), false);
  // The official copies are still there for the next attempt.
  assert.equal(signatureBackupState(home, bundle, deps), "ready");
  assert.deepEqual(restoreSignature(home, bundle, reSign, deps), { result: "restored" });
  cleanup(dirname(bundle), home);
});

test("a manifest that does not name real files is unusable, wherever it points", () => {
  const { bundle, home, deps } = applied();
  const dir = signatureBackupDir(home, bundle);
  const manifestPath = join(dir, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { files: { path: string }[] };
  const outside = join(dirname(bundle), "outside.txt");
  manifest.files.push({ ...manifest.files[0]!, path: "../../outside.txt" });
  writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.equal(signatureBackupState(home, bundle, deps), "unusable");
  assert.equal(restoreSignature(home, bundle, reSign, deps).result, "unusable");
  assert.equal(existsSync(outside), false);
  assert.ok(allAre(bundle, ADHOC));
  cleanup(dirname(bundle), home);
});

test("a put-back that was interrupted is re-signed ad-hoc before anything else", () => {
  const { bundle, home, deps } = applied();
  // The run died after the main executable had been replaced and the helper's copy was staged.
  writeFileSync(join(signatureBackupDir(home, bundle), "put-back-in-progress"), "interrupted\n");
  writeFileSync(join(bundle, MAIN), contentOf(MAIN, OFFICIAL));
  writeFileSync(`${join(bundle, HELPER)}.canvas-signature-next`, contentOf(HELPER, OFFICIAL));
  assert.equal(putBackInterrupted(home, bundle), true);
  // The backup says another build, so the call stops right after settling.
  const otherBuild = { ...IDENTITY, build: "3.18.2.11000" };
  assert.equal(restoreSignature(home, bundle, reSign, { ...deps, identity: () => otherBuild }).result, "other-version");
  assert.ok(allAre(bundle, ADHOC), "the mix carries one ad-hoc signature again");
  assert.deepEqual(stagedLeftovers(bundle), []);
  assert.equal(putBackInterrupted(home, bundle), false);

  // Copies staged by a run that died before anything was replaced are just removed.
  writeFileSync(`${join(bundle, HELPER)}.canvas-signature-next`, contentOf(HELPER, OFFICIAL));
  assert.equal(settlePutBack(home, bundle, () => assert.fail("nothing to re-sign")), null);
  assert.deepEqual(stagedLeftovers(bundle), []);
  assert.ok(allAre(bundle, ADHOC));
  // From the settled state the put-back goes through.
  assert.deepEqual(restoreSignature(home, bundle, reSign, deps), { result: "restored" });
  assert.ok(allAre(bundle, OFFICIAL));
  cleanup(dirname(bundle), home);
});

test("when even the re-sign fails the bundle stays marked, so the next run settles it again", () => {
  const { bundle, home, deps } = applied();
  const stuck = () => "codesign: internal error";
  // Interrupted earlier, and settling does not go through.
  writeFileSync(join(signatureBackupDir(home, bundle), "put-back-in-progress"), "interrupted\n");
  const interrupted = restoreSignature(home, bundle, stuck, deps);
  assert.equal(interrupted.result, "interrupted");
  assert.equal(interrupted.detail, "codesign: internal error");
  assert.equal(putBackInterrupted(home, bundle), true);
  // A put-back that does not verify, and the re-sign that should undo it does not go through either:
  // this time with no earlier interruption to settle first.
  rmSync(join(signatureBackupDir(home, bundle), "put-back-in-progress"));
  const failed = restoreSignature(home, bundle, stuck, { ...deps, verification: () => "a sealed resource is missing or invalid" });
  assert.equal(failed.result, "failed");
  assert.match(failed.detail ?? "", /没能回到 ad-hoc 签名: codesign: internal error/);
  assert.match(failed.detail ?? "", /codesign --force --deep --sign - "/);
  assert.equal(putBackInterrupted(home, bundle), true);
  cleanup(dirname(bundle), home);
});
