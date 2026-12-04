// The official macOS signature of ZCode.app, kept aside so that `restore` can put it back.
//
// Patching app.asar breaks the bundle's seal, so the bundle is re-signed ad-hoc to keep it
// launchable (see zcode.ts). That ad-hoc signature is what ZCode's Computer Use refuses to work
// with: its helper serves only ZCode processes that pass ZCode's own signing requirement
// (docs/design.md, section 3). While Canvas is applied, Computer Use is therefore unavailable on
// macOS — and without a way back that does not need a re-install of ZCode, it would stay that way
// until one. The re-sign rewrites a small set of files only: the code binaries under Contents/MacOS
// and Contents/Frameworks, and the seal files. Those are copied into the Canvas home before the first
// re-sign, and `restore` puts them back next to the byte-exact app.asar, which hands back the app
// that was installed, signature included.
//
// darwin only. Nothing here is reached on Windows and Linux.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  chownSync,
  closeSync,
  constants as fsConstants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";

export type MacSignature = "developer-id" | "adhoc" | "unknown";

export interface BundleIdentity {
  bundleId: string | null;
  version: string | null;
  build: string | null;
}

export interface SignatureDependencies {
  /** codesign's description of a code object (codesign -dv --verbose=2; it reports on stderr). */
  details?: (path: string) => string;
  /** null when codesign --verify --deep --strict accepts the bundle, else what it complained about. */
  verification?: (bundle: string) => string | null;
  /** What a bundle's Info.plist says it is; null when it cannot be read. */
  identity?: (bundle: string) => BundleIdentity | null;
}

function codesign(args: string[]): { status: number | null; output: string } {
  const result = spawnSync("codesign", args, { encoding: "utf8" });
  return { status: result.status, output: `${result.stdout ?? ""}\n${result.stderr ?? ""}` };
}

const describeBundle: NonNullable<SignatureDependencies["details"]> = (path) => codesign(["-dv", "--verbose=2", path]).output;

const verifyBundle: NonNullable<SignatureDependencies["verification"]> = (path) => {
  const result = codesign(["--verify", "--deep", "--strict", path]);
  if (result.status === 0) return null;
  return result.output.trim().split("\n").slice(-2).join(" ") || `codesign exited with status ${result.status}`;
};

const readIdentity: NonNullable<SignatureDependencies["identity"]> = (bundle) => {
  const plist = join(bundle, "Contents", "Info.plist");
  if (!existsSync(plist)) return null;
  const result = spawnSync("plutil", ["-convert", "json", "-o", "-", plist], { encoding: "utf8" });
  if (result.status !== 0) return null;
  try {
    const info = JSON.parse(result.stdout) as Record<string, unknown>;
    const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
    return {
      bundleId: text(info.CFBundleIdentifier),
      version: text(info.CFBundleShortVersionString),
      build: text(info.CFBundleVersion),
    };
  } catch {
    return null;
  }
};

const NO_IDENTITY: BundleIdentity = { bundleId: null, version: null, build: null };

function sameIdentity(a: BundleIdentity, b: BundleIdentity): boolean {
  return a.bundleId === b.bundleId && a.version === b.version && a.build === b.build;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** How an app bundle is signed: by a Developer ID (ZCode's official release) or ad-hoc (what
 *  Canvas's re-sign leaves behind). Unsigned and unreadable bundles read as "unknown". */
export function macSignature(bundle: string, details: NonNullable<SignatureDependencies["details"]> = describeBundle): MacSignature {
  const report = details(bundle) ?? "";
  if (/^Signature=adhoc$/m.test(report)) return "adhoc";
  if (/^TeamIdentifier=[A-Z0-9]{10}$/m.test(report)) return "developer-id";
  return "unknown";
}

/** Every regular file under a bundle, as "/"-separated paths. Symlinks (a framework's Versions
 *  and Current links) are neither followed nor listed. With `skipResources`, every folder named
 *  Resources is left out — the app's payload and that of each nested app and framework, which the
 *  seal above it covers file by file and codesign --deep does not sign into. */
function bundleFiles(bundle: string, skipResources: boolean): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        if (entry.isFile()) files.push(relative(bundle, join(dir, entry.name)).split(sep).join("/"));
        continue;
      }
      if (!skipResources || entry.name !== "Resources") walk(join(dir, entry.name));
    }
  };
  walk(bundle);
  return files.sort();
}

