import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Ajv2020 } from "ajv/dist/2020.js";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildCss, isSafeCssValue } from "../src/shared/css.ts";
import { decorIsEmpty, mergeDecor, resolveDecor, type DecorSpec } from "../src/shared/decor.ts";
import { LOOK_KEYS, listThemes, readConfig, resolveLook, writeConfigAtomic, type CanvasConfig } from "../src/shared/look.ts";
import { contrastRatio } from "../src/shared/palette.ts";
import { applyPanelInput, readPanelData } from "../src/runtime/panel.ts";
import { saveLookAsTheme } from "../src/shared/save-theme.ts";

/** Where ZCode puts each part a decoration attaches to, already escaped for a RegExp. */
const FRAME = "section\\[data-workspace-conversation-frame\\]";
// A descendant of the frame, as in ZCode 4.2.0 (it is wrapped in a div there).
const PANE = `${FRAME} main\\.relative`;
const SIDEBAR = "\\[data-workspace-sidebar-panel\\]";
/** The sheet on one line per rule: what to assert against without minding how it is wrapped. */
const flat = (css: string) => css.replace(/\s*\n\s*/g, " ");
const FILES = ["grid.svg", "wave.png", "wave-dark.png", "band.png", "wm.svg", "e.svg", "z.svg", "mark.svg", "b.svg", "bi.svg", "logo.svg"];

const DECOR: DecorSpec = {
  texture: { grid: "grid.svg", hatch: true, wave: { dark: "wave-dark.png", light: "wave.png" }, band: { light: "band.png" }, glow: "#fff500" },
  watermark: { enabled: false, wordmark: "wm.svg", emblems: { 英文: "e.svg", 中文: "z.svg" }, emblem: "英文" },
  mark: { image: "mark.svg", darkOpacity: 0.8 },
  buttons: { texture: { dark: "b.svg", light: "bi.svg" }, motion: true },
  selection: { background: { dark: "#6a6a6a", light: "#d9d9d9" }, foreground: { dark: "#ffffff", light: "#101110" } },
  caret: { dark: "#d9d9d9", light: "#666666" },
};

