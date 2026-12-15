#!/usr/bin/env node
// Regenerate the artwork of the built-in `endfield` and `endfield-wuling` themes from assets/endfield/:
//   themes/endfield-wuling/wallpaper-<mode>.svg  contour terrain from the dsh-theme-endfield kernel, phase 0
//   themes/<id>/logo.svg              the END / FIELD boot wordmark, typeset like that theme's loader plate
//   themes/endfield/texture-*.png|svg the official site's background set (grid, waves, wave band)
//   themes/endfield/button-texture*.svg  the official base button's streamline material, in a left-fade wrapper
//   themes/endfield/watermark-wordmark.svg  the ENDFIELD / INDUSTRIES tile, with a clear gap at 62%
//   themes/endfield/emblem-*.svg      the Endfield Industries emblem, English and Chinese lockups
//   themes/endfield/mark.svg           the new-task page's brand mark, the two traced masks in the artwork's colors
//
//   node scripts/build-endfield.mjs [--seed <n>]
//
// The output is committed; this only needs to run again to change the art. Where a file is derived
// (the dark twin of a PNG, the button wrapper, the mark) it is rebuilt from the pinned source bytes
// every time, so the two can never drift apart.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = join(scriptDir, "..");
const ASSETS = join(root, "assets", "endfield");
const seedIndex = process.argv.indexOf("--seed");
const SEED = seedIndex >= 0 ? Number(process.argv[seedIndex + 1]) >>> 0 : 0x5eed1e1d;

// No ENDFIELD watermark: upstream centres it on the DSH headline, but a wallpaper cannot follow
// the layout and a fixed one collides with the Z mark on ZCode's new-task page.
//
// The kernel sizes its islands off min(w, h); 1600x900 matches the density of the reference
// screenshots on a typical window. Stroke width is pinned in screen px, so scaling stays 1px.
const W = 1600;
const H = 900;

// Horizontal fade (fractions of the width): lines keep full strength at the edges and drop to
// `floor` across the band where ZCode puts the conversation column and composer, so prose never
// sits on a busy map.
const FADE = { out: 0.18, low: 0.32, high: 0.84, in: 0.96, floor: 0.3 };

const PAPER = { dark: "#101110", light: "#e8e8e2" };

// Stroke colors are upstream's per palette and scheme (client.js contourStroke). Their alphas are
// tuned for an opaque page; Canvas lays the UI over the wallpaper at glass.opacity, which washes
// them out, so each is raised by the same factor per scheme (dark x1.5, light x1.25).
const THEMES = [
  {
    id: "endfield-wuling",
    accent: "#14d0d0",
    stroke: { dark: { color: "#14d0d0", opacity: 0.4 }, light: { color: "#14d0d0", opacity: 0.6 } },
  },
];

/** Raw marching-squares polylines ([x0, y0, x1, y1, ...]) from the upstream kernel. */
function extract(seed) {
  const sandbox = { contourSeed: seed, contourLineCv: null, contourStroke: () => "#000", out: null };
  const kernel = readFileSync(join(root, "scripts", "endfield", "contour-kernel.js"), "utf8");
  vm.runInNewContext(`${kernel}\ncontourBuild(${W}, ${H}); contourExtract(0); out = contourPaths;`, sandbox);
  return sandbox.out.map((path) => {
    const points = [];
    for (let k = 0; k < path.length; k += 2) points.push([path[k], path[k + 1]]);
    return points;
  });
}

const isClosed = (p) => (p[0][0] - p[p.length - 1][0]) ** 2 + (p[0][1] - p[p.length - 1][1]) ** 2 < 4;

/** Upstream's three Chaikin passes (contourDrawLines → smoothPath). Closed rings drop the seam point. */
function chaikin(source, closed) {
  let points = closed ? source.slice(0, -1) : source;
  for (let pass = 0; pass < 3; pass++) {
    const next = closed ? [] : [points[0]];
    const limit = closed ? points.length : points.length - 1;
    for (let k = 0; k < limit; k++) {
      const [a, b] = [points[k], points[(k + 1) % points.length]];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!closed) next.push(points[points.length - 1]);
    points = next;
  }
  return points;
}

