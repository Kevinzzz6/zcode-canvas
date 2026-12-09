import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Installation } from "../src/installer/zcode.ts";

export function fixtureWire(state = 0x30): Buffer {
  return Buffer.concat([Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"), Buffer.from([1, 8, 0x31, 0x30, 0x31, 0x31, state, 0x31, 0x30, 0x31])]);
}

export function fixtureMachO(data: Buffer): Buffer {
  return Buffer.concat([Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), Buffer.alloc(28), data]);
}

export function writeFuseFixture(install: Installation, state = 0x30): void {
  if (process.platform !== "darwin") {
    writeFileSync(install.exe, fixtureWire(state));
    return;
  }
  const framework = join(install.dir, "Contents", "Frameworks", "Electron Framework.framework", "Electron Framework");
  mkdirSync(dirname(framework), { recursive: true });
  writeFileSync(framework, fixtureMachO(fixtureWire(state)));
}