/** A canvas home with one theme that uses every decoration, and the files they name. */
function makeHome(): string {
  const home = mkdtempSync(join(tmpdir(), "zc-decor-"));
  const dir = join(home, "themes", "ef");
  mkdirSync(dir, { recursive: true });
  // Each file has its own content: a saved theme names its copies by content hash.
  for (const file of FILES) writeFileSync(join(dir, file), file.endsWith(".svg") ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><!-- ${file} --><path d="M0 0h2v2H0z"/></svg>` : file);
  writeFileSync(
    join(dir, "theme.json"),
    JSON.stringify({
      name: "EF",
      colors: { dark: { background: "#1c1c1b", foreground: "#d9d9d4", primary: "#fff500", "primary-foreground": "#101110" }, light: { background: "#e8e8e2", foreground: "#101110" } },
      darkTiers: { 舒适: {}, 微暖: { background: "#161615" } },
      startup: { logo: "logo.svg" },
      decor: { ...DECOR, cardLine: { colors: ["#ff00f0", "#fffa00", "#00ffa2"] }, corners: { control: 4, card: 8 } },
    }),
  );
  return home;
}

const themeOf = (home: string) => listThemes(home).find((entry) => entry.id === "ef")!;
const cssOf = (config: CanvasConfig, home: string) => buildCss(resolveLook(config, themeOf(home), home));

test("decor merges field by field; null removes, and a ref given per mode overrides only the modes it names", () => {
  const merged = mergeDecor(DECOR, { texture: { sidebar: true } })!;
  assert.deepEqual(merged.texture, { ...DECOR.texture, sidebar: true });
  assert.deepEqual(merged.watermark, DECOR.watermark, "an untouched section is carried as it was");
  assert.equal(mergeDecor(DECOR, { texture: null })!.texture, undefined, "null removes the theme's section");
  assert.equal(mergeDecor(DECOR, null), undefined, "null decor removes all of it");
  assert.equal(mergeDecor(undefined, undefined), undefined);
  // A string is both modes; a config that names one mode leaves the other on the theme's file.
  assert.deepEqual(mergeDecor({ texture: { wave: "a.png" } }, { texture: { wave: { dark: null } } })!.texture!.wave, { dark: null, light: "a.png" });
  assert.deepEqual(mergeDecor({ caret: "#111111" }, { caret: { dark: "#222222" } })!.caret, { dark: "#222222", light: "#111111" });
  assert.deepEqual(mergeDecor(DECOR, { watermark: { emblems: { 中文: "other.svg" } } })!.watermark!.emblems, { 英文: "e.svg", 中文: "other.svg" });
  assert.equal(mergeDecor(DECOR, { texture: { hatch: null } })!.texture!.hatch, undefined, "a null field goes back to the default");
  assert.deepEqual(mergeDecor(DECOR, { bogus: { level: "full" } } as unknown as DecorSpec), DECOR, "unknown sections are not merged");
  assert.equal(mergeDecor(DECOR, "nope" as never), DECOR, "a decor that is not an object is ignored");
});

test("a named emblem inherits the other mode unless that mode is explicitly removed", () => {
  const home = makeHome();
  const theme = themeOf(home);
  const dir = realpathSync.native(theme.dir);
  const emblem = (ref: { dark: string; light?: null }) =>
    resolveLook({ decor: { watermark: { emblems: { 英文: ref } } } }, theme, home).decor.watermark?.emblem;
  const dark = "themes/ef/z.svg";
  assert.deepEqual(emblem({ dark }), { dark: join(dir, "z.svg"), light: join(dir, "e.svg") });
  assert.deepEqual(emblem({ dark, light: null }), { dark: join(dir, "z.svg"), light: null });
});

test("decor files resolve against the theme folder, and what is unusable is dropped with a warning", () => {
  const home = makeHome();
  const dir = realpathSync.native(join(home, "themes", "ef"));
  const look = resolveLook({ theme: "ef" }, themeOf(home), home);
  assert.equal(look.decor.texture?.grid?.dark, join(dir, "grid.svg"));
  assert.equal(look.decor.texture?.wave?.dark, join(dir, "wave-dark.png"));
  assert.equal(look.decor.texture?.band?.dark, null, "a band the theme gives light mode only");
  assert.equal(look.decor.watermark?.emblem?.light, join(dir, "e.svg"));
  assert.equal(look.decor.watermark?.emblemName, "英文");
  assert.deepEqual(look.decor.warnings, []);

  const safe = (value: string) => isSafeCssValue(value, "color");
  const bad = resolveDecor(
    {
      texture: { level: "huge", grid: "grid.exe", glow: "red;}" },
      watermark: { emblems: { 英文: "e.svg" }, emblem: "火星人" },
      mark: { image: "mark.svg", darkOpacity: "many" },
      buttons: { motion: "yes" },
    } as unknown as DecorSpec,
    safe,
  );
  assert.equal(bad.texture?.level, "full");
  assert.equal(bad.texture?.grid, null);
  assert.equal(bad.texture?.glow, null);
  assert.equal(bad.watermark?.emblemName, "英文", "a name the theme does not offer falls back to the first");
  assert.equal(bad.mark?.darkOpacity, 1);
  assert.equal(bad.buttons?.motion, false);
  assert.deepEqual(bad.warnings, [
    "decor.texture.level: must be one of light, full",
    "decor.texture.grid.dark: not an image file, ignored",
    "decor.texture.grid.light: not an image file, ignored",
    "decor.texture.glow.dark: ignored unsafe value",
    "decor.texture.glow.light: ignored unsafe value",
    "decor.watermark.emblem: names no emblem of this theme, using \"英文\"",
    "decor.mark.darkOpacity: must be a number from 0 to 1",
    "decor.buttons.motion: must be true or false",
  ]);
  assert.equal(decorIsEmpty(bad), false, "the hatching alone is still a decoration");
  assert.equal(decorIsEmpty(resolveDecor(undefined, safe)), true);
  assert.equal(decorIsEmpty(resolveDecor(null, safe)), true);
  assert.equal(decorIsEmpty(resolveDecor({ watermark: { wordmark: "wm.svg", enabled: false } }, safe)), false,
    "a watermark shipped switched off still needs a control");
});

test("decor files must be local images inside the layer that names them, even through a junction", () => {
  const home = makeHome();
  const theme = themeOf(home);
  const outside = join(home, "themes", "ef-other");
  mkdirSync(outside);
  writeFileSync(join(outside, "private.svg"), "private");
  symlinkSync(outside, join(theme.dir, "linked"), "junction");
  mkdirSync(join(theme.dir, "folder.svg"));
  writeFileSync(join(theme.dir, "notes.txt"), "private");
  const validate = new Ajv2020().compile(JSON.parse(readFileSync(new URL("../schema/theme.schema.json", import.meta.url), "utf8")));
  const unsafe = ["../ef-other/private.svg", "sub/../../ef-other/private.svg", join(outside, "private.svg"), "/outside.svg",
    "C:/tmp/file.svg", "C:private.svg", "//server/share/private.svg", "..\\private.svg", "https://example.org/logo.svg", "notes.txt"];
  for (const file of [...unsafe, "linked/private.svg", "folder.svg", "missing.svg"]) {
    theme.manifest.decor = { texture: { grid: { dark: file, light: "grid.svg" } } };
    assert.equal(validate(theme.manifest), !unsafe.includes(file), file);
    const look = resolveLook({}, theme, home);
    assert.equal(look.decor.texture?.grid?.dark, null, file);
    assert.ok(look.decor.texture?.grid?.light?.endsWith("grid.svg"));
    const { css, warnings } = buildCss(look);
    assert.match(warnings.join("\n"), /decor\.texture\.grid\.dark/, file);
    assert.ok(!css.includes(Buffer.from("private").toString("base64")), file);
  }
  const own = resolveLook({ decor: { texture: { grid: "themes/ef-other/private.svg" } } }, theme, home);
  assert.equal(own.decor.texture?.grid?.dark, realpathSync.native(join(outside, "private.svg")), "a personal file belongs to Canvas home");
  assert.deepEqual(own.decor.warnings, []);
});

test("the default glow uses the built-in color while theme values still go through the color grammar", () => {
  const safe = (value: string) => isSafeCssValue(value, "color");
  for (const glow of [undefined, true]) {
    const decor = resolveDecor({ texture: { glow } }, safe);
    assert.deepEqual(decor.texture?.glow, { dark: "var(--color-brand)", light: "var(--color-brand)" });
    assert.deepEqual(decor.warnings, []);
  }
  const custom = resolveDecor({ texture: { glow: "var(--color-brand)" } }, safe);
  assert.equal(custom.texture?.glow, null);
  assert.match(custom.warnings.join("\n"), /texture\.glow\.dark: ignored unsafe value/);
});

test("saving checks even an unselected emblem and never copies an invalid reference", () => {
  const home = makeHome();
  const theme = themeOf(home);
  const file = join(theme.dir, "theme.json");
  writeFileSync(join(home, "private.svg"), "private");
  theme.manifest.decor = { watermark: { enabled: false, emblems: { normal: "e.svg", other: { light: "../../private.svg" } } } };
  writeFileSync(file, JSON.stringify(theme.manifest));
  const look = resolveLook({}, theme, home);
  assert.deepEqual(look.decor.watermark?.emblems, ["normal"]);
  assert.match(look.decor.warnings.join("\n"), /decor\.watermark\.emblems\.other\.light/);
  writeConfigAtomic(home, { theme: "ef" });
  const before = readConfig(home);
  assert.throws(() => saveLookAsTheme(home, "Broken"), /装饰图片/);
  assert.equal(existsSync(join(home, "themes", "broken")), false);
  assert.deepEqual(readConfig(home), before);
  writeConfigAtomic(home, { theme: "ef", decor: { watermark: null } });
  const saved = saveLookAsTheme(home, "Fixed");
  assert.ok(!listThemes(home).find((t) => t.id === saved.id)!.manifest.decor?.watermark);
});

test("the sheet paints each decoration on the part of ZCode it belongs to, and nowhere else", () => {
  const home = makeHome();
  const sheet = cssOf({ theme: "ef" }, home);
  assert.deepEqual(sheet.warnings, []);
  const css = flat(sheet.css);
  assert.match(css, new RegExp(`#root ${FRAME}::before \\{[^}]*mask-image: url\\("data:image/svg\\+xml;base64,`), "the grid is a mask over the frame's upper half");
  assert.match(css, new RegExp(`#root ${FRAME}::before \\{[^}]*linear-gradient\\(180deg, var\\(--zc-tex-grid\\) 0, var\\(--zc-tex-grid\\) 50%, transparent 100%\\)`));
  assert.match(css, new RegExp(`#root ${FRAME}::after \\{[^}]*repeating-linear-gradient\\(-45deg,`), "the hatching band");
  assert.match(css, new RegExp(`#root ${FRAME} \\{[^}]*isolation: isolate`), "so the layers stay above the frame's own background");
  const layers = [...css.matchAll(new RegExp(`(html:root(?:\\.dark|:not\\(\\.dark\\))) #root ${FRAME} \\{([^}]*)\\}`, "g"))];
  const darkLayers = layers.find(([selector]) => selector!.startsWith("html:root.dark"))![2]!;
  const lightLayers = layers.find(([selector]) => !selector!.startsWith("html:root.dark"))![2]!;
  assert.match(darkLayers, /wave-dark\.png/, "dark mode paints the dark twin of the waves");
  assert.doesNotMatch(darkLayers, /band\.png/, "but not the wave band");
  assert.match(lightLayers, /wave\.png\?v=/);
  assert.match(lightLayers, /band\.png\?v=/);
  assert.match(lightLayers, /radial-gradient\(120% 55% at 50% 0%, color-mix\(in srgb, #fff500 8%, transparent\)/);
  assert.match(darkLayers, /color-mix\(in srgb, #fff500 5%, transparent\)/, "the glow is quieter on a dark ground");
  assert.doesNotMatch(css, new RegExp(SIDEBAR), "the sidebar stays clean unless asked");
  assert.doesNotMatch(css, new RegExp(`${PANE}::(before|after)`), "the theme ships its watermark switched off");
  assert.match(css, new RegExp(`#root \\[data-testid="chat-empty"\\] \\[data-v4-draft-greeting\\]::before \\{[^}]*mark\\.svg`), "the brand mark sits above the greeting");
  assert.match(css, /html:root\.dark #root \[data-testid="chat-empty"\] \[data-v4-draft-greeting\]::before \{ opacity: 0\.8; \}/);
  assert.match(css, /html:root\.dark #root button\.bg-brand:not\(:disabled\) \{[^}]*b\.svg\?v=/);
  assert.match(css, /html:root:not\(\.dark\) #root button\.bg-brand:not\(:disabled\) \{[^}]*bi\.svg\?v=/, "light mode paints the inverted material");
  assert.doesNotMatch(css, /#root button\.bg-brand \{[^}]*background-image:/);
  assert.match(css, /#root \[data-elicitation-dialog-card\] button\.bg-brand:hover::after/);
  assert.match(css, /#root \[data-task-item-key\] \{ position: relative; \}/);
  assert.match(css, /#root \[data-task-item-key\]:hover::before, #root \[data-task-item-key\]:hover::after \{ animation: zc-clamp-in \.18s ease 1 both; \}/, "both corners exist at rest and only fade in");
  assert.match(css, /html:root\.dark ::selection \{ background: #6a6a6a; color: #ffffff; \}/);
  assert.match(css, /html:root\.dark #root input[^{]*\{ caret-color: #d9d9d9; \}/);
  assert.match(css, /html:root:not\(\.dark\) #root input, html:root:not\(\.dark\) #root textarea[^{]*\{ caret-color: #666666; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\), \(prefers-contrast: more\)/);

  const on = flat(cssOf({ theme: "ef", decor: { texture: { sidebar: true }, watermark: { enabled: true, style: "hatch" } } }, home).css);
  // ZCode 4.2.0 nests the view two levels down; as a child selector this matched nothing.
  assert.doesNotMatch(PANE, / > /, "the view is reached through the wrapper, not as the frame's child");
  assert.match(on, new RegExp(`#root ${PANE}::before \\{[^}]*mask-composite: intersect;`), "the wordmark: the tile, cut by the host's own fade");
  assert.match(on, /linear-gradient\(90deg, transparent 0, #000 14%, #000 90%, transparent 100%\), url\("data:image\/svg\+xml;base64,/);
  assert.match(on, /mask-position: 0 0, 62% center/, "the tile's gap lands where the emblem sits");
  assert.match(on, new RegExp(`#root ${PANE}::after \\{[^}]*left: 62%`), "the emblem in the gap");
  assert.match(on, /linear-gradient\(-45deg, transparent 0 5%, var\(--zc-wm-hatch\) 0 35%/, "hatched letters");
  assert.match(on, new RegExp(`#root ${PANE}:has\\(\\[data-testid="chat-empty"\\]\\)::before, #root ${PANE}:has\\(\\[data-testid="chat-empty"\\]\\)::after \\{ content: none !important; \\}`), "never on the new-task page");
  assert.match(on, new RegExp(`#root ${SIDEBAR}::before \\{[^}]*zc-tex-grid`));
  assert.match(on, new RegExp(`#root ${SIDEBAR}::after \\{[^}]*linear-gradient\\(180deg, transparent 0, #000 30%, #000 70%, transparent 100%\\)`), "the sidebar's band fades at both ends");
  assert.match(on, /--zc-wm-wordmark: color-mix\(in srgb, var\(--color-foreground\) 16%, transparent\)/);

  const lightLevel = flat(cssOf({ theme: "ef", decor: { texture: { level: "light" }, buttons: { motion: false } } }, home).css);
  assert.doesNotMatch(lightLevel, /\.png/, "the light level is grid and hatching only");
  assert.doesNotMatch(lightLevel, /radial-gradient/);
  assert.doesNotMatch(lightLevel, /data-task-item-key/);
  assert.doesNotMatch(lightLevel, /brightness\(\.85\)/);

  const none = flat(cssOf({ theme: "ef", decor: null }, home).css);
  assert.doesNotMatch(none, /zc-tex|zc-wm|bg-brand|data-task-item-key|::selection|data-v4-draft-greeting/);
  assert.doesNotMatch(none, new RegExp(`${FRAME} \\{`), "not even the isolation rule");
});

test("a mask is inlined as a data URL, and one that cannot be read falls back to its file", () => {
  const home = makeHome();
  const look = resolveLook({ theme: "ef", decor: { texture: { sidebar: true }, watermark: { enabled: true } } }, themeOf(home), home);
  // Disappear after resolution but before CSS generation.
  rmSync(join(home, "themes", "ef", "grid.svg"));
  const { css } = buildCss(look);
  assert.match(css, new RegExp(`#root ${FRAME}::before \\{[^}]*mask-image: url\\("file://[^"]*grid\\.svg"\\)`), "a missing mask keeps its URL, without a cache-busting stamp");
  assert.match(css, /url\("data:image\/svg\+xml;base64,[A-Za-z0-9+/]+"\)/, "the emblem, still readable, is inlined");
});

test("dark tiers refine theme colors but never override a personal palette, accent or explicit token", () => {
  const home = makeHome();
  const theme = themeOf(home);
  theme.manifest.darkTiers = { warm: { "--color-background": "#123456", primary: "#654321", card: "#ffffff" } };
  theme.manifest.darkTier = "warm";
  const personal = resolveLook({ accent: "#112233", colors: { dark: { background: "#abcdef" } } }, theme, home);
  assert.equal(personal.colors.dark.background, "#abcdef");
  assert.equal(personal.colors.dark["--color-background"], undefined);
  assert.equal(personal.colors.dark.primary, undefined);
  assert.equal(personal.colors.dark.card, "#ffffff");
  assert.match(buildCss(personal).css, /html:root\.dark \{[^}]*--color-primary: #112233/);
  const palette = { seed: "#112233" };
  const generated = resolveLook({ palette }, null, home).colors.dark;
  const recolored = resolveLook({ palette }, theme, home).colors.dark;
  assert.equal(recolored.background, generated.background);
  assert.equal(recolored["--color-background"], undefined);
  assert.equal(recolored.primary, generated.primary);
  const mixed = resolveLook({ colors: { dark: { primary: "#fedcba", "--color-primary": "red;}" } } }, theme, home);
  assert.equal(mixed.colors.dark.primary, "#fedcba");
  assert.match(buildCss(mixed).warnings.join("\n"), /--color-primary/);
  assert.equal(resolveLook({ accent: "red;}" }, theme, home).colors.dark.primary, "#654321");
  const invalidOwn = resolveLook({ accent: "#ffee00", colors: { dark: { primary: "red;}" } } }, theme, home);
  assert.match(buildCss(invalidOwn).css, /html:root\.dark \{[^}]*--color-primary: #ffee00/);
});

test("dark tiers repaint the dark tokens they name, and only those", () => {
  const home = makeHome();
  const theme = themeOf(home);
  assert.equal(resolveLook({ theme: "ef" }, theme, home).colors.dark.background, "#1c1c1b");
  const warm = resolveLook({ theme: "ef", darkTier: "微暖" }, theme, home);
  assert.equal(warm.colors.dark.background, "#161615");
  assert.equal(warm.colors.dark.foreground, "#d9d9d4", "a token the tier does not name stays");
  assert.deepEqual(warm.darkTiers, ["舒适", "微暖"]);
  assert.equal(warm.darkTier, "微暖");
  assert.equal(resolveLook({ theme: "ef", darkTier: "火星" }, theme, home).colors.dark.background, "#1c1c1b", "a tier nobody offers is the theme's own");
  assert.equal(resolveLook({ theme: "ef", darkTier: "火星" }, theme, home).darkTier, null);
  assert.equal(resolveLook({}, { ...theme, manifest: { ...theme.manifest, darkTier: "微暖" } }, home).colors.dark.background, "#161615", "the theme may choose one itself");
  assert.equal(resolveLook({ darkTier: null }, { ...theme, manifest: { ...theme.manifest, darkTier: "微暖" } }, home).colors.dark.background, "#1c1c1b", "and the user may go back to none");
  assert.equal(resolveLook({ theme: "ef", darkTier: "微暖" }, theme, home).colors.light.background, "#e8e8e2", "light mode is not touched");
});

test("button textures alone yield to reduced transparency and increased contrast", () => {
  const home = makeHome();
  const theme = themeOf(home);
  theme.manifest.decor = { buttons: { texture: "b.svg" } };
  const css = flat(buildCss(resolveLook({}, theme, home)).css);
  assert.match(css, /@media \(not \(prefers-reduced-transparency: reduce\)\) and \(not \(prefers-contrast: more\)\) \{ #root button\.bg-brand:not\(:disabled\) \{[^}]*b\.svg/);
  assert.equal(css.match(/b\.svg/g)?.length, 1);
});

test("the rail reaches the preload separately from CSS, keeping the theme's logo", () => {
  const home = makeHome();
  const rail = resolveLook({ theme: "ef", startup: { animation: "rail" } }, themeOf(home), home);
  assert.equal(rail.startup.logo, join(home, "themes", "ef", "logo.svg"), "setting the animation alone used to wipe the logo");
  const { css, rail: appearance } = buildCss(rail);
  assert.equal(appearance?.accent, "#fff500");
  assert.equal(appearance?.background, "#101110");
  assert.match(appearance!.logo!, /^file:\/\/\/[^"]*logo\.svg\?v=\d+$/);
  assert.doesNotMatch(css, /--zc-rail/);
  assert.match(css, /#loading \.startup-logo-shell \{[^}]*animation-name: zc-startup-none/, "ZCode's own screen does not hold the page for an animation that never comes");
  assert.equal(buildCss(resolveLook({ theme: "ef" }, themeOf(home), home)).rail, undefined);
});

test("rejected colors stay rejected and theme variables cannot enable a rail or supply its logo", () => {
  const vars = { "--zc-rail-fill": "1", "--zc-rail-logo": "https://example.invalid/mark.png" };
  assert.equal(buildCss(resolveLook({ vars }, null, "/home")).rail, undefined);
  const unsafe = "red; } body { display: none";
  const config: CanvasConfig = {
    vars, colors: { dark: { primary: unsafe } },
    accent: { dark: unsafe, light: "#abcdef" }, startup: { animation: "rail", background: unsafe },
  };
  const { css, warnings, rail } = buildCss(resolveLook(config, null, "/home"));
  assert.equal(css.includes(unsafe), false);
  assert.deepEqual(warnings, [
    "ignored unsafe value for colors.dark.primary",
    "ignored unsafe value for accent.dark",
    "ignored unsafe value for startup.background",
  ]);
  assert.deepEqual(rail, { accent: "#abcdef", background: "#101110", logo: null });
  const badAlias = { "--color-primary": "url(bad)" };
  assert.equal(buildCss(resolveLook({ ...config, colors: { dark: badAlias }, accent: unsafe }, null, "/home")).rail?.accent, "#fff500");
});

test("saving a theme carries the decor and its files, and bakes the dark tier in use into the colors", () => {
  const home = makeHome();
  const config: CanvasConfig = { theme: "ef", darkTier: "微暖", decor: { texture: { sidebar: true }, watermark: { enabled: true, emblem: "中文" } } };
  writeConfigAtomic(home, config);
  // What is on screen before and after saving: file URLs point at copies, so they are compared by content.
  const normalize = (css: string) => css.replace(/url\("(file:[^"?]+)(\?v=\d+)?"\)/g, (_, url: string) => `url(${createHash("sha256").update(readFileSync(fileURLToPath(url))).digest("hex").slice(0, 12)})`);
  const before = normalize(buildCss(resolveLook(config, themeOf(home), home)).css);
  const saved = saveLookAsTheme(home, "Saved");
  const entry = listThemes(home).find((candidate) => candidate.id === saved.id)!;
  const after = normalize(buildCss(resolveLook({ theme: saved.id }, entry, home)).css);
  assert.equal(after, before);
  const manifest = entry.manifest;
  assert.equal(manifest.decor?.texture?.sidebar, true);
  assert.equal(manifest.decor?.watermark?.enabled, true);
  assert.equal(manifest.decor?.watermark?.emblem, "中文");
  assert.equal(manifest.darkTier, undefined, "the tier in use is now just the theme's dark colors");
  assert.deepEqual(manifest.darkTiers, { 舒适: {}, 微暖: { background: "#161615" } });
  assert.ok(JSON.stringify(manifest.colors?.dark).includes("#161615"));
  const files = readdirSync(entry.dir);
  const count = (prefix: string) => files.filter((file) => file.startsWith(`${prefix}-`)).length;
  // A mode's file is copied once, whatever the two modes called it.
  assert.deepEqual(Object.fromEntries(["texture-grid", "texture-wave", "texture-band", "watermark-wordmark", "emblem", "mark-image", "buttons-texture", "logo"].map((prefix) => [prefix, count(prefix)])), {
    "texture-grid": 1,
    "texture-wave": 2,
    "texture-band": 1,
    "watermark-wordmark": 1,
    emblem: 2,
    "mark-image": 1,
    "buttons-texture": 2,
    logo: 1,
  });
  assert.deepEqual(files.filter((file) => !file.includes("-")), ["theme.json"], "the images, and theme.json");
  assert.ok(!LOOK_KEYS.some((key) => key in readConfig(home)), "the config no longer overrides anything");
});

test("the panel's decor controls write only what differs from the theme, and refuse what the theme does not have", () => {
  const home = makeHome();
  const base: CanvasConfig = { theme: "ef" };
  const apply = (input: Parameters<typeof applyPanelInput>[1], config: CanvasConfig = base) => applyPanelInput(config, input, home);

  assert.deepEqual(apply({ watermark: true }).decor, { watermark: { enabled: true } }, "the theme ships it off, so on is an override");
  assert.equal(apply({ watermark: false }).decor, undefined, "…and off, its default, is no override at all");
  assert.deepEqual(apply({ watermark: false }, apply({ watermark: true })).decor, undefined, "turning it back off drops the override");
  assert.deepEqual(apply({ texture: "light" }).decor, { texture: { level: "light" } });
  assert.equal(apply({ texture: "full" }).decor, undefined, "full is the theme's level");
  assert.deepEqual(apply({ texture: "light" }, apply({ texture: null })).decor, { texture: { level: "light" } }, "a theme's texture that was switched off comes back at any level");
  assert.equal(apply({ texture: "full" }, apply({ texture: null })).decor, undefined);
  assert.deepEqual(apply({ textureSidebar: true }).decor, { texture: { sidebar: true } });
  assert.equal(apply({ textureSidebar: false }).decor, undefined);
  assert.deepEqual(apply({ watermarkStyle: "hatch" }).decor, { watermark: { style: "hatch" } });
  assert.equal(apply({ watermarkStyle: "solid" }).decor, undefined, "solid is the theme's style");
  assert.deepEqual(apply({ watermarkEmblem: "中文" }).decor, { watermark: { emblem: "中文" } });
  assert.equal(apply({ watermarkEmblem: "英文" }).decor, undefined, "英文 is the theme's emblem");
  assert.deepEqual(apply({ buttonTexture: false }).decor, { buttons: { texture: null } });
  assert.equal(apply({ buttonTexture: true }).decor, undefined);
  assert.deepEqual(apply({ buttonMotion: false }).decor, { buttons: { motion: false } });
  assert.deepEqual(apply({ mark: false }).decor, { mark: null });
  assert.deepEqual(apply({ cardLine: false }).decor, { cardLine: null });
  assert.equal(apply({ cardLine: true }).decor, undefined, "the theme ships the line, so on is no override");
  assert.deepEqual(apply({ cardLine: true }, apply({ cardLine: false })).decor, undefined);
  assert.deepEqual(apply({ corners: false }).decor, { corners: null });
  assert.equal(apply({ corners: true }).decor, undefined);
  assert.deepEqual(apply({ textureSidebar: true }, apply({ corners: false })).decor, { corners: null, texture: { sidebar: true } });
  assert.deepEqual(apply({ textureSidebar: false }, apply({ textureSidebar: true }, apply({ corners: false }))).decor, { corners: null });
  assert.equal(apply({ mark: true }).decor, undefined);
  assert.deepEqual(apply({ darkTier: "微暖" }).darkTier, "微暖");
  assert.equal("darkTier" in apply({ darkTier: null }, apply({ darkTier: "微暖" })), false);
  assert.deepEqual(apply({ startupAnimation: "rail" }).startup, { animation: "rail" });
  assert.equal("startup" in apply({ startupAnimation: null }, apply({ startupAnimation: "rail" })), false);
  // Several controls add up in one decor, and the last one removed takes the decor with it.
  const both = apply({ textureSidebar: true }, apply({ watermark: true }));
  assert.deepEqual(both.decor, { texture: { sidebar: true }, watermark: { enabled: true } });
  const one = apply({ textureSidebar: false }, both);
  assert.deepEqual(one.decor, { watermark: { enabled: true } });
  assert.equal("decor" in apply({ watermark: false }, one), false);
  assert.throws(() => apply({ corners: false }, { theme: "bare" }), /invalid corners request/);
  assert.deepEqual(apply({ mark: true }, { ...base, decor: { mark: null, buttons: { motion: false } } }).decor, { buttons: { motion: false } }, "the theme's mark again leaves the other overrides");
  // The theme's defaults decide, not what the config happened to hold.
  assert.deepEqual(apply({ texture: "full" }, { ...base, decor: { texture: { level: "light", sidebar: true } } }).decor?.texture, { sidebar: true }, "the theme's level again leaves the other texture overrides");
  assert.deepEqual(apply({ texture: "light" }, { ...base, decor: { texture: { level: "light", sidebar: true } } }).decor, { texture: { level: "light", sidebar: true } }, "setting what is already there changes nothing");

  assert.equal(apply({ reset: "theme" }, { ...base, decor: { mark: null }, darkTier: "微暖", accent: "#123456" }).decor, undefined, "恢复主题默认 drops the decor overrides too");
  assert.equal(apply({ reset: "theme" }, { ...base, decor: { mark: null }, darkTier: "微暖" }).darkTier, undefined);
  assert.equal(apply({ discard: true }, { ...base, decor: { mark: null }, darkTier: "微暖" }).darkTier, undefined);

  for (const [input, message] of [
    [{ texture: "huge" }, /invalid texture request/],
    [{ textureSidebar: "yes" }, /invalid textureSidebar request/],
    [{ watermark: "on" }, /invalid watermark request/],
    [{ watermarkStyle: "dots" }, /invalid watermarkStyle request/],
    [{ watermarkEmblem: "火星人" }, /invalid watermarkEmblem request/],
    [{ buttonTexture: 1 }, /invalid buttonTexture request/],
    [{ mark: "no" }, /invalid mark request/],
    [{ darkTier: "火星" }, /invalid darkTier request/],
    [{ startupAnimation: "spin" }, /invalid startupAnimation request/],
  ] as const) {
    const config = apply({ watermark: true });
    assert.throws(() => apply(input, config), message);
    assert.deepEqual(config.decor, { watermark: { enabled: true } }, "a rejected request leaves the config alone");
  }
  // On a theme without decor there is nothing to switch, and the request says so.
  mkdirSync(join(home, "themes", "bare"), { recursive: true });
  writeFileSync(join(home, "themes", "bare", "theme.json"), JSON.stringify({ name: "Bare" }));
  assert.throws(() => apply({ watermark: true }, { theme: "bare" }), /invalid watermark request/);
  assert.throws(() => apply({ texture: "light" }, { theme: "bare" }), /invalid texture request/);
  assert.throws(() => apply({ buttonMotion: true }, { theme: "bare" }), /invalid buttonMotion request/);
  assert.deepEqual(apply({ startupAnimation: "none" }, { theme: "bare" }).startup, { animation: "none" }, "the startup screen is every theme's to change");

  writeConfigAtomic(home, { theme: "ef", decor: { mark: null } });
  const data = readPanelData(home);
  assert.equal(data.overrides.theme, true, "a decor override counts as a customized theme");
  assert.equal(data.unsaved, true);
  assert.equal(data.effective.decor.mark, null);
  assert.ok(data.defaults.decor.mark, "and the panel still knows what the theme ships");
  assert.equal(data.defaults.decor.watermark?.enabled, false);
});

test("the CLI sets the decor controls and the dark tier, and rejects the values the panel rejects", () => {
  const home = makeHome();
  const cli = fileURLToPath(new URL("../src/cli/index.ts", import.meta.url));
  const run = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", cli, ...args], { env: { ...process.env, ZCODE_CANVAS_HOME: home }, encoding: "utf8" });
  const config = () => readConfig(home) as { decor?: Record<string, unknown>; darkTier?: string };
  const steps: [string[], unknown][] = [
    [["set", "darkTier", "微暖"], { darkTier: "微暖" }],
    [["set", "decor.texture", "light"], { texture: { level: "light" } }],
    [["set", "decor.texture.sidebar", "true"], { texture: { level: "light", sidebar: true } }],
    [["set", "decor.texture", "off"], { texture: null }],
    [["set", "decor.watermark", "on"], { texture: null, watermark: { enabled: true } }],
    [["set", "decor.watermark.emblem", "中文"], { texture: null, watermark: { enabled: true, emblem: "中文" } }],
    [["set", "decor.watermark.style", "hatch"], { texture: null, watermark: { enabled: true, emblem: "中文", style: "hatch" } }],
    [["set", "decor.buttons.motion", "false"], { texture: null, watermark: { enabled: true, emblem: "中文", style: "hatch" }, buttons: { motion: false } }],
    [["set", "decor.mark", "off"], { texture: null, watermark: { enabled: true, emblem: "中文", style: "hatch" }, buttons: { motion: false }, mark: null }],
    [["set", "decor.mark", "on"], { texture: null, watermark: { enabled: true, emblem: "中文", style: "hatch" }, buttons: { motion: false } }],
    [["unset", "decor.watermark.emblem"], { texture: null, watermark: { enabled: true, style: "hatch" }, buttons: { motion: false } }],
    [["unset", "decor.watermark"], { texture: null, buttons: { motion: false } }],
    [["unset", "decor.buttons.motion"], { texture: null }],
    [["set", "decor.cardLine", "off"], { texture: null, cardLine: null }],
    [["set", "decor.corners", "off"], { texture: null, cardLine: null, corners: null }],
    [["set", "decor.cardLine", "on"], { texture: null, corners: null }],
    [["unset", "decor"], undefined],
    [["unset", "darkTier"], undefined],
  ];
  let decor: unknown = undefined;
  for (const [args, expected] of steps) {
    const result = run(...args);
    assert.equal(result.status, 0, `\`zcode-canvas ${args.join(" ")}\`: ${result.stderr}`);
    if (args[1] !== "darkTier") decor = expected;
    assert.deepEqual(config().decor, decor);
    assert.equal(config().darkTier, args[1] === "darkTier" ? (args[0] === "unset" ? undefined : "微暖") : config().darkTier);
  }
  assert.equal(config().darkTier, undefined);
  for (const args of [["set", "decor.texture", "huge"], ["set", "decor.watermark", "yes"], ["set", "decor.mark", "true"], ["set", "decor.buttons.motion", "on"], ["set", "decor.buttons", "off"], ["set", "decor.texture.level", "full"], ["set", "decor.corners", "true"], ["set", "decor.cardLine", "yes"], ["set", "darkTier", ""]]) {
    const result = run(...args);
    assert.equal(result.status, 1, `\`zcode-canvas ${args.join(" ")}\` is refused`);
    assert.equal("decor" in config(), false, "a refused value leaves the config alone");
  }
});

test("the card line, the micro-round corners and the hidden ZCode logo, each on its own element", () => {
  const home = makeHome();
  const cssOfDecor = (layer: CanvasConfig) => flat(cssOf({ theme: "ef", ...layer }, home).css);
  const CARD = "#root \\.rounded-xl\\.border\\.border-border\\.bg-card\\.shadow-none:has\\(> div > button\\[aria-label\\]\\)";
  const line = cssOfDecor({ decor: { cardLine: { colors: ["#ff00f0", "#fffa00", "#00ffa2"], widths: [1, 1, 4] } } });
  assert.match(line, new RegExp(`${CARD} \\{ position: relative; \\}`));
  assert.match(line, new RegExp(`${CARD}::after \\{[^}]*height: 2px;[^}]*background-image: linear-gradient\\(90deg, #ff00f0 0 16\\.6667%, #fffa00 0 33\\.3333%, #00ffa2 0\\); \\}`), "the first two bands are one part each and the last fills the remaining four");
  assert.match(cssOfDecor({ decor: { cardLine: { colors: ["#ff00f0", "#fffa00", "#00ffa2"] } } }), /#ff00f0 0 33\.3333%, #fffa00 0 66\.6667%, #00ffa2 0\)/, "without widths the bands are equal");
  const wrong = resolveLook({ theme: "ef", decor: { cardLine: { colors: ["#ff00f0", "#fffa00"], widths: [1] } } }, themeOf(home), home).decor;
  assert.match(wrong.warnings.join("\n"), /decor\.cardLine\.widths: must be 2 positive numbers, one per color/);
  assert.match(wrong.cardLine!.gradient, /#ff00f0 0 50%, #fffa00 0\)/);
  assert.equal(resolveLook({ theme: "ef", decor: { cardLine: { colors: ["#ff00f0", "#ff00f0;{}"] } } }, themeOf(home), home).decor.cardLine, null, "a color that fails the grammar leaves too few bands");
  assert.doesNotMatch(cssOfDecor({ decor: { cardLine: null } }), /linear-gradient\(90deg, #ff00f0/);

  const corners = cssOfDecor({ decor: { corners: { control: 4, card: 8 } } });
  // Every selector carries `#root` itself. `#root a, b` raises only `a`, and ZCode's own
  // 24px rule on the bubble then won: the user's messages stayed round while the composer did not.
  assert.match(corners, /(?:^| )#root \.highspeed-share-dialog__card, #root \.highspeed-sidebar-share-card \{ border-radius: 8px; \}/);
  assert.match(corners, /#root \[data-composer-layout\], #root \[data-v4-user-input-bubble\], #root \.highspeed-composer-surface \{ corner-shape: round !important; border-radius: 4px !important; \}/, "ZCode's own squircle gives way, whatever restates it");
  assert.doesNotMatch(corners, /border-top-right-radius/, "the bubble's corners are all the same");
  // A radius set back to null is ZCode's own again; the other one stays.
  assert.doesNotMatch(cssOfDecor({ decor: { corners: { card: null } } }), /share-dialog/);
  assert.doesNotMatch(cssOfDecor({ decor: { corners: { control: null } } }), /data-composer-layout/);
  assert.deepEqual(resolveLook({ theme: "ef", decor: { corners: { card: null } } }, themeOf(home), home).decor.corners, { control: "4px", card: null });
  // A radius that is not a number of px is dropped, as the schema would refuse the theme outright.
  const badCorners = { corners: { control: 30, card: "8px" } } as unknown as DecorSpec;
  assert.equal(resolveLook({ theme: "ef", decor: badCorners }, themeOf(home), home).decor.corners, null);
  assert.deepEqual(resolveLook({ theme: "ef", decor: badCorners }, themeOf(home), home).decor.warnings, ["decor.corners.control: must be a number of px from 0 to 24", "decor.corners.card: must be a number of px from 0 to 24"]);

  // The brand mark replaces ZCode's logo on the new-task page; with no mark, the logo stays.
  assert.match(flat(cssOf({ theme: "ef" }, home).css), /#root \[data-testid="chat-empty"\] \[aria-hidden="true"\]:has\(> svg, > \[data-v4-draft-logo\]\) \{ display: none !important; \}/);
  assert.doesNotMatch(flat(cssOf({ theme: "ef", decor: { mark: null } }, home).css), /data-v4-draft-logo/);
  const darkOnly = cssOfDecor({ decor: { mark: { image: { light: null } } } });
  const hide = darkOnly.split("}").filter((rule) => rule.includes("data-v4-draft-logo"));
  assert.equal(hide.length, 1);
  assert.match(hide[0]!, /^\s*html:root\.dark #root /);
});

test("the theme schema knows the card line and the corners, and refuses what the runtime drops", () => {
  const schema = JSON.parse(readFileSync(fileURLToPath(new URL("../schema/theme.schema.json", import.meta.url)), "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const theme = JSON.parse(readFileSync(fileURLToPath(new URL("../themes/endfield/theme.json", import.meta.url)), "utf8"));
  assert.ok(validate(theme), JSON.stringify(validate.errors));
  const base = { format: 1, name: "T" };
  for (const decor of [
    { cardLine: { widths: [1] } },
    { cardLine: { colors: ["#fff"] } },
    { cardLine: { colors: ["#fff", "#000"], widths: [0] } },
    { cardLine: { widths: [1] } },
    { cardLine: { colors: ["#fff", "#000;{}"] } },
    { cardLine: { widths: [1] } },
    { corners: { control: 30 } },
    { corners: { card: "8px" } },
    { corners: { menu: 4 } },
  ]) assert.equal(validate({ ...base, decor }), false, JSON.stringify(decor));
  assert.ok(validate({ ...base, decor: { cardLine: { colors: ["#fff", "#000"], widths: [2, 1] }, corners: { control: 0, card: 8 } } }));
  assert.ok(validate({ ...base, decor: { cardLine: { colors: ["#fff", "#000"], widths: [1, 4] } } }));
});

test("the built-in endfield theme ships the industries set, readable in every dark tier", () => {
  const home = mkdtempSync(join(tmpdir(), "zc-endfield-"));
  const entry = listThemes(home, [fileURLToPath(new URL("../themes", import.meta.url))]).find((candidate) => candidate.id === "endfield")!;
  const look = resolveLook({ theme: "endfield" }, entry, home);
  assert.deepEqual(look.decor.warnings, []);
  assert.equal(look.decor.texture?.level, "full");
  assert.ok(look.decor.texture?.grid?.dark?.endsWith("texture-grid.svg"));
  assert.equal(look.decor.texture?.sidebar, false, "the sidebar is clean by default, as the theme's owner asked");
  assert.equal(look.decor.watermark?.enabled, true);
  assert.equal(look.decor.watermark?.style, "hatch", "the big letters are drawn in fine hatching");
  assert.deepEqual(look.decor.watermark?.emblems, ["英文", "中文"]);
  assert.equal(look.decor.buttons?.motion, true);
  assert.ok(existsSync(look.decor.mark?.image.dark ?? ""));
  assert.deepEqual(look.darkTiers, ["舒适", "微暖工业灰", "官网中性"]);
  assert.equal(look.darkTier, "舒适");
  assert.equal(look.wallpaper.dark, null, "textured paper, not a landscape");
  for (const tier of [null, ...look.darkTiers]) {
    const colors = resolveLook({ theme: "endfield", darkTier: tier }, entry, home).colors;
    assert.ok(contrastRatio(colors.dark.foreground!, colors.dark.background!) >= 12, `${tier}: body text`);
    assert.ok(contrastRatio(colors.dark["foreground-subtle"]!, colors.dark.card!) >= 4.5, `${tier}: secondary text`);
    assert.ok(contrastRatio(colors.dark["primary-foreground"]!, colors.dark.primary!) >= 4.5, `${tier}: text on the primary buttons`);
    assert.ok(contrastRatio(colors.dark["foreground-subtlest"]!, colors.dark.background!) >= 3, `${tier}: the faintest text`);
  }
  assert.ok(contrastRatio(look.colors.light.foreground!, look.colors.light.background!) >= 12);
  assert.ok(contrastRatio(look.colors.light["primary-foreground"]!, look.colors.light.primary!) >= 4.5);
  // The light mode paints its buttons with the inverted material: dark ink would vanish on them.
  assert.notEqual(look.decor.buttons?.texture?.dark, look.decor.buttons?.texture?.light);
});