/**
 * Douglas-Peucker. Upstream never needs this because it redraws every frame; a static SVG of the
 * smoothed paths is ~3 MB, and 0.3 px of deviation is invisible under a 1 px stroke.
 */
function simplify(points, epsilon = 0.3) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = points[i];
    const [bx, by] = points[j];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1;
    let index = -1;
    for (let k = i + 1; k < j; k++) {
      const dist = Math.abs((bx - ax) * (ay - points[k][1]) - (ax - points[k][0]) * (by - ay)) / len;
      if (dist > worst) [worst, index] = [dist, k];
    }
    if (worst > epsilon) {
      keep[index] = 1;
      stack.push([i, index], [index, j]);
    }
  }
  return points.filter((_, k) => keep[k]);
}

/** Upstream's capped Catmull-Rom cubic (contourDrawLines → drawSmoothPath), as relative SVG commands. */
function toPathData(points, closed) {
  const f = (n) => {
    const s = String(Math.round(n * 10) / 10);
    return s.startsWith("-0.") ? `-${s.slice(2)}` : s.startsWith("0.") ? s.slice(1) : s;
  };
  const count = points.length;
  const at = (i) => points[closed ? (i + count) % count : Math.max(0, Math.min(count - 1, i))];
  const tangent = (i) => {
    const [c, p, n] = [at(i), at(i - 1), at(i + 1)];
    const inLen = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const outLen = Math.hypot(n[0] - c[0], n[1] - c[1]);
    let tx, ty, cap;
    if (!closed && i === 0) [tx, ty, cap] = [(n[0] - c[0]) * 0.4, (n[1] - c[1]) * 0.4, outLen * 0.55];
    else if (!closed && i === count - 1) [tx, ty, cap] = [(c[0] - p[0]) * 0.4, (c[1] - p[1]) * 0.4, inLen * 0.55];
    else [tx, ty, cap] = [(n[0] - p[0]) * 0.32, (n[1] - p[1]) * 0.32, Math.min(inLen, outLen) * 0.62];
    const len = Math.hypot(tx, ty);
    return len > cap && len > 0 ? [(tx * cap) / len, (ty * cap) / len] : [tx, ty];
  };
  // Relative coordinates are rounded against the rounded pen position so errors do not accumulate.
  const r = (n) => Math.round(n * 10) / 10;
  let [px, py] = [r(points[0][0]), r(points[0][1])];
  let d = `M${f(px)} ${f(py)}c`;
  const segments = closed ? count : count - 1;
  const parts = [];
  for (let k = 0; k < segments; k++) {
    const [s, e] = [at(k), at(k + 1)];
    const [st, et] = [tangent(k), tangent(k + 1)];
    const [x1, y1, x2, y2, x, y] = [s[0] + st[0], s[1] + st[1], e[0] - et[0], e[1] - et[1], e[0], e[1]].map(r);
    parts.push([x1 - px, y1 - py, x2 - px, y2 - py, x - px, y - py].map((v) => r(v)));
    [px, py] = [x, y];
  }
  d += parts
    .map((v) => v.map(f).join(" "))
    .join(" ")
    .replace(/ -/g, "-");
  return closed ? `${d}z` : d;
}

function contourPaths(seed) {
  return extract(seed)
    .filter((p) => p.length > 1)
    .map((raw) => {
      const closed = isClosed(raw);
      const smooth = raw.length < 3 ? raw : chaikin(raw, closed);
      if (!closed) return toPathData(simplify(smooth), false);
      // A ring's endpoints coincide, which gives Douglas-Peucker no baseline: split at the far side.
      let far = 0;
      smooth.forEach((p, k) => {
        if (Math.hypot(p[0] - smooth[0][0], p[1] - smooth[0][1]) > Math.hypot(smooth[far][0] - smooth[0][0], smooth[far][1] - smooth[0][1])) far = k;
      });
      const ring = [...simplify(smooth.slice(0, far + 1)), ...simplify([...smooth.slice(far), smooth[0]]).slice(1, -1)];
      return toPathData(ring, true);
    })
    .join("");
}