// 32- and 64-bit Mach-O headers and fat binaries, as the first four bytes read little-endian.
const MACHO_MAGICS = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca]);

function isMachO(path: string): boolean {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const magic = Buffer.alloc(4);
    return readSync(fd, magic, 0, 4, 0) === 4 && MACHO_MAGICS.has(magic.readUInt32LE(0));
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * The files `codesign --force --deep` owns inside a bundle: the seal files (CodeResources) and what
 * it may re-sign, which is code outside Resources — the binaries in Contents/MacOS (the main
 * executable and its helpers), and what lies in Contents/Frameworks. That is a superset of what a
 * release of ZCode actually has had re-signed (3.18.2: 12 files, 196 MB; the rule names 21, 225 MB).
 * A file the re-sign leaves alone only costs space and is put back unchanged; one missing from here
 * would leave the bundle half official, which the verification after a put-back catches — it fails,
 * and the bundle is re-signed ad-hoc again.
 */
export function signedBundleFiles(bundle: string): string[] {
  return bundleFiles(bundle, true).filter((path) => basename(path) === "CodeResources" || isMachO(join(bundle, path)));
}

interface SignedFile {
  path: string;
  sha256: string;
  size: number;
  mode: number;
}

interface SignatureManifest {
  canvasVersion: string;
  identity: BundleIdentity;
  files: SignedFile[];
}

/** One backup per install, named after the bundle's canonical path. */
export function signatureBackupDir(home: string, bundle: string): string {
  let canonical = bundle;
  try {
    canonical = realpathSync(bundle);
  } catch {
    // Gone: the plain path still names the install it belonged to.
  }
  return join(home, "signature", createHash("sha256").update(canonical).digest("hex").slice(0, 16));
}

function sha256File(path: string): string {
  const hash = createHash("sha256");
  const chunk = Buffer.alloc(1024 * 1024);
  const fd = openSync(path, "r");
  try {
    for (;;) {
      const read = readSync(fd, chunk, 0, chunk.length, null);
      if (read === 0) return hash.digest("hex");
      hash.update(chunk.subarray(0, read));
    }
  } finally {
    closeSync(fd);
  }
}

/** Size of the regular file at `path`, null when there is none. */
function sizeOf(path: string): number | null {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  return stat?.isFile() ? stat.size : null;
}

function readManifest(dir: string): SignatureManifest | null {
  const path = join(dir, "manifest.json");
  if (!existsSync(path)) return null;
  try {
    const manifest = JSON.parse(readFileSync(path, "utf8")) as Partial<SignatureManifest> | null;
    if (!manifest?.identity || !Array.isArray(manifest.files) || manifest.files.length === 0) return null;
    for (const file of manifest.files) {
      if (!file || typeof file.path !== "string" || typeof file.size !== "number" || !/^[a-f0-9]{64}$/.test(file.sha256 ?? ""))
        return null;
      // A path out of the backup would let a damaged manifest write anywhere.
      if (file.path.split("/").some((part) => part === "" || part === "." || part === "..") || file.path.includes("\\")) return null;
    }
    return manifest as SignatureManifest;
  } catch {
    return null;
  }
}

function copiesPresent(dir: string, manifest: SignatureManifest): boolean {
  return manifest.files.every((file) => sizeOf(join(dir, "files", file.path)) === file.size);
}

export type SignatureBackupState = "none" | "unusable" | "other-version" | "ready";

/** Whether Canvas holds an official signature for this install, judged from the manifest and the
 *  sizes of the copies alone: "none" when it never saved one, "unusable" when the manifest or a copy
 *  is gone, "other-version" when it was saved from another build of ZCode (an official update
 *  replaced the app) or the bundle no longer says which one it is. */
export function signatureBackupState(home: string, bundle: string, deps: SignatureDependencies = {}): SignatureBackupState {
  const dir = signatureBackupDir(home, bundle);
  const manifest = readManifest(dir);
  if (!manifest) return existsSync(dir) ? "unusable" : "none";
  const identity = (deps.identity ?? readIdentity)(bundle);
  if (!identity || !sameIdentity(identity, manifest.identity)) return "other-version";
  return copiesPresent(dir, manifest) ? "ready" : "unusable";
}

export interface KeptSignature {
  result: "saved" | "kept" | "not-official";
  /** Size of the saved copies, for the number the CLI shows. */
  bytes: number;
}

/**
 * Copies a bundle's signed files aside, once per install: `restore` needs them original, and the
 * re-sign that follows this call is the last moment they exist. A bundle that is not signed with a
 * Developer ID leaves nothing to keep and is reported as "not-official". Throws — with the bundle
 * itself untouched — when the copies cannot be made: the caller is about to overwrite the originals,
 * so it must not go on without the backup.
 */
export function keepSignature(home: string, bundle: string, canvasVersion: string, deps: SignatureDependencies = {}): KeptSignature {
  if (macSignature(bundle, deps.details) !== "developer-id") return { result: "not-official", bytes: 0 };
  const identity = (deps.identity ?? readIdentity)(bundle);
  if (!identity) throw new Error(`读不出 ${bundle} 的 Info.plist，无法保留它的官方签名。没有改动 ZCode。`);
  const dir = signatureBackupDir(home, bundle);
  const manifest = readManifest(dir);
  if (manifest && sameIdentity(identity, manifest.identity) && copiesPresent(dir, manifest))
    return { result: "kept", bytes: manifest.files.reduce((sum, file) => sum + file.size, 0) };
  const staging = `${dir}.tmp`;
  rmSync(staging, { recursive: true, force: true });
  try {
    const files = signedBundleFiles(bundle);
    if (files.length === 0) throw new Error("里面找不到带签名的文件");
    const entries = files.map((path) => {
      const source = join(bundle, path);
      const target = join(staging, "files", path);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target, fsConstants.COPYFILE_FICLONE);
      const sha256 = sha256File(target);
      if (sha256 !== sha256File(source)) throw new Error(`备份 ${path} 时内容对不上`);
      const stat = statSync(source);
      return { path, sha256, size: stat.size, mode: stat.mode & 0o777 };
    });
    writeFileSync(
      join(staging, "manifest.json"),
      JSON.stringify({ canvasVersion, identity, files: entries } satisfies SignatureManifest, null, 2),
    );
    // The manifest is written last and the finished directory moves into place as a whole, so a
    // save that is interrupted never reads as a usable backup.
    rmSync(dir, { recursive: true, force: true });
    renameSync(staging, dir);
    return { result: "saved", bytes: entries.reduce((sum, file) => sum + file.size, 0) };
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw new Error(
      `无法保留 ${bundle} 的官方签名，而打补丁会把它覆盖掉（备份需要约 200 MB）: ${describe(error)}\n  没有改动 ZCode。`,
    );
  }
}

