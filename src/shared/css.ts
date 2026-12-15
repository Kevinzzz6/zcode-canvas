import { readFileSync, statSync } from "node:fs";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";
import { BLUR_REGIONS, BLURRED_SURFACES, regionAlphas, type GlassRegion } from "./glass.ts";
import type { Mode, ResolvedLook, ResolvedWallpaper } from "./look.ts";
import { linearLuminance, oklabToLinear, toLinear } from "./palette.ts";
import type { PerMode, ResolvedDecor } from "./decor.ts";
import type { RailAppearance } from "./protocol.ts";

// The contract with ZCode, taken from its source (packages/ui/src/styles.css,
// packages/ui/src/DesktopWindowFrame.tsx, packages/desktop/src/renderer/index.html):
//  - design tokens are `--color-*` custom properties on <html>, switched by `.dark`,
//    `.theme-zai-dark` and `.theme-zai-light`;
//  - `[data-desktop-window-frame]` (inside #root) is the outermost painted surface, backed by
//    `--color-background-win-alt` on Windows; the main pane is `bg-background`;
//  - the startup screen is `#loading > .startup-logo-shell > svg.startup-logo`, `#root` fades in
//    once `body.zcode-startup-ready` is set. ZCode sets it when React has rendered and the logo
//    shell's animationend has come, which it only listens for once its bundle runs, with a 1s
//    fallback; under reduced motion it shows the shell still and waits for React alone.
// Popovers, menus and dialogs portal to <body>, outside #root, so they keep opaque colors. The one
// exception is the coding-plan purchase webview (`section[data-testid="coding-plan-upgrade-surface"]`,
// settings/CodingPlanEmbeddedWebviewDialog.tsx): a full-screen overlay rendered inline inside #root,
// so the glass sheet restores its opaque colors explicitly (see UPGRADE_SURFACE below).
// Since 3.15 (read from the build, not the source baseline), plugin pages open in the side pane are
// the other thing painted outside #root: their <webview> is moved into a layer appended to <body>.
// Opening settings does not unmount the workspace, it covers it and sets it to opacity 0, which does
// not reach that layer; the glass sheet hides it too (see PLUGIN_PAGE_LAYER below).
// Selectors carry an id so they outrank ZCode's own rules regardless of sheet order.

/** The surface tokens made translucent, by the region that paints them (see shared/glass.ts).
 *  input-focused is what the prompt composer switches to while it has focus. */
const SURFACES: ReadonlyArray<readonly [token: string, region: GlassRegion]> = [
  ["background-win-alt", "frame"],
  ["background-alt", "frame"],
  ["sidebar", "frame"],
  ["background", "main"],
  ["panel", "main"],
  ["header", "main"],
  ["tab", "main"],
  ["tab-active", "main"],
  ["terminal-bg", "main"],
  ["card", "card"],
  ["secondary", "card"],
  ["input", "input"],
  ["input-focused", "input"],
];

/** Color token names: "sidebar" or "--color-sidebar". Mirrors colorTokens in theme.schema.json. */
export const COLOR_TOKEN = /^(--color-)?[a-z0-9][a-z0-9-]*$/;

/** The coding-plan purchase page: the only full-screen surface ZCode overlays from inside #root
 *  instead of portaling to <body>. Left alone it would inherit the glass tokens and show the
 *  conversation through the purchase page (and put a backdrop-filter under its <webview>), so the
 *  sheet keeps it opaque and unblurred like every portaled dialog. */
export const UPGRADE_SURFACE = 'section[data-testid="coding-plan-upgrade-surface"]';

/** The workspace while the settings page covers it: ZCode keeps it mounted underneath at opacity 0. */
export const COVERED_WORKSPACE = '[data-root-workspace-surface="inert"]';

/** The layer on <body> holding the <webview> of each plugin page open in the side pane, lined up over
 *  the pane from outside #root. An opaque settings page covered it; a translucent one shows it through,
 *  so while settings is open the sheet hides it the way ZCode hides the workspace. */
export const PLUGIN_PAGE_LAYER = "[data-sandbox-page-parking]";

/** The grammar of a value, by where it is used. "image" adds gradients to "color", "vars" is the
 *  escape hatch and may also quote font stacks and reference other properties. */
export type CssValueKind = "color" | "image" | "position" | "vars";