function wallpaper(paper, stroke, paths) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="fade" x1="0" x2="1" y1="0" y2="0">
<stop offset="${FADE.out}" stop-color="#fff"/>
<stop offset="${FADE.low}" stop-color="#fff" stop-opacity="${FADE.floor}"/>
<stop offset="${FADE.high}" stop-color="#fff" stop-opacity="${FADE.floor}"/>
<stop offset="${FADE.in}" stop-color="#fff"/>
</linearGradient>
<mask id="reading" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#fade)"/></mask>
</defs>
<rect width="${W}" height="${H}" fill="${paper}"/>
<path mask="url(#reading)" fill="none" stroke="${stroke.color}" stroke-opacity="${stroke.opacity}" stroke-width="1" stroke-linejoin="round" vector-effect="non-scaling-stroke" d="${paths}"/>
</svg>
`;
}

// Loader plate typesetting from dsh-theme-endfield client.js, with the wordmark size (--edge-word)
// fixed at 100 units: kicker, END / FIELD, chevrons + sub lines + progress squares, tagline.
function logo(theme) {
  const ink = "#f5f5f0";
  const word = 100;
  const x = 52;
  const squares = Array.from({ length: 6 }, (_, i) => {
    const on = i < 4;
    return `<rect x="${x + i * 15.5}" y="302" width="11.5" height="5" fill="${on ? theme.accent : "#2e302d"}"/>`;
  }).join("");
  const chevron = (y) =>
    `<path d="M${x - 16} ${y}l-5 5 5 5" fill="none" stroke="${theme.accent}" stroke-width="2.8" transform="rotate(-90 ${x - 21} ${y + 5})"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 380">
<g font-family="Arial, Helvetica Neue, sans-serif" fill="${ink}">
<text x="${x}" y="46" font-size="15.5" font-weight="600" letter-spacing="4" fill-opacity="0.95">ZCODE</text>
<text x="${x - 5.5}" y="${60 + word * 0.72}" font-size="${word}" font-weight="900" letter-spacing="1">END</text>
<text x="${x - 5.5}" y="${60 + word * 1.52}" font-size="${word}" font-weight="900" letter-spacing="1">FIELD</text>
${chevron(252)}${chevron(261)}
<text x="${x}" y="263" font-size="13.5" font-weight="500" letter-spacing="1.6" fill="#8a8d88">EDGE INTELLIGENCE THEME</text>
<text x="${x}" y="289" font-size="12.5" font-weight="500" textLength="300" lengthAdjust="spacing" fill="#6a6d64">TERRA RESEARCH COMMISSION / BOOT SEQUENCE</text>
${squares}
<text x="${x}" y="352" font-family="Arial Narrow, Arial, sans-serif" font-size="30" font-weight="500" textLength="318" lengthAdjust="spacingAndGlyphs">OVER THE FRONTIER / INTO THE FRONT</text>
</g>
</svg>
`;
}

// ---- the industries set (dsh-theme-endfield-industries) ------------------------------------------
// The official files the set is built from, each pinned to the bytes that were verified against the
// site they came from (NOTICE.md). A changed file stops the build rather than shipping unverified art.
const PINNED = {
  "endfield-block-bg.svg": "16d0d6dcb24d1cdb2765a23d4db864dd7a5599a27d9b9f2ed34c72474b0f8675",
  "endfield-wave-bg.png": "5a9efdd3ede79f2e4a7cf033e25b1716847d210f636e950db0fc5c870f6dcdac",
  "endfield-tape-wave-bg.png": "66b0f225288d5c5b5b5415f64be56663500a51c24f093ab26c9da1a553c7a99e",
  "endfield-button-texture.png": "0a2fc215c49899a1ef0c1047dedbd4c9460e742e1c9ae0acd87a9e1db9a7fc5b",
};

