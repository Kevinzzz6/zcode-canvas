// Decorations a theme can pin to parts of ZCode's own layout, plus a few interaction details that
// are not color tokens. Pure data and validation, no node or DOM imports: shared/look.ts merges and
// resolves them like the other look fields, and shared/css.ts turns the result into the sheet (the
// selectors that depend on ZCode's internals live there, listed in docs/design.md section 3).
import type { Mode } from "./look.ts";

const MODES: readonly Mode[] = ["dark", "light"];

/** The value of one field in each mode; null paints nothing in that mode. */
export type PerMode<T> = Record<Mode, T>;

/** A file (or color) of the theme, optionally chosen per mode; null under a mode removes it there. */
export type Ref = string | { dark?: string | null; light?: string | null };

export const IMAGE_EXTENSIONS: readonly string[] = [".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".svg"];

export const TEXTURE_LEVELS = ["light", "full"] as const;
export type TextureLevel = (typeof TEXTURE_LEVELS)[number];
export const WATERMARK_STYLES = ["solid", "hatch"] as const;
export type WatermarkStyle = (typeof WATERMARK_STYLES)[number];

/** Background texture anchored to the main pane, the way the pane's content is. */
export interface TextureSpec {
  /** light = grid and hatching only; full adds the waves, the wave band and the top glow. */
  level?: TextureLevel;
  /** Engineering grid: an SVG whose strokes are the shape, tiled and masked (the ink comes from the theme). */
  grid?: Ref | null;
  /** 45° hatching band along the bottom of the pane. Default true. */
  hatch?: boolean | null;
  /** Stepped waves pinned to the pane's top-right corner. */
  wave?: Ref | null;
  /** A wave band across the pane's lower middle. */
  band?: Ref | null;
  /** Glow at the top of the pane, in a color of the theme's; true and the default take the brand color, false turns it off. */
  glow?: Ref | boolean | null;
  /** Grid and hatching on the sidebar too. Default false. */
  sidebar?: boolean | null;
}

/** The big wordmark band across the main pane, with an emblem in the gap between repetitions. */
export interface WatermarkSpec {
  /** false = the theme ships it switched off; the appearance panel can switch it on. Default true. */
  enabled?: boolean | null;
  /** A tile: the wordmark plus a clear gap whose center sits at 62% of the tile. */
  wordmark?: Ref | null;
  /** Emblem masks by display name; one is shown, picked by `emblem`. */
  emblems?: { [name: string]: Ref };
  /** The name of the emblem to show; the theme's own choice, else the first. */
  emblem?: string | null;
  /** solid = flat ink; hatch = 45° lines through the letters. Default solid. */
  style?: WatermarkStyle | null;
}

/** A brand mark above the greeting of the new-task page. */
export interface MarkSpec {
  image?: Ref | null;
  /** How strongly it shows in dark mode, 0..1. Default 1. */
  darkOpacity?: number | null;
}

export interface ButtonsSpec {
  /** Material painted on the solid primary buttons (send, approve, submit), flush to their right edge. */
  texture?: Ref | null;
  /** Color transitions, dim on press, an arrow sliding into approval buttons, corner brackets on
   *  conversation rows. */
  motion?: boolean | null;
}

export interface DecorSpec {
  texture?: TextureSpec | null;
  watermark?: WatermarkSpec | null;
  mark?: MarkSpec | null;
  buttons?: ButtonsSpec | null;
  /** Text selection: the fill and the text on it. */
  selection?: { background?: Ref | null; foreground?: Ref | null } | null;
  /** Caret color of inputs. */
  caret?: Ref | null;
  /** A line of color bands along the bottom edge of the changed-files card. */
  cardLine?: { colors?: string[]; widths?: number[] } | null;
  /**
   * Micro-round corners in place of the large ones ZCode hard-codes: `control` for the composer
   * and the user's message bubbles, `card` for the share cards. A number of px, 0..24.
   */
  corners?: { control?: number | null; card?: number | null } | null;
}

export interface ResolvedTexture {
  level: TextureLevel;
  grid: PerMode<string | null> | null;
  hatch: boolean;
  wave: PerMode<string | null> | null;
  band: PerMode<string | null> | null;
  /** Glow color per mode; null when off. */
  glow: PerMode<string | null> | null;
  sidebar: boolean;
}

export interface ResolvedWatermark {
  enabled: boolean;
  wordmark: PerMode<string | null> | null;
  emblem: PerMode<string | null> | null;
  /** The name of the emblem shown. */
  emblemName: string | null;
  /** The names the theme offers, for the appearance panel. */
  emblems: string[];
  style: WatermarkStyle;
}

export interface ResolvedDecor {
  texture: ResolvedTexture | null;
  watermark: ResolvedWatermark | null;
  mark: { image: PerMode<string | null>; darkOpacity: number } | null;
  buttons: { texture: PerMode<string | null> | null; motion: boolean } | null;
  selection: { background: PerMode<string | null>; foreground: PerMode<string | null> } | null;
  caret: PerMode<string | null> | null;
  /** A CSS linear-gradient of the theme's colors: each band ends at its share of the width. */
  cardLine: { gradient: string } | null;
  /** Radii in px; null leaves ZCode's own. */
  corners: { control: string | null; card: string | null } | null;
  /** What was ignored on the way here; buildCss reports them with its own. */
  warnings: string[];
}

/** The top glow when the theme does not name a color for it. */
export const GLOW_COLOR = "var(--color-brand)";

/** Emblem names are shown in the panel and stored in the config, so they stay short plain text. */
const isEmblemName = (name: string) => name.trim().length > 0 && [...name].length <= 24 && !/[\u0000-\u001f\u007f]/.test(name);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The sections merged field by field, and which of their fields are refs (merged mode by mode). */
const REF_FIELDS: Record<string, readonly string[]> = {
  texture: ["grid", "wave", "band", "glow"],
  watermark: ["wordmark"],
  mark: ["image"],
  buttons: ["texture"],
  selection: ["background", "foreground"],
  corners: [],
};

function refValue(below: unknown, layer: unknown): PerMode<string | null> {
  const inherited: PerMode<string | null> = typeof below === "string" ? { dark: below, light: below }
    : isObject(below) ? { dark: typeof below.dark === "string" ? below.dark : null, light: typeof below.light === "string" ? below.light : null }
    : { dark: null, light: null };
  if (typeof layer === "string") return { dark: layer, light: layer };
  if (!isObject(layer)) return inherited;
  const pick = (mode: Mode) => (typeof layer[mode] === "string" ? (layer[mode] as string) : layer[mode] === null ? null : inherited[mode]);
  return { dark: pick("dark"), light: pick("light") };
}

/**
 * The decor of one layer merged onto the ones below it. `null` for a section (or for all of decor)
 * removes what the layers below set; a ref given as `{ dark, light }` overrides only the modes it
 * names, and `null` under a mode removes it there.
 */
export function mergeDecor(below: DecorSpec | null | undefined, layer: DecorSpec | null | undefined): DecorSpec | undefined {
  if (layer === null) return undefined;
  if (layer === undefined) return below ?? undefined;
  if (!isObject(layer)) return below ?? undefined;
  const own: Record<string, unknown> = { ...(below ?? {}) };
  for (const [key, value] of Object.entries(layer)) {
    if (value === null) {
      delete own[key];
      continue;
    }
    if (key === "caret") {
      own.caret = refValue(own.caret, value);
      continue;
    }
    // The bands are one value: a layer that names them replaces the whole line.
    if (key === "cardLine") {
      if (isObject(value) && Array.isArray(value.colors))
        own.cardLine = { colors: [...value.colors], ...(Array.isArray(value.widths) ? { widths: [...value.widths] } : {}) };
      continue;
    }
    if (!Object.hasOwn(REF_FIELDS, key) || !isObject(value)) continue;
    const section: Record<string, unknown> = { ...(isObject(own[key]) ? (own[key] as Record<string, unknown>) : {}) };
    for (const [field, field_value] of Object.entries(value)) {
      if (field_value === null) {
        delete section[field];
        continue;
      }
      if (key === "watermark" && field === "emblems") {
        if (isObject(field_value)) {
          const inherited = isObject(section.emblems) ? section.emblems : {};
          const overrides = Object.entries(field_value).map(([name, ref]) =>
            [name, isObject(ref) ? refValue(inherited[name], ref) : ref]);
          section.emblems = { ...inherited, ...Object.fromEntries(overrides) };
        }
        continue;
      }
      if (key === "watermark" && field === "emblem") {
        if (typeof field_value === "string") section.emblem = field_value;
        continue;
      }
      if (REF_FIELDS[key]!.includes(field)) section[field] = key === "texture" && field === "glow" && typeof field_value === "boolean" ? field_value : refValue(section[field], field_value);
      else if (typeof field_value === "boolean" || typeof field_value === "string" || typeof field_value === "number") section[field] = field_value;
    }
    own[key] = section;
  }
  return own as DecorSpec;
}

/** An available decoration can have a control even when the theme ships it switched off. */
export function decorIsEmpty(decor: ResolvedDecor): boolean {
  const any = (ref: PerMode<string | null> | null | undefined) => !!ref && (ref.dark !== null || ref.light !== null);
  const { texture, watermark, mark, buttons, selection, caret, cardLine, corners } = decor;
  if (texture && (any(texture.grid) || texture.hatch || any(texture.wave) || any(texture.band) || any(texture.glow))) return false;
  if (any(watermark?.wordmark) || any(watermark?.emblem)) return false;
  if (mark && any(mark.image)) return false;
  if (buttons && (any(buttons.texture) || buttons.motion)) return false;
  if (selection && (any(selection.background) || any(selection.foreground))) return false;
  if (caret && any(caret)) return false;
  if (cardLine) return false;
  if (corners && (corners.control !== null || corners.card !== null)) return false;
  return true;
}

/** A parsed manifest is untrusted data: anything that is not a plain decor object is ignored. */
export function asDecor(value: unknown): DecorSpec | null | undefined {
  if (value === null || value === undefined) return value;
  if (!isObject(value)) return undefined;
  return value as DecorSpec;
}

const extension = (file: string) => file.slice(Math.max(0, file.lastIndexOf("."))).toLowerCase();

/**
 * The decor of the merged layers, with every value checked: a file must be an image, a color must
 * pass the color grammar, numbers must be in range. What fails is dropped with a warning, never
 * fatal.
 */
export function resolveDecor(spec: DecorSpec | null | undefined, safe: (value: string) => boolean): ResolvedDecor {
  const warnings: string[] = [];
  const warn = (label: string, reason: string) => warnings.push(`decor.${label}: ${reason}`);
  /** One file per mode; an unusable one becomes null. */
  const image = (label: string, file: string | null): string | null => {
    if (file === null) return null;
    if (!file) {
      warn(label, "missing or unsafe image path, ignored");
      return null;
    }
    if (!IMAGE_EXTENSIONS.includes(extension(file))) {
      warn(label, "not an image file, ignored");
      return null;
    }
    return file;
  };
  /** One color per mode, through the color grammar of every other color field. */
  const color = (label: string, value: string | null): string | null => {
    if (value === null) return null;
    if (safe(value)) return value;
    warn(label, "ignored unsafe value");
    return null;
  };
  const both = (
    label: string,
    ref: PerMode<string | null> | null | undefined,
    check: (label: string, value: string | null) => string | null,
  ): PerMode<string | null> | null => {
    const out = { dark: check(`${label}.dark`, ref?.dark ?? null), light: check(`${label}.light`, ref?.light ?? null) };
    return out.dark === null && out.light === null ? null : out;
  };
  const flag = (label: string, value: unknown, fallback: boolean): boolean => {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== "boolean") {
      warn(label, "must be true or false");
      return fallback;
    }
    return value;
  };
  const choice = <T extends string>(label: string, value: unknown, allowed: readonly T[], fallback: T): T => {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== "string" || !allowed.includes(value as T)) {
      warn(label, `must be one of ${allowed.join(", ")}`);
      return fallback;
    }
    return value as T;
  };
  const empty = { texture: null, watermark: null, mark: null, buttons: null, selection: null, caret: null, cardLine: null, corners: null };
  const none: ResolvedDecor = { ...empty, warnings };
  const resolved: ResolvedDecor = { ...empty, warnings };
  const source = asDecor(spec);
  if (!isObject(source)) return none;
  const { texture, watermark, mark, buttons, selection, caret, cardLine, corners } = source;

  if (isObject(cardLine) && Array.isArray(cardLine.colors)) {
    const colors: string[] = [];
    for (const raw of cardLine.colors) {
      if (typeof raw !== "string") {
        warn("cardLine.colors", "must be a list of colors");
        continue;
      }
      if (safe(raw)) colors.push(raw);
      else warn("cardLine.colors", "ignored unsafe value");
    }
    // One band per color, the last running to the edge. `widths` weighs the bands, one number per
    // color; without it the bands are equal.
    if (colors.length >= 2) {
      let widths = colors.map(() => 1);
      if (cardLine.widths !== undefined) {
        if (!Array.isArray(cardLine.widths) || cardLine.widths.length !== colors.length || !cardLine.widths.every((width) => typeof width === "number" && width > 0 && Number.isFinite(width)))
          warn("cardLine.widths", `must be ${colors.length} positive numbers, one per color`);
        else widths = [...cardLine.widths];
      }
      const total = widths.reduce((sum, width) => sum + width, 0);
      let edge = 0;
      const stops = colors.slice(0, -1).map((color, index) => {
        edge += widths[index]!;
        return `${color} 0 ${Math.round((edge / total) * 1000000) / 10000}%`;
      });
      resolved.cardLine = { gradient: `linear-gradient(90deg, ${stops.join(", ")}, ${colors[colors.length - 1]} 0)` };
    } else if (cardLine.colors.length) warn("cardLine.colors", "needs at least two colors");
  }

  /** A radius in px, 0..24; anything else is dropped. */
  const radius = (label: string, value: unknown): string | null => {
    if (value === undefined || value === null) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 24) {
      warn(label, "must be a number of px from 0 to 24");
      return null;
    }
    return `${Math.round(value * 100) / 100}px`;
  };
  if (isObject(corners)) {
    const control = radius("corners.control", corners.control);
    const card = radius("corners.card", corners.card);
    if (control !== null || card !== null) resolved.corners = { control, card };
  }

  if (isObject(texture)) {
    // glow: absent or true = the brand color, false = none, else a color of the theme's.
    const glow = texture.glow;
    resolved.texture = {
      level: choice("texture.level", texture.level, TEXTURE_LEVELS, "full"),
      grid: both("texture.grid", refValue(undefined, texture.grid), image),
      wave: both("texture.wave", refValue(undefined, texture.wave), image),
      band: both("texture.band", refValue(undefined, texture.band), image),
      glow: glow === false ? null
        : glow == null || glow === true ? { dark: GLOW_COLOR, light: GLOW_COLOR }
        : both("texture.glow", refValue(undefined, glow), color),
      hatch: flag("texture.hatch", texture.hatch, true),
      sidebar: flag("texture.sidebar", texture.sidebar, false),
    };
  }

  if (isObject(watermark)) {
    // An emblem is offered under a name the panel shows as-is, so names are short plain text.
    const offered: Record<string, unknown> = isObject(watermark.emblems) ? watermark.emblems : {};
    const emblems = new Map<string, PerMode<string | null>>();
    for (const [name, ref] of Object.entries(offered)) {
      if (!isEmblemName(name)) continue;
      const files = both(`watermark.emblems.${name}`, refValue(undefined, ref), image);
      if (files) emblems.set(name, files);
    }
    const names = [...emblems.keys()];
    const wanted = typeof watermark.emblem === "string" ? watermark.emblem : undefined;
    const chosen = wanted !== undefined && names.includes(wanted) ? wanted : names[0];
    if (wanted !== undefined && chosen !== wanted)
      warn("watermark.emblem", `names no emblem of this theme, using ${chosen === undefined ? "none" : JSON.stringify(chosen)}`);
    resolved.watermark = {
      enabled: flag("watermark.enabled", watermark.enabled, true),
      wordmark: both("watermark.wordmark", refValue(undefined, watermark.wordmark), image),
      emblem: chosen === undefined ? null : emblems.get(chosen)!,
      emblemName: chosen ?? null,
      emblems: names,
      style: choice("watermark.style", watermark.style, WATERMARK_STYLES, "solid"),
    };
  }

  if (isObject(mark)) {
    const file = both("mark.image", refValue(undefined, mark.image), image);
    if (file) {
      const raw = mark.darkOpacity;
      const darkOpacity = typeof raw === "number" && Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 1;
      if (raw !== undefined && raw !== null && typeof raw !== "number") warn("mark.darkOpacity", "must be a number from 0 to 1");
      resolved.mark = { image: file, darkOpacity };
    }
  }

  if (isObject(buttons)) {
    resolved.buttons = {
      texture: both("buttons.texture", refValue(undefined, buttons.texture), image),
      motion: flag("buttons.motion", buttons.motion, false),
    };
  }

  if (isObject(selection)) {
    const background = both("selection.background", refValue(undefined, selection.background), color);
    const foreground = both("selection.foreground", refValue(undefined, selection.foreground), color);
    if (background || foreground) {
      resolved.selection = { background: background ?? { dark: null, light: null }, foreground: foreground ?? { dark: null, light: null } };
    }
  }
  if (caret !== undefined && caret !== null) resolved.caret = both("caret", refValue(undefined, caret), color);
  return resolved;
}

