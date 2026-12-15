import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { watchHome } from "../src/runtime/watch.ts";
import { CHANNEL_CSS, decodeState, encodeState, PROTOCOL_VERSION } from "../src/shared/protocol.ts";

test("the IPC codec round-trips the current protocol and tolerates its own past", () => {
  assert.deepEqual(encodeState("body { color: red }"), { v: PROTOCOL_VERSION, css: "body { color: red }" });
  assert.equal(decodeState(encodeState("body { color: red }"))?.css, "body { color: red }");
  const rail = { accent: "#123456", background: "#101110", logo: "file:///theme/logo.svg" };
  assert.deepEqual(decodeState(encodeState("css", rail))?.rail, rail);
  // A main process from before payloads were versioned sent a bare string.
  assert.equal(decodeState("body { color: red }")?.css, "body { color: red }");
  assert.equal(decodeState("")?.css, "");
  assert.equal(decodeState("html { --zc-rail-fill: 1; }")?.rail, undefined);
});

test("payloads from an incompatible newer protocol are ignored, not half-applied", () => {
  assert.equal(decodeState({ v: PROTOCOL_VERSION + 1, css: "x", tokens: {} }), null);
  assert.equal(decodeState({ css: "missing version" }), null);
  assert.equal(decodeState(null), null);
  assert.equal(decodeState(42), null);
});

test("session preload waits for the document root and only the initial message can start a rail", () => {
  const script = buildSync({
    entryPoints: [fileURLToPath(new URL("../src/runtime/preload.ts", import.meta.url))],
    bundle: true, platform: "browser", format: "cjs", external: ["electron"], write: false,
  }).outputFiles[0]!.text;
  const local = "file:///theme/logo.svg?v=42";
  for (const logo of [local, "https://example.invalid/x", "file://server/share/logo.svg", "file:////server/share/logo.svg", null]) {
    const images: string[] = [];
    const rail = logo ? { accent: "#123456", background: "#101110", logo } : undefined;
    const css = "html { --zc-rail-fill: 1; --zc-rail-logo: https://example.invalid/x; }";
    let ready: (() => void) | undefined;
    let finish: (() => void) | undefined;
    let update: (event: unknown, payload: unknown) => void;
    let plays = 0;
    const ipcRenderer = {
      sendSync: () => encodeState(css, rail),
      on(channel: string, fn: typeof update) { if (channel === CHANNEL_CSS) update = fn; },
      send() {}, invoke: async () => null,
    };
    const document = {
      readyState: "loading", addEventListener() {},
      documentElement: null as null | { append(): void },
      createElement: () => ({
        style: {}, append() {}, remove() {}, attachShadow: () => ({ append() {} }),
        set src(value: string) { images.push(value); },
      }),
    };
    const window = {};
    runInNewContext(script, {
      require: () => ({ ipcRenderer, webFrame: { insertCSS() {}, removeInsertedCSS() {} } }),
      window: Object.assign(window, { top: window }), location: { href: "file:///out/renderer/index.html" },
      document, URL, performance, innerWidth: 1000, matchMedia: () => ({ matches: false }),
      MutationObserver: class {
        constructor(cb: () => void) { ready = cb; }
        observe() {}
        disconnect() { ready = undefined; }
      },
      setTimeout(cb: () => void) { finish = cb; }, clearTimeout() {}, requestAnimationFrame() {}, cancelAnimationFrame() {},
    });
    assert.equal(plays, 0);
    document.documentElement = { append() { plays++; } };
    ready?.();
    assert.equal(ready, undefined);
    assert.equal(plays, rail ? 1 : 0);
    assert.deepEqual(images, logo === local ? [local] : []);
    finish?.();
    update!(null, encodeState(css + "html { --color-primary: red }", { accent: "red", background: "black", logo: local }));
    assert.equal(plays, rail ? 1 : 0, "a CSS broadcast cannot replay the rail");
  }
});

test("watchHome debounces edits into one reload and skips the runtime's own log", async () => {
  const home = mkdtempSync(join(tmpdir(), "zc-watch-"));
  const events: string[] = [];
  const changes = () => events.filter((e) => e === "change").length;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  /** Polls rather than sleeping a fixed time: macOS FSEvents delivers late and coalesces. */
  const until = async (done: () => boolean, ms = 5000) => {
    for (const end = Date.now() + ms; !done() && Date.now() < end;) await sleep(50);
  };
  const watcher = watchHome(home, () => events.push("change"), (message) => events.push(message));
  try {
    // A fresh watcher can miss the first writes (FSEvents starts up asynchronously): poke until it
    // reports, then let it go quiet before measuring.
    for (let i = 0; changes() === 0 && i < 25; i++) {
      writeFileSync(join(home, `warmup-${i}`), "x");
      await sleep(200);
    }
    assert.ok(changes() > 0, "the watcher reports changes at all");
    await sleep(800);
    events.length = 0;

    for (let i = 0; i < 3; i++) writeFileSync(join(home, "config.json"), `{"n":${i}}`);
    await until(() => changes() > 0);
    await sleep(800);
    assert.equal(changes(), 1, "a burst of edits reloads once");
    // The runtime's own log must not trigger a reload, nor the desktop pet saving where she was dropped.
    writeFileSync(join(home, "runtime.log"), "noise");
    writeFileSync(join(home, "pet-position.json.tmp-1"), "{}");
    writeFileSync(join(home, "pet-position.json"), "{}");
    await sleep(1500);
    assert.equal(changes(), 1);
  } finally {
    watcher.close();
  }
});

test("a watch error is logged and closes the watcher instead of crashing the process", async () => {
  const home = mkdtempSync(join(tmpdir(), "zc-watch-"));
  const logged: string[] = [];
  const watcher = watchHome(home, () => {}, (message) => logged.push(message));
  let closed = false;
  watcher.once("close", () => {
    closed = true;
  });
  // E.g. the home deleted by `restore --purge` while ZCode runs. close() settles asynchronously.
  watcher.emit("error", new Error("EPERM: watch"));
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(logged.length, 1);
  assert.match(logged[0]!, /watch failed/);
  assert.ok(closed, "the watcher closed itself after the error");
  watcher.close(); // closing twice must stay harmless
});
