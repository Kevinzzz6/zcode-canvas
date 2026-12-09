import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import type { Installation } from "./zcode.ts";

// Electron's v1 wire: sentinel, version byte, length byte, then one byte per fuse.
// https://github.com/electron/fuses/blob/main/src/config.ts
const FUSE_SENTINEL = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
const ASAR_INTEGRITY_FUSE = 4;
const FUSE_DISABLED = 0x30;
const FUSE_ENABLED = 0x31;
const FUSE_REMOVED = 0x72;
const SCAN_CHUNK_SIZE = 1024 * 1024;

interface BinaryRange {
  start: number;
  end: number;
}

function readBytes(fd: number, start: number, length: number): Buffer {
  const result = Buffer.allocUnsafe(length);
  if (readSync(fd, result, 0, length, start) !== length) throw new Error("二进制文件不完整");
  return result;
}

const MACH_O_MAGICS = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe]);

function macFuseRanges(fd: number, size: number): BinaryRange[] {
  const header = readBytes(fd, 0, 8);
  const magic = header.readUInt32BE(0);
  if (MACH_O_MAGICS.has(magic)) return [{ start: 0, end: size }];

  // Universal Mach-O files carry a separate fuse wire in each architecture slice.
  const wide = magic === 0xcafebabf || magic === 0xbfbafeca;
  const littleEndian = magic === 0xbebafeca || magic === 0xbfbafeca;
  if (magic !== 0xcafebabe && !littleEndian && !wide) throw new Error("无法识别 Electron Framework 的 Mach-O 格式");
  const uint32 = (buffer: Buffer, offset: number) => littleEndian ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
  const count = uint32(header, 4);
  const entrySize = wide ? 32 : 20;
  const tableEnd = header.length + count * entrySize;
  if (count < 1 || count > 16 || tableEnd > size) throw new Error("Electron Framework 的架构表不完整");
  const entries = readBytes(fd, header.length, tableEnd - header.length);
  const uint64 = (buffer: Buffer, offset: number) => Number(littleEndian ? buffer.readBigUInt64LE(offset) : buffer.readBigUInt64BE(offset));
  const readField = wide ? uint64 : uint32;
  const ranges: BinaryRange[] = [];
  for (let index = 0; index < count; index++) {
    const entry = index * entrySize;
    const start = readField(entries, entry + 8);
    const length = readField(entries, entry + (wide ? 16 : 12));
    const end = start + length;
    if (!Number.isSafeInteger(end) || start < tableEnd || length < 8 || end > size ||
        !MACH_O_MAGICS.has(readBytes(fd, start, 4).readUInt32BE(0))) {
      throw new Error("Electron Framework 的架构切片无效");
    }
    ranges.push({ start, end });
  }
  ranges.sort((left, right) => left.start - right.start);
  if (ranges.some((range, index) => index > 0 && range.start < ranges[index - 1]!.end)) {
    throw new Error("Electron Framework 的架构切片重叠");
  }
  return ranges;
}

function readFuse(fd: number, { start, end }: BinaryRange): boolean {
  // Overlap adjacent chunks so a marker on a chunk boundary is still found. A
  // complete marker can only start within one chunk's non-overlapping portion.
  const buffer = Buffer.allocUnsafe(SCAN_CHUNK_SIZE + FUSE_SENTINEL.length - 1);
  let wireStart: number | undefined;
  for (let offset = start; offset < end; offset += SCAN_CHUNK_SIZE) {
    const length = Math.min(buffer.length, end - offset);
    if (readSync(fd, buffer, 0, length, offset) !== length) throw new Error("Electron 二进制文件不完整");
    const chunk = buffer.subarray(0, length);
    const marker = chunk.indexOf(FUSE_SENTINEL);
    if (marker === -1) continue;
    if (wireStart !== undefined || chunk.indexOf(FUSE_SENTINEL, marker + 1) !== -1) {
      throw new Error("发现多条 Electron fuse 记录");
    }
    wireStart = offset + marker + FUSE_SENTINEL.length;
  }
  if (wireStart === undefined) throw new Error("找不到 Electron fuse 记录");
  if (wireStart + 2 > end) throw new Error("Electron fuse 记录不完整");
  const [version, length] = readBytes(fd, wireStart, 2);
  if (version !== 1) throw new Error(`不支持 Electron fuse 格式版本 ${version}`);
  if (length === undefined || length <= ASAR_INTEGRITY_FUSE || wireStart + 2 + length > end) {
    throw new Error("Electron fuse 记录不完整");
  }
  const wire = readBytes(fd, wireStart + 2, length);
  if (wire.some((value) => value !== FUSE_ENABLED && value !== FUSE_DISABLED && value !== FUSE_REMOVED)) {
    throw new Error("Electron fuse 记录包含未知状态");
  }
  const state = wire[ASAR_INTEGRITY_FUSE];
  if (state === FUSE_REMOVED) throw new Error("此 Electron 版本已移除 ASAR 完整性校验开关");
  return state === FUSE_ENABLED;
}

function readIntegrityFuse(file: string, platform: NodeJS.Platform): boolean {
  const fd = openSync(file, "r");
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error("Electron 二进制路径不是普通文件");
    const ranges = platform === "darwin" ? macFuseRanges(fd, stat.size) : [{ start: 0, end: stat.size }];
    const states = ranges.map((range) => readFuse(fd, range));
    return states.includes(true);
  } finally {
    closeSync(fd);
  }
}

export function assertAsarIntegrityDisabled(
  install: Installation,
  platform: NodeJS.Platform = process.platform,
): void {
  // macOS's Info.plist entry supplies hashes once the Framework fuse is enabled.
  // Its presence or absence alone cannot tell us whether Electron enforces them.
  const binary = platform === "darwin"
    ? join(install.dir, "Contents", "Frameworks", "Electron Framework.framework", "Electron Framework")
    : install.exe;
  let enabled: boolean;
  try {
    enabled = readIntegrityFuse(binary, platform);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`无法确认 ZCode 的 ASAR 完整性校验状态：${detail}。Canvas 已停止安装。`, { cause: error });
  }
  if (enabled) throw new Error("此 ZCode 构建已开启 ASAR 完整性校验；修改 app.asar 可能导致 ZCode 无法启动，Canvas 已停止安装。");
}