function asset(name) {
  const raw = readFileSync(join(ASSETS, name));
  const sha = createHash("sha256").update(raw).digest("hex");
  const pin = PINNED[name];
  if (pin && sha !== pin) throw new Error(`${name} sha256 drifted\n  expected ${pin}\n  actual   ${sha}`);
  return raw;
}

/** Drop editor metadata and keep only what a mask or an image needs. */
function minimizeSvg(source) {
  let s = source.replace(/<\?xml[^>]*\?>/g, "").replace(/<!DOCTYPE[^>]*>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<metadata>[\s\S]*?<\/metadata>/g, "");
  const vb = s.match(/viewBox="([^"]+)"/);
  if (!vb) throw new Error("no viewBox in the source SVG");
  return s
    .replace(/<svg[\s\S]*?>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb[1]}">`)
    .replace(/\s(id|class)="[^"]*"/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*<\s*/g, "<")
    .replace(/\s*>\s*/g, ">")
    .trim();
}

/** What stands between <svg> and </svg> of a minimized file. */
const innerOf = (svg) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");

const crc32 = (() => {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  return (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

/**
 * The inverse of a colormap PNG: every palette entry becomes its opposite, the alpha table and the
 * pixels untouched. It is what the official site's `filter: invert(1)` does, as data, so it can be
 * used where a background layer cannot carry a filter.
 */
function invertPalettePng(buf) {
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    if (type === "PLTE") {
      const next = Buffer.from(buf);
      for (let i = 0; i < len; i += 3) {
        const p = off + 8 + i;
        next[p] = 255 - next[p];
        next[p + 1] = 255 - next[p + 1];
        next[p + 2] = 255 - next[p + 2];
      }
      next.writeUInt32BE(crc32(next.subarray(off + 4, off + 8 + len)), off + 8 + len);
      return next;
    }
    off += 12 + len;
  }
  throw new Error("png has no PLTE chunk");
}

/**
 * The button material inside an SVG that fades its left entry out: the official ink starts hard at
 * x = 103 of 320, a cut that reads fine on the official 320x72 button and harsh on a band that is
 * flush with the right edge of a wider one. The PNG bytes inside are the official image verbatim.
 */
function buttonMaterial(png) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 72"><defs>' +
    '<linearGradient id="f" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/>' +
    '<stop offset="0.297" stop-color="#fff" stop-opacity="0"/><stop offset="0.516" stop-color="#fff" stop-opacity="1"/></linearGradient>' +
    '<mask id="m"><rect width="320" height="72" fill="url(#f)"/></mask></defs>' +
    `<image width="320" height="72" mask="url(#m)" href="data:image/png;base64,${png.toString("base64")}"/></svg>`;
  return `${svg}\n`;
}

/**
 * The wordmark tile: the lockup split so that the clear gap between two repetitions has its center
 * at 62% of the tile. The stylesheet repeats the tile in x and puts the emblem at 62% of the pane,
 * which lands it in the gap.
 */
function wordmarkTile(lockup) {
  const [, , W, H] = lockup.match(/viewBox="([^"]+)"/)[1].trim().split(/\s+/).map(Number);
  const GAP = 3000;
  const T = W + GAP;
  const split = Math.round(W + GAP / 2 - 0.62 * T);
  const rightW = W - split;
  const body = innerOf(lockup);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${T} ${H}">` +
    `<defs><g id="w">${body}</g>` +
    `<clipPath id="cr"><rect width="${rightW}" height="${H}"/></clipPath>` +
    `<clipPath id="cl"><rect x="${rightW + GAP}" width="${split}" height="${H}"/></clipPath></defs>` +
    `<g clip-path="url(#cr)"><use href="#w" xlink:href="#w" transform="translate(${-split} 0)"/></g>` +
    `<g clip-path="url(#cl)"><use href="#w" xlink:href="#w" transform="translate(${rightW + GAP} 0)"/></g></svg>\n`
  );
}