/** Staged next to the file it replaces: the official copy, renamed over the file once all are in place. */
const NEXT = ".canvas-signature-next";
/** In the backup directory from the first staged copy until the bundle either verified or was
 *  re-signed. A run that leaves it behind was interrupted. */
const RUNNING = "put-back-in-progress";

function dropStagedCopies(bundle: string): void {
  for (const path of bundleFiles(bundle, false)) if (path.endsWith(NEXT)) rmSync(join(bundle, path), { force: true });
}

/** True while an earlier run left a put-back unfinished; `status` only reports it. */
export function putBackInterrupted(home: string, bundle: string): boolean {
  return existsSync(join(signatureBackupDir(home, bundle), RUNNING));
}

/**
 * Ends what an earlier run could not. A bundle whose official signature was being put back and is
 * not finished is a mix of official and re-signed files, which no single signature describes. The
 * ad-hoc re-sign — the one a patch always ends with — turns any such mix back into one valid
 * signature. Returns what stands in the way of the re-sign, or null when there was nothing to
 * settle or it went through.
 */
export function settlePutBack(home: string, bundle: string, resign: (bundle: string) => string | null): string | null {
  const running = join(signatureBackupDir(home, bundle), RUNNING);
  dropStagedCopies(bundle);
  if (!existsSync(running)) return null;
  const problem = resign(bundle);
  // The marker stays while the re-sign did not go through: the next run settles again.
  if (problem === null) rmSync(running, { force: true });
  return problem;
}