const MATH_FUNCTIONS = ["calc", "min", "max", "clamp"];
const COLOR_FUNCTIONS = ["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "color-mix", "light-dark"];
const GRADIENT_FUNCTIONS = [
  "linear-gradient",
  "radial-gradient",
  "conic-gradient",
  "repeating-linear-gradient",
  "repeating-radial-gradient",
  "repeating-conic-gradient",
];

/** Functions a value may call, by kind. Nothing that can load a resource (url, image, image-set,
 *  …) is on any list; the only url()s in the sheet are the local files cssUrl() builds below. */
const VALUE_FUNCTIONS: Record<CssValueKind, ReadonlySet<string>> = {
  color: new Set([...MATH_FUNCTIONS, ...COLOR_FUNCTIONS]),
  image: new Set([...MATH_FUNCTIONS, ...COLOR_FUNCTIONS, ...GRADIENT_FUNCTIONS]),
  position: new Set(MATH_FUNCTIONS),
  vars: new Set([...MATH_FUNCTIONS, ...COLOR_FUNCTIONS, ...GRADIENT_FUNCTIONS, "var"]),
};

/**
 * Theme and config values end up verbatim inside declarations of the generated sheet, so each field
 * accepts a grammar instead of being screened against a blacklist: no character that could escape a
 * declaration, encode a CSS escape or start an at-rule, quotes only where vars need them, and every
 * function call must be on the field's list. schema/theme.schema.json mirrors these rules; the test
 * suite asserts the two agree.
 */
export function isSafeCssValue(value: string, kind: CssValueKind): boolean {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f;{}<>@`\\]/.test(value)) return false;
  if (kind !== "vars" && /["']/.test(value)) return false;
  const functions = VALUE_FUNCTIONS[kind];
  for (const call of value.matchAll(/([A-Za-z][\w-]*)?\(/g)) {
    if (!call[1] || !functions.has(call[1])) return false;
  }
  return true;
}

export function tokenProperty(key: string): string {
  return key.startsWith("--") ? key : `--color-${key}`;
}

function fileUrl(file: string): string {
  let url = pathToFileURL(file).href;
  try {
    // Cache-bust so replacing the file on disk shows up on hot reload.
    url += `?v=${Math.round(statSync(file).mtimeMs)}`;
  } catch {
    // Missing file: keep the URL; the renderer just shows no image.
  }
  return url;
}

function cssUrl(file: string): string {
  return `url("${fileUrl(file).replace(/"/g, "%22")}")`;
}

const MIME: Record<string, string> = {
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif",
};

/** Largest mask inlined; anything bigger is referenced by file instead. */
const INLINE_LIMIT = 1024 * 1024;

/**
 * A mask image as a data URL. Chromium does not paint a mask-image it has to fetch over file://,
 * while the same file as a background-image is fine, so the small vectors a theme uses for shapes
 * travel inside the sheet. A file that cannot be read or is too large falls back to its URL.
 */
function cssMaskUrl(file: string): string {
  const mime = MIME[extname(file).toLowerCase()];
  if (mime) {
    try {
      if (statSync(file).size <= INLINE_LIMIT) return `url("data:${mime};base64,${readFileSync(file).toString("base64")}")`;
    } catch {
      // Missing or unreadable: keep the URL; the layer simply paints nothing.
    }
  }
  return cssUrl(file);
}

/** Percent, rounded to one decimal as the sheet writes it. */
const percent = (alpha: number) => Math.round(alpha * 1000) / 10;

/** Arguments of a CSS color function: "rgb(1 2 3 / 0.5)" and "rgb(1,2,3,0.5)" both → 4 parts. */
function callArgs(color: string, fn: string): string[] | null {
  const match = color.match(new RegExp(`^${fn}\\(([^)]*)\\)$`, "i"));
  if (!match) return null;
  // The slash form puts the alpha after "/", the comma form keeps it as a 4th argument; callers
  // read the first three parts either way.
  return match[1]!.split("/")[0]!.trim().split(/[\s,]+/).filter(Boolean);
}