/** The fields that hold image files, by section; they resolve against the theme folder. */
const DECOR_IMAGE_FIELDS: Record<string, readonly string[]> = {
  texture: ["grid", "wave", "band"],
  watermark: ["wordmark"],
  mark: ["image"],
  buttons: ["texture"],
};

/** Resolution and saving must visit the very same files, including emblems not currently selected.
 *  Only the two supported modes are file references, never arbitrary object properties. */
export function mapDecorFiles(decor: DecorSpec, map: (file: string, stem: string) => string): DecorSpec {
  if (!isObject(decor)) return decor;
  const ref = (value: unknown, stem: string): unknown => {
    if (typeof value === "string") return map(value, stem);
    if (!isObject(value)) return value;
    const out: Record<string, unknown> = {};
    for (const mode of MODES) {
      const file = value[mode];
      if (typeof file === "string") out[mode] = map(file, stem);
      else if (file === null) out[mode] = null;
    }
    return out;
  };
  const copy: Record<string, unknown> = { ...decor };
  for (const [key, fields] of Object.entries(DECOR_IMAGE_FIELDS)) {
    const section = decor[key as keyof DecorSpec];
    if (!isObject(section)) continue;
    const next: Record<string, unknown> = { ...section };
    for (const field of fields) if (field in next) next[field] = ref(next[field], `${key}-${field}`);
    if (key === "watermark" && isObject(section.emblems)) {
      next.emblems = Object.fromEntries(Object.entries(section.emblems).map(([name, value]) => [name, ref(value, "emblem")]));
    }
    copy[key] = next;
  }
  return copy as DecorSpec;
}