/**
 * The brand mark of the new-task page in the artwork's own three colors: the arrow outline in its
 * yellow, hatched with the fine lines measured off the artwork (a line family x + 1.73y = const, a
 * 28.20px period along x, 39.7% of it inked: 14.11px along a 150deg gradient of a 1024x458 box,
 * 8.50px of it solid), and the wordmark in its gray.
 */
function brandMark(body, ink) {
  const strip = (svg) => innerOf(svg).replace(/\s(fill|stroke)="[^"]*"/g, "");
  // A clipPath ignores the transform of a group inside it, so each path carries it itself.
  const clip = (svg) => {
    const group = strip(svg).match(/^<g transform="([^"]*)"[^>]*>([\s\S]*)<\/g>$/);
    return group ? group[2].replace(/<path /g, `<path transform="${group[1]}" `) : strip(svg);
  };
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 458"><defs>' +
    `<clipPath id="b">${clip(body)}</clipPath>` +
    '<pattern id="h" patternUnits="userSpaceOnUse" width="14.11" height="14.11" patternTransform="rotate(60)">' +
    '<rect x="8.5" width="5.61" height="14.11" fill="#f4d73e"/></pattern></defs>' +
    '<g clip-path="url(#b)"><rect width="1024" height="458" fill="#ffe01d"/><rect width="1024" height="458" fill="url(#h)"/></g>' +
    `<g fill="#d2d3d4">${strip(ink)}</g></svg>\n`
  );
}

function industries() {
  const dir = join(root, "themes", "endfield");
  const out = {};
  out["texture-grid.svg"] = `${minimizeSvg(asset("endfield-block-bg.svg").toString("utf8"))}\n`;
  const wave = asset("endfield-wave-bg.png");
  out["texture-wave.png"] = wave;
  out["texture-wave-dark.png"] = invertPalettePng(wave);
  out["texture-band.png"] = asset("endfield-tape-wave-bg.png");
  const material = asset("endfield-button-texture.png");
  out["button-texture.svg"] = buttonMaterial(material);
  out["button-texture-inverted.svg"] = buttonMaterial(invertPalettePng(material));
  out["watermark-wordmark.svg"] = wordmarkTile(minimizeSvg(readFileSync(join(ASSETS, "endfield-wordmark.svg"), "utf8")));
  out["emblem-en.svg"] = `${minimizeSvg(readFileSync(join(ASSETS, "endfield-industries.svg"), "utf8"))}\n`;
  out["emblem-zh.svg"] = `${minimizeSvg(readFileSync(join(ASSETS, "endfield-industries-logo-zh.svg"), "utf8"))}\n`;
  out["mark.svg"] = brandMark(
    minimizeSvg(readFileSync(join(ASSETS, "hero-logo-body.svg"), "utf8")),
    minimizeSvg(readFileSync(join(ASSETS, "hero-logo-ink.svg"), "utf8")),
  );
  // The industries look is textured paper, not a landscape; an older build left these behind.
  for (const mode of ["dark", "light"]) rmSync(join(dir, `wallpaper-${mode}.svg`), { force: true });
  for (const [name, content] of Object.entries(out)) writeFileSync(join(dir, name), content);
  return Object.keys(out).length;
}

const paths = contourPaths(SEED);
for (const theme of THEMES) {
  const dir = join(root, "themes", theme.id);
  for (const mode of ["dark", "light"]) {
    writeFileSync(join(dir, `wallpaper-${mode}.svg`), wallpaper(PAPER[mode], theme.stroke[mode], paths));
  }
  writeFileSync(join(dir, "logo.svg"), logo(theme));
}
writeFileSync(join(root, "themes", "endfield", "logo.svg"), logo({ accent: "#fff500" }));
console.log(`endfield artwork written (seed ${SEED}, ${Math.round(paths.length / 1024)} KB of path data, ${industries()} industries files)`);