const numberOrPercent = (part: string, percentScale: number): number | null => {
  const match = part.match(/^([+-]?\d*\.?\d+)(%)?$/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? (match[2] ? value * percentScale : value) : null;
};

/** Hue in turns; accepts bare numbers, deg, grad, rad and turn. */
function hueInTurns(part: string): number | null {
  const match = part.match(/^([+-]?\d*\.?\d+)(deg|grad|rad|turn)?$/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  switch (match[2]?.toLowerCase()) {
    case "grad":
      return value / 400;
    case "rad":
      return value / (2 * Math.PI);
    case "turn":
      return value;
    default:
      return value / 360;
  }
}

/** Lightness argument of oklch()/oklab(): 0..1 as a number, 0..100 as a percentage. */
function okLightness(part: string): number | null {
  return numberOrPercent(part, 0.01);
}

/** The color as linear sRGB channels (0..1), or null for syntaxes this cannot resolve. */
function accentLinear(color: string): [number, number, number] | null {
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const hex = color.match(/^#([0-9a-f]+)$/i);
  if (hex) {
    const digits = hex[1]!;
    const pairs =
      digits.length === 3 || digits.length === 4
        ? [...digits.slice(0, 3)].map((c) => c + c)
        : digits.length === 6 || digits.length === 8
          ? [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6)]
          : null;
    if (!pairs) return null;
    return pairs.map((p) => toLinear(parseInt(p, 16) / 255)) as [number, number, number];
  }
  const rgbArgs = callArgs(color, "rgba?");
  if (rgbArgs && rgbArgs.length >= 3) {
    // rgb() channels are 0..255 as numbers or 0..100 as percentages.
    const channel = (part: string): number | null => {
      const match = part.match(/^([+-]?\d*\.?\d+)(%)?$/);
      if (!match || !Number.isFinite(Number(match[1]))) return null;
      return match[2] ? Number(match[1]) / 100 : Number(match[1]) / 255;
    };
    const channels = rgbArgs.slice(0, 3).map(channel);
    if (channels.every((c): c is number => c != null))
      return channels.map((c) => toLinear(clamp01(c))) as [number, number, number];
  }
  const hslArgs = callArgs(color, "hsla?");
  if (hslArgs && hslArgs.length >= 3) {
    const hue = hueInTurns(hslArgs[0]!);
    const saturation = numberOrPercent(hslArgs[1]!, 0.01);
    const lightness = numberOrPercent(hslArgs[2]!, 0.01);
    if (hue == null || saturation == null || lightness == null) return null;
    const h = hue * 360;
    const channel = (n: number) => {
      const k = (((h / 30 + n) % 12) + 12) % 12;
      return clamp01(lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    };
    // CSS Color 4 evaluates the channel function at n = 0 (red), 8 (green), 4 (blue).
    return [0, 8, 4].map((n) => toLinear(channel(n))) as [number, number, number];
  }
  // Clamped like a browser clamps out-of-gamut colors.
  const oklab = (lightness: number, a: number, b: number) => oklabToLinear(lightness, a, b).map(clamp01) as [number, number, number];
  const oklabArgs = callArgs(color, "oklab");
  if (oklabArgs && oklabArgs.length >= 3) {
    const lightness = okLightness(oklabArgs[0]!);
    const a = numberOrPercent(oklabArgs[1]!, 0.004);
    const b = numberOrPercent(oklabArgs[2]!, 0.004);
    if (lightness == null || a == null || b == null) return null;
    return oklab(lightness, a, b);
  }
  const oklchArgs = callArgs(color, "oklch");
  if (oklchArgs && oklchArgs.length >= 3) {
    const lightness = okLightness(oklchArgs[0]!);
    // Chroma in % is relative to the reference range 0..0.4.
    const chroma = numberOrPercent(oklchArgs[1]!, 0.004);
    const hue = hueInTurns(oklchArgs[2]!);
    if (lightness == null || chroma == null || hue == null) return null;
    const angle = hue * 2 * Math.PI;
    return oklab(lightness, chroma * Math.cos(angle), chroma * Math.sin(angle));
  }
  return null;
}

/**
 * Best-effort readable foreground for an accent: black or white, whichever WCAG contrast is higher
 * (the crossover is L = √0.0525 − 0.05 ≈ 0.179). hex, rgb(), hsl(), oklch() and oklab() resolve;
 * syntaxes that cannot be computed statically (lab(), color-mix(), light-dark(), …) fall back to
 * white, which suits the saturated mid/dark accents such values usually describe.
 */
export function contrastForeground(color: string): string {
  const linear = accentLinear(color.trim());
  if (!linear) return "#ffffff";
  return linearLuminance(linear) > Math.sqrt(0.0525) - 0.05 ? "#000000" : "#ffffff";
}

const MODE_SELECTOR: Record<Mode, string> = {
  dark: "html:root.dark",
  light: "html:root:not(.dark)",
};

/** Tailwind v4's default radius scale in rem; ZCode's `rounded-*` utilities read these variables. */
const RADII: ReadonlyArray<readonly [name: string, rem: number]> = [
  ["xs", 0.125],
  ["sm", 0.25],
  ["md", 0.375],
  ["lg", 0.5],
  ["xl", 0.75],
  ["2xl", 1],
  ["3xl", 1.5],
  ["4xl", 2],
];

export const ACCENT_TOKENS = ["primary", "brand", "ring", "primary-foreground"] as const;

function block(selector: string, declarations: string[]): string {
  return declarations.length ? `${selector} {\n  ${declarations.join(";\n  ")};\n}` : "";
}

/** A rule that moves things, kept out of the way when the system asks for reduced motion. */
function unlessReducedMotion(rule: string): string {
  return rule ? `@media (prefers-reduced-motion: no-preference) {\n${rule.replace(/^/gm, "  ")}\n}` : "";
}

export interface CssResult {
  css: string;
  warnings: string[];
  rail?: RailAppearance;
}

/** Wallpaper layers under `root` (`html` for both modes, or one mode's selector); `mode` null = both. */
function wallpaperRules(
  wallpaper: ResolvedWallpaper,
  root: string,
  mode: Mode | null,
  safe: (label: string, value: string, kind: CssValueKind) => boolean,
): string[] {
  const label = mode ? `wallpaper.${mode}` : "wallpaper";
  if (!safe(`${label}.position`, wallpaper.position, "position")) return [];
  const rules: string[] = [];
  const url = cssUrl(wallpaper.image);
  const size = { cover: "cover", contain: "contain", fill: "100% 100%", tile: "auto", center: "auto" }[wallpaper.fit];
  const repeat = wallpaper.fit === "tile" ? "repeat" : "no-repeat";
  const bleed = wallpaper.blur ? `${-wallpaper.blur * 2}px` : "0";
  const n = (value: number) => Math.round(value * 1000) / 1000;
  // Zoom is a transform anchored at the focal position, so the subject stays put while scaling —
  // and it composes with every fit, including tile. Filters ride along on the same layer.
  const filters = [
    wallpaper.blur ? `blur(${wallpaper.blur}px)` : "",
    wallpaper.saturate !== 1 ? `saturate(${n(wallpaper.saturate)})` : "",
    wallpaper.brightness !== 1 ? `brightness(${n(wallpaper.brightness)})` : "",
    wallpaper.contrast !== 1 ? `contrast(${n(wallpaper.contrast)})` : "",
    wallpaper.grayscale > 0 ? `grayscale(${n(wallpaper.grayscale)})` : "",
  ].filter(Boolean);
  const layer = ["content: \"\"", "position: fixed", "z-index: -1", "pointer-events: none"];
  rules.push(
    block(`${root} body::before`, [
      ...layer,
      `inset: ${bleed}`,
      `background: ${url} ${wallpaper.position} / ${size} ${repeat}`,
      ...(wallpaper.scale !== 1 ? [`transform: scale(${n(wallpaper.scale)})`, `transform-origin: ${wallpaper.position}`] : []),
      ...(filters.length ? [`filter: ${filters.join(" ")}`] : []),
    ]),
  );
  if (wallpaper.fit === "contain" || wallpaper.fit === "center") {
    // Letterbox bars are filled with a blurred, zoomed copy of the same image.
    rules.push(block(`${root}::before`, [...layer, "inset: -60px", `background: ${url} center / cover no-repeat`, "filter: blur(40px)"]));
  }
  if (wallpaper.dim > 0) {
    const pct = Math.round(wallpaper.dim * 1000) / 10;
    const overlay = wallpaper.overlay && safe(`${label}.overlay`, wallpaper.overlay, "color") ? wallpaper.overlay : null;
    rules.push(block(`${root} body::after`, [...layer, "inset: 0", "transition: opacity 0.3s ease"]));
    // ZCode sets its theme classes only after the first paint, so the mode is unknown on the
    // startup screen; the overlay stays hidden until the UI fades in.
    rules.push(block("body:not(.zcode-startup-ready)::after", ["opacity: 0"]));
    for (const m of mode ? [mode] : (["dark", "light"] as const)) {
      const color = overlay ?? (m === "dark" ? "#000000" : "#ffffff");
      rules.push(block(`${MODE_SELECTOR[m]} body::after`, [`background: color-mix(in srgb, ${color} ${pct}%, transparent)`]));
    }
  }
  return rules;
}

// ---- decor ---------------------------------------------------------------------------------------
// Where ZCode puts the parts a theme's decor attaches to, read from its 4.2.0 build (docs/design.md
// section 3): the conversation frame (position: relative, paints bg-background) and the main element
// inside it; the sidebar panel; the greeting of the new-task page; the question / approval card;
// the conversation rows of the sidebar; the solid primary buttons, all of class bg-brand.
const FRAME = 'section[data-workspace-conversation-frame]';
// The conversation view. It is a grandchild of the frame (ZCode 4.2.0 wraps it in a `div.min-h-0.flex-1`), so
// this is a descendant selector: as a child selector it matched nothing, and the watermark never showed.
const PANE = `${FRAME} main.relative`;
const SIDEBAR = "[data-workspace-sidebar-panel]";
const GREETING = '[data-testid="chat-empty"] [data-v4-draft-greeting]';
const ASK_CARD = "[data-elicitation-dialog-card]";
const ROW = "[data-task-item-key]";
const PRIMARY = "button.bg-brand";
/** The changed-files card of a turn: a bordered card whose first child is its expand button's row. */
const FILES_CARD = ".rounded-xl.border.border-border.bg-card.shadow-none:has(> div > button[aria-label])";
/** ZCode's own logo behind the greeting of the new-task page, which a theme's brand mark replaces. */
const ZCODE_LOGO = '[data-testid="chat-empty"] [aria-hidden="true"]:has(> svg, > [data-v4-draft-logo])';
/** What ZCode rounds without going through the radius variables: the composer, the user's bubbles, the share cards. */
// One selector each, all put under `#root` by `inRoot`: `#root a, b` would raise only `a`.
const ROUND_CONTROL = ["[data-composer-layout]", "[data-v4-user-input-bubble]", ".highspeed-composer-surface"];
const ROUND_CARD = [".highspeed-share-dialog__card", ".highspeed-sidebar-share-card"];
const HATCH =
  "repeating-linear-gradient(-45deg, transparent 0 13.9512529279%, var(--zc-tex-hatch) 13.9512529279% 36.0487470721%, transparent 36.0487470721% 50%, transparent 50% 63.9512529279%, var(--zc-tex-hatch) 63.9512529279% 86.0487470721%, transparent 86.0487470721%)";
const OVERLAY_BASE = ["content: \" \"", "position: absolute", "z-index: -1", "pointer-events: none"];
const mask = (value: string) => [`-webkit-mask-image: ${value}`, `mask-image: ${value}`];

const paints = (ref: PerMode<string | null> | null | undefined) => !!ref && (ref.dark !== null || ref.light !== null);
/** Each selector with `#root` in front, so each keeps the weight that out ranks ZCode's own rules. */
const inRoot = (selectors: readonly string[]) => selectors.map((selector) => `#root ${selector}`).join(", ");

/** A rule for a layer whose file differs by mode: one rule when both modes share it, else one per mode. */
function perMode(
  ref: PerMode<string | null> | null | undefined,
  selector: string,
  declarations: (file: string) => string[],
): string {
  if (!ref) return "";
  const one = (mode: Mode) => (ref[mode] === null ? "" : block(`${MODE_SELECTOR[mode]} ${selector}`, declarations(ref[mode]!)));
  if (ref.dark === ref.light) return ref.dark === null ? "" : block(selector, declarations(ref.dark));
  return `${one("dark")}\n\n${one("light")}`.trim();
}

function textureRules(decor: ResolvedDecor): string[] {
  const { texture } = decor;
  if (!texture) return [];
  const { grid, hatch, wave, band, glow } = texture;
  const rules: string[] = [];
  const hosts: string[] = [FRAME];
  if (texture.sidebar) hosts.push(SIDEBAR);
  for (const host of hosts) {
    if (paints(grid)) {
      rules.push(perMode(grid, `#root ${host}::before`, (file) => [
        ...OVERLAY_BASE, "inset: 0",
        `background-image: linear-gradient(180deg, var(--zc-tex-grid) 0, var(--zc-tex-grid) 50%, transparent 100%)`,
        ...mask(cssMaskUrl(file)),
        "-webkit-mask-size: 12.8125rem 12.8125rem", "mask-size: 12.8125rem 12.8125rem",
        "-webkit-mask-repeat: repeat", "mask-repeat: repeat",
      ]));
    }
    if (hatch) {
      // The sidebar's band fades out at both ends so it meets the main pane's row for row.
      const fade = host === SIDEBAR ? "linear-gradient(180deg, transparent 0, #000 30%, #000 70%, transparent 100%)" : "linear-gradient(0deg, #000 0, #000 50%, transparent 100%)";
      rules.push(block(`#root ${host}::after`, [
        ...OVERLAY_BASE, "left: 0", "right: 0", "bottom: 0", "height: min(32.8125rem, 45%)",
        `background-image: ${HATCH}`, "background-size: .75rem .75rem", ...mask(fade),
      ]));
    }
    // A z-index: -1 pseudo-element must stay above its host's own background, not behind it.
    if (paints(grid) || hatch) rules.push(block(`#root ${host}`, ["isolation: isolate"]));
  }
  if (paints(grid) || hatch) {
    // Ink at the measured strengths: 5% / 5% on paper, a little more on a dark ground.
    for (const [mode, alphas] of [["dark", [7, 6]], ["light", [5, 5]]] as const) {
      rules.push(block(MODE_SELECTOR[mode], [
        "--zc-tex-grid: color-mix(in srgb, var(--color-foreground) " + alphas[0] + "%, transparent)",
        "--zc-tex-hatch: color-mix(in srgb, var(--color-foreground) " + alphas[1] + "%, transparent)",
      ]));
    }
  }
  if (texture.level === "full") {
    // Background layers of the frame itself, so they sit under everything it holds. The band gets a
    // cover the height of its hard top edge: on a pane as narrow as this one that edge would read
    // as a line across the whole pane.
    const layers = (mode: "dark" | "light") => {
      const image: string[] = [], size: string[] = [], position: string[] = [];
      if (wave?.[mode]) { image.push(cssUrl(wave[mode]!)); size.push("39.1875rem 26.3125rem"); position.push("100% 0"); }
      if (band?.[mode]) {
        // Two covers the size of the band hide its hard top and left edges: the wave is drawn well
        // below the image's top, and in a pane as wide as ZCode's the left edge is not cropped away.
        const paper = "var(--zc-src-background, var(--color-background))";
        image.push(`linear-gradient(90deg, ${paper} 0, transparent 11rem)`, `linear-gradient(180deg, ${paper} 0, ${paper} 3.5rem, transparent 11.5rem)`, cssUrl(band[mode]!));
        size.push("59.125rem 13.5rem", "59.125rem 13.5rem", "59.125rem 13.5rem"); position.push("30% 62%", "30% 62%", "30% 62%");
      }
      if (glow?.[mode]) {
        image.push(`radial-gradient(120% 55% at 50% 0%, color-mix(in srgb, ${glow[mode]!} ${mode === "dark" ? 5 : 8}%, transparent), transparent 70%)`);
        size.push("100% 100%"); position.push("50% 0");
      }
      return image.length ? block(`${MODE_SELECTOR[mode]} #root ${FRAME}`, [
        `background-image: ${image.join(", ")}`, `background-size: ${size.join(", ")}`,
        `background-position: ${position.join(", ")}`, `background-repeat: ${image.map(() => "no-repeat").join(", ")}`,
      ]) : "";
    };
    rules.push(layers("dark"), layers("light"));
  }
  return rules;
}


function watermarkRules(decor: ResolvedDecor): string[] {
  const { watermark } = decor;
  if (!watermark) return [];
  const { wordmark, emblem } = watermark;
  if (!watermark.enabled || (!paints(wordmark) && !paints(emblem))) return [];
  const rules: string[] = [];
  const base = [...OVERLAY_BASE, "top: 50%"];
  // The band is about a third of the window high; the emblem is 1.25 bands wide and sits in the gap
  // the tile leaves at 62%.
  rules.push(block(`#root ${PANE}`, ["--zc-wm-band: clamp(190px, 21vw, 340px)", "isolation: isolate"]));
  if (paints(wordmark)) {
    rules.push(perMode(wordmark, `#root ${PANE}::before`, (file) => [
      ...base, "left: 0", "right: 0", "height: var(--zc-wm-band)", "transform: translateY(-50%)",
      ...(watermark.style === "hatch"
        ? [
            "background-image: linear-gradient(-45deg, transparent 0 5%, var(--zc-wm-hatch) 0 35%, transparent 0 55%, var(--zc-wm-hatch) 0 85%, transparent 0)",
            "background-size: calc(var(--zc-wm-band) / 87) calc(var(--zc-wm-band) / 87)", "background-repeat: repeat",
          ]
        : ["background-color: var(--zc-wm-wordmark)"]),
      // Two masks: the tile, and the host's own fade toward its edges.
      ...mask(`linear-gradient(90deg, transparent 0, #000 14%, #000 90%, transparent 100%), ${cssMaskUrl(file)}`),
      "-webkit-mask-size: 100% 100%, auto 100%", "mask-size: 100% 100%, auto 100%",
      "-webkit-mask-repeat: no-repeat, repeat-x", "mask-repeat: no-repeat, repeat-x",
      "-webkit-mask-position: 0 0, 62% center", "mask-position: 0 0, 62% center",
      "-webkit-mask-composite: source-in", "mask-composite: intersect",
    ]));
  }
  if (paints(emblem)) {
    rules.push(perMode(emblem, `#root ${PANE}::after`, (file) => [
      ...OVERLAY_BASE, "left: 62%", "top: 50%", "width: calc(var(--zc-wm-band) * 1.25)", "aspect-ratio: 1 / 1",
      "transform: translate(-50%, -50%)", "background-color: var(--zc-wm-emblem)",
      ...mask(cssMaskUrl(file)), "-webkit-mask-size: contain", "mask-size: contain",
      "-webkit-mask-repeat: no-repeat", "mask-repeat: no-repeat", "-webkit-mask-position: center", "mask-position: center",
    ]));
  }
  // Never on the new-task page: the greeting has a mark of its own there.
  rules.push(block(`#root ${PANE}:has([data-testid="chat-empty"])::before, #root ${PANE}:has([data-testid="chat-empty"])::after`, ["content: none !important"]));
  for (const [mode, alphas] of [["dark", [13, 13, 14]], ["light", [16, 13, 16]]] as const) {
    const ink = (alpha: number) => `color-mix(in srgb, var(--color-foreground) ${alpha}%, transparent)`;
    rules.push(block(MODE_SELECTOR[mode], [`--zc-wm-wordmark: ${ink(alphas[0])}`, `--zc-wm-emblem: ${ink(alphas[1])}`, `--zc-wm-hatch: ${ink(alphas[2])}`]));
  }
  return rules;
}

function decorRules(decor: ResolvedDecor): string[] {
  const rules: string[] = [...textureRules(decor), ...watermarkRules(decor)];
  const decorated: string[] = [];
  if (decor.texture?.sidebar && (paints(decor.texture.grid) || decor.texture.hatch)) decorated.push(SIDEBAR);
  if (rules.length) decorated.push(FRAME);
  if (decor.watermark?.enabled && (paints(decor.watermark.wordmark) || paints(decor.watermark.emblem))) decorated.push(PANE);
  // Decoration yields to accessibility settings.
  if (decorated.length) {
    const pseudo = decorated.map((host) => `#root ${host}::before, #root ${host}::after`).join(", ");
    rules.push(
      `@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {\n${block(pseudo, ["content: none !important"])}\n${block(`#root ${FRAME}`, ["background-image: none !important"])}\n}`,
    );
  }
  if (decor.mark) {
    rules.push(perMode(decor.mark.image, `#root ${GREETING}::before`, (file) => [
      "content: \" \"", "display: block", "position: relative", "width: min(60%, 440px)", "aspect-ratio: 1024 / 458",
      "margin: 0 auto 2px", "pointer-events: none", "user-select: none", `background: ${cssUrl(file)} center / contain no-repeat`,
    ]));
    // Leave the original logo alone in any mode without a replacement.
    rules.push(perMode(decor.mark.image, `#root ${ZCODE_LOGO}`, () => ["display: none !important"]));
    if (decor.mark.image.dark && decor.mark.darkOpacity < 1) {
      rules.push(block(`html:root.dark #root ${GREETING}::before`, [`opacity: ${decor.mark.darkOpacity}`]));
      rules.push(`@media (prefers-contrast: more) {\n${block(`#root ${GREETING}::before`, ["opacity: 1 !important"])}\n}`);
    }
  }
  if (decor.buttons?.texture && paints(decor.buttons.texture)) {
    const texture = perMode(decor.buttons.texture, `#root ${PRIMARY}:not(:disabled)`, (file) => [
      "background-repeat: no-repeat", "background-position: right -1px center", "background-origin: border-box",
      "background-size: auto calc(100% + 2px)", `background-image: ${cssUrl(file)}`,
    ]);
    rules.push(`@media (not (prefers-reduced-transparency: reduce)) and (not (prefers-contrast: more)) {\n${texture}\n}`);
  }
  if (decor.buttons?.motion) {
    rules.push(
      block(`#root button:active:not(:disabled)`, ["filter: brightness(.85)"]),
      block(`#root ${ASK_CARD} ${PRIMARY}`, ["position: relative"]),
      block(`#root ${ASK_CARD} ${PRIMARY}::after`, [
        "content: \" \"", "position: absolute", "left: 6px", "top: 50%", "width: 10px", "height: 55%",
        "background-color: currentColor", "clip-path: polygon(0 15%, 100% 50%, 0 85%)", "opacity: 0",
        "transform: translateY(-50%) translateX(-12px) scale(.4)", "transition: opacity .2s ease, transform .2s cubic-bezier(.16, 1, .3, 1)",
        "pointer-events: none",
      ]),
      block(`#root ${ASK_CARD} ${PRIMARY}:hover::after`, ["opacity: 1", "transform: translateY(-50%) translateX(0) scale(1)"]),
      block(`#root ${ROW}`, ["position: relative"]),
      // Both corners exist at rest; hovering only fades them in, so a hover never creates geometry.
      block(`#root ${ROW}::before, #root ${ROW}::after`, [
        "content: \" \"", "position: absolute", "width: 12px", "height: 12px", "pointer-events: none", "z-index: 2",
        "background-image: linear-gradient(var(--color-brand), var(--color-brand)), linear-gradient(var(--color-brand), var(--color-brand))",
        "background-size: 12px 2px, 2px 12px", "background-repeat: no-repeat", "opacity: 0",
      ]),
      block(`#root ${ROW}::before`, ["left: 1px", "top: 1px", "background-position: left top, left top"]),
      block(`#root ${ROW}::after`, ["right: 1px", "bottom: 1px", "background-position: right bottom, right bottom"]),
      "@keyframes zc-clamp-in { from { opacity: 0 } to { opacity: 1 } }",
      block(`#root ${ROW}:hover::before, #root ${ROW}:hover::after`, ["animation: zc-clamp-in .18s ease 1 both"]),
      `@media (prefers-reduced-motion: reduce) {\n${block(`#root ${ASK_CARD} ${PRIMARY}::after, #root ${ROW}::before, #root ${ROW}::after`, ["content: none !important"])}\n}`,
    );
  }
  if (decor.cardLine) {
    rules.push(
      block(`#root ${FILES_CARD}`, ["position: relative"]),
      // The card clips its overflow, so the line is cut into its corners.
      block(`#root ${FILES_CARD}::after`, ["content: \"\"", "position: absolute", "inset: auto 0 0 0", "height: 2px", "pointer-events: none", `background-image: ${decor.cardLine.gradient}`]),
    );
  }
  if (decor.corners) {
    if (decor.corners.control) {
      // !important: ZCode rounds these with utilities of its own and a corner-shape rule, and the
      // composer's is restated on focus.
      rules.push(block(inRoot(ROUND_CONTROL), ["corner-shape: round !important", `border-radius: ${decor.corners.control} !important`]));
    }
    if (decor.corners.card) rules.push(block(inRoot(ROUND_CARD), [`border-radius: ${decor.corners.card}`]));
  }
  const { selection, caret } = decor;
  for (const mode of ["dark", "light"] as const) {
    if (selection?.background[mode] || selection?.foreground[mode]) {
      rules.push(block(`${MODE_SELECTOR[mode]} ::selection`, [
        ...(selection.background[mode] ? [`background: ${selection.background[mode]}`] : []),
        ...(selection.foreground[mode] ? [`color: ${selection.foreground[mode]}`] : []),
      ]));
    }
    if (caret?.[mode]) rules.push(block(`${MODE_SELECTOR[mode]} #root input, ${MODE_SELECTOR[mode]} #root textarea, ${MODE_SELECTOR[mode]} #root [contenteditable]:not([contenteditable="false"])`, [`caret-color: ${caret[mode]}`]));
  }
  return rules.filter(Boolean);
}

export function buildCss(look: ResolvedLook): CssResult {
  const warnings = [...look.colorWarnings];
  const rules: string[] = [];
  const safe = (label: string, value: string, kind: CssValueKind): boolean => {
    if (isSafeCssValue(value, kind)) return true;
    warnings.push(`ignored unsafe value for ${label}`);
    return false;
  };

  for (const mode of ["dark", "light"] as const) {
    const declarations: string[] = [];
    const colors = look.colors[mode];
    for (const [key, value] of Object.entries(colors)) {
      // Keys reach the sheet too, so they are as much a security boundary as values; JSON.stringify
      // keeps a hostile key from smuggling control characters into the warning.
      if (!COLOR_TOKEN.test(key)) {
        warnings.push(`ignored colors.${mode}.${JSON.stringify(key)}: not a color token, move it to vars`);
        continue;
      }
      if (safe(`colors.${mode}.${key}`, value, "color")) declarations.push(`${tokenProperty(key)}: ${value}`);
    }
    const accent = look.accent[mode];
    if (accent && safe(`accent.${mode}`, accent, "color")) {
      // Tokens the theme sets explicitly in `colors` win over the ones derived from the accent.
      const derived: Record<(typeof ACCENT_TOKENS)[number], string> = {
        primary: accent,
        brand: accent,
        ring: accent,
        "primary-foreground": contrastForeground(accent),
      };
      for (const token of ACCENT_TOKENS) {
        if (!(token in colors) && !(`--color-${token}` in colors)) declarations.push(`--color-${token}: ${derived[token]}`);
      }
    }
    for (const [key, value] of Object.entries(look.vars[mode])) {
      if (!/^--[\w-]+$/.test(key)) warnings.push(`ignored vars.${mode}.${JSON.stringify(key)}: custom property names start with --`);
      else if (safe(`vars.${mode}.${key}`, value, "vars")) declarations.push(`${key}: ${value}`);
    }
    rules.push(block(MODE_SELECTOR[mode], declarations));
  }

  if (look.radius !== null && look.radius !== 1) {
    const scale = look.radius;
    rules.push(block("html:root", RADII.map(([name, rem]) => `--radius-${name}: ${scale === 0 ? "0" : `${Math.round(rem * scale * 1000) / 1000}rem`}`)));
  }

  const { regions } = look.glass;
  const alphas = regionAlphas(regions);
  const translucent = SURFACES.filter(([, region]) => percent(alphas[region]) < 100);
  if (translucent.length) {
    // A custom property cannot reference itself, so the original value is captured one level up
    // (body inherits it from <html>) and re-declared translucent on #root.
    rules.push(block("body", translucent.map(([token]) => `--zc-src-${token}: var(--color-${token})`)));
    rules.push(
      block(
        "#root",
        translucent.map(
          ([token, region]) => `--color-${token}: color-mix(in srgb, var(--zc-src-${token}) ${percent(alphas[region])}%, transparent)`,
        ),
      ),
    );
    // The captured values return on the purchase page's subtree, which inherits them instead of
    // #root's translucent ones.
    rules.push(
      block(UPGRADE_SURFACE, translucent.map(([token]) => `--color-${token}: var(--zc-src-${token})`)),
    );
    rules.push(block(`body:has(> #root ${COVERED_WORKSPACE}) > ${PLUGIN_PAGE_LAYER}`, ["opacity: 0"]));
    // Regions sharing a radius share one rule, so the untuned case stays a single declaration.
    const byBlur = new Map<number, string[]>();
    for (const region of BLUR_REGIONS) {
      const { opacity, blur } = regions[region];
      if (opacity >= 1 || blur <= 0) continue;
      byBlur.set(blur, [...(byBlur.get(blur) ?? []), ...BLURRED_SURFACES[region]]);
    }
    for (const [blur, selectors] of byBlur) {
      // The upgrade overlay and everything in it (its <webview> paints with .bg-background too)
      // stay off the backdrop-filter, which an opaque surface would only hide.
      const blurred = selectors.map((s) => `#root ${s}:not(${UPGRADE_SURFACE}, ${UPGRADE_SURFACE} *)`);
      rules.push(block(blurred.join(",\n"), [`backdrop-filter: blur(${blur}px)`]));
    }
  }

  const { dark, light } = look.wallpaper;
  if (dark || light) {
    const shared = JSON.stringify(dark) === JSON.stringify(light);
    if (shared) rules.push(...wallpaperRules(dark!, "html", null, safe));
    else {
      for (const mode of ["dark", "light"] as const) {
        const wallpaper = look.wallpaper[mode];
        if (wallpaper) rules.push(...wallpaperRules(wallpaper, MODE_SELECTOR[mode], mode, safe));
      }
      // The mode is unknown until ZCode sets its theme classes after the first paint, so neither
      // wallpaper is shown behind the startup screen rather than risk flashing the wrong one.
      rules.push(
        block("body::before, html::before", ["transition: opacity 0.3s ease"]),
        block("body:not(.zcode-startup-ready)::before, html:has(> body:not(.zcode-startup-ready))::before", ["opacity: 0"]),
      );
    }
  }

  rules.push(...decorRules(look.decor));

  const startup = look.startup;
  const background = startup.background && safe("startup.background", startup.background, "image") ? startup.background : null;
  if (background) rules.push(block("body #loading", [`background: ${background}`]));
  // Reject network paths before statSync, including UNC paths on Windows.
  let logo: string | null = null;
  if (startup.logo) {
    if (typeof startup.logo === "string" && !/^[\\/]{2}/.test(startup.logo)) {
      logo = fileUrl(startup.logo);
    } else warnings.push("ignored unsafe value for startup.logo");
  }
  if (logo) {
    rules.push(
      block("#loading .startup-logo-shell", [
        `width: ${startup.logoSize}px`,
        `height: ${startup.logoSize}px`,
        `background: url("${logo}") center / contain no-repeat`,
        "box-shadow: none",
        "border-radius: 0",
      ]),
      block("#loading .startup-logo-shell::before, #loading .startup-logo", ["display: none"]),
    );
  } else if (startup.logoSize !== 96) {
    rules.push(block("#loading .startup-logo-shell", [`width: ${startup.logoSize}px`, `height: ${startup.logoSize}px`]));
  }
  // Every startup animation must end, and not before ZCode listens: until its animationend comes,
  // ZCode keeps the startup screen up.
  let rail: RailAppearance | undefined;
  if (startup.animation === "fade") {
    rules.push(
      "@keyframes zc-startup-fade { from { opacity: 0 } to { opacity: 1 } }",
      unlessReducedMotion(block("#loading .startup-logo-shell", ["transform: none", "animation: zc-startup-fade 0.6s ease forwards"])),
    );
  } else if (startup.animation === "none" || startup.animation === "rail") {
    // Still, but on ZCode's own animation timing: `animation: none`, or an animation that ends
    // early, leaves the screen waiting for the 1s fallback.
    rules.push(
      "@keyframes zc-startup-none { to { opacity: 1 } }",
      block("#loading .startup-logo-shell", ["transform: none", "opacity: 1", "animation-name: zc-startup-none"]),
    );
    if (startup.animation === "rail") {
      // Pass the validated appearance directly to the preload. Theme vars can override any
      // property on the root, so computed CSS must never supply an image URL or request playback.
      const accent = [look.colors.dark.primary, look.colors.dark["--color-primary"], look.accent.dark, look.accent.light]
        .find((value) => value && isSafeCssValue(value, "color") && value.trim());
      // The original startup screen also accepts older local formats such as ICO and BMP.
      const railLogo = logo && startup.logo && MIME[extname(startup.logo).toLowerCase()] ? logo : null;
      rail = { accent: accent ?? "#fff500", background: background ?? "#101110", logo: railLogo };
    }
  }

  const css = rules.filter(Boolean).join("\n\n");
  return { css: css ? `/* ZCode Canvas */\n${css}\n` : "", warnings: [...warnings, ...look.decor.warnings], rail };
}