export interface RestoredSignature {
  result: "official" | "no-backup" | "unusable" | "other-version" | "restored" | "failed" | "interrupted";
  detail?: string;
}

/**
 * Puts the official signature of an ad-hoc signed bundle back, so that the app is the one that was
 * installed again as far as Computer Use's helper and Gatekeeper are concerned. Only the files of
 * the manifest are touched, nothing until every copy is staged, then one rename per file. A bundle
 * that does not verify as a whole at the end is re-signed ad-hoc, which is how it came in.
 */
export function restoreSignature(
  home: string,
  bundle: string,
  resign: (bundle: string) => string | null,
  deps: SignatureDependencies = {},
): RestoredSignature {
  const dir = signatureBackupDir(home, bundle);
  const details = deps.details ?? describeBundle;
  const pending = settlePutBack(home, bundle, resign);
  if (pending !== null) return { result: "interrupted", detail: pending };
  if (macSignature(bundle, details) === "developer-id") return { result: "official" };
  const manifest = readManifest(dir);
  if (!manifest) return existsSync(dir) ? { result: "unusable" } : { result: "no-backup" };
  const identity = (deps.identity ?? readIdentity)(bundle);
  if (!identity || !sameIdentity(identity, manifest.identity)) return { result: "other-version" };

  const running = join(dir, RUNNING);
  // The bundle is no longer signed as a whole: back to the one ad-hoc signature, the way it came in.
  const failed = (detail: string): RestoredSignature => {
    const problem = resign(bundle);
    if (problem === null) rmSync(running, { force: true });
    return {
      result: "failed",
      detail:
        problem === null
          ? `${detail}；ZCode 保持 ad-hoc 签名。`
          : `${detail}；而且没能回到 ad-hoc 签名: ${problem}。ZCode 可能打不开，请手动执行: codesign --force --deep --sign - "${bundle}"`,
    };
  };
  try {
    const changed: SignedFile[] = [];
    for (const file of manifest.files) {
      const copy = join(dir, "files", file.path);
      if (sizeOf(copy) !== file.size || sha256File(copy) !== file.sha256)
        return { result: "unusable", detail: `备份里的 ${file.path} 已损坏` };
      const target = join(bundle, file.path);
      if (sizeOf(target) !== file.size || sha256File(target) !== file.sha256) changed.push(file);
    }
    if (changed.length === 0) return { result: "failed", detail: "每个文件都已是官方版本，签名却不是官方的" };
    writeFileSync(running, `${new Date().toISOString()}\n`);
    for (const file of changed) {
      const target = join(bundle, file.path);
      const next = `${target}${NEXT}`;
      const current = lstatSync(target, { throwIfNoEntry: false });
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(dir, "files", file.path), next, fsConstants.COPYFILE_FICLONE);
      const staged = statSync(next);
      // The file being replaced says who owns the app; the copy comes from the Canvas home.
      if (current && (staged.uid !== current.uid || staged.gid !== current.gid)) {
        try {
          chownSync(next, current.uid, current.gid);
        } catch {
          // Without the privileges the owner stays as it is; macOS launches the app either way.
        }
      }
      chmodSync(next, file.mode);
    }
    // Everything is staged before the first replacement, and each replacement is one rename.
    for (const file of changed) renameSync(`${join(bundle, file.path)}${NEXT}`, join(bundle, file.path));
    const problem = (deps.verification ?? verifyBundle)(bundle);
    if (problem !== null) throw new Error(problem);
    if (macSignature(bundle, details) !== "developer-id") throw new Error("放回之后签名仍不是官方的");
  } catch (error) {
    return failed(describe(error));
  }
  rmSync(running, { force: true });
  return { result: "restored" };
}
