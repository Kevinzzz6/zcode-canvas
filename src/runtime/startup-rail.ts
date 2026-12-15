// The progress-rail startup screen (startup.animation = "rail"): a plate with a rail filling down
// the left edge, the readout riding its head, then a sweep across the screen and a fade.
//
// It cannot be made from ZCode's own #loading, which ZCode takes down after about a second, so the
// session preload draws it. Only the main process supplies its appearance. Nothing waits for it:
// clicks pass through, a timer removes it even when animation frames stall, and reduced motion
// skips it altogether.
import type { RailAppearance } from "../shared/protocol.ts";

const FILL_MS = 1750;
const SWEEP_MS = 520;
const FADE_MS = 620;
/** However stalled every clock is, the plate is gone by then. */
const FAILSAFE_MS = FILL_MS + SWEEP_MS + FADE_MS + 800;

const STYLE = `
:host{all:initial;position:fixed;inset:0;z-index:2147483000;pointer-events:none;overflow:hidden;background:#101110;color:#fff500;font:14px/1.4 Arial,"Helvetica Neue","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;user-select:none;-webkit-user-select:none}
.grid{position:absolute;inset:0;opacity:.55;background-image:repeating-linear-gradient(0deg,rgba(255,255,255,.014) 0 1px,transparent 1px 4px),repeating-linear-gradient(90deg,rgba(255,255,255,.010) 0 1px,transparent 1px 120px)}
.track{position:absolute;left:0;top:0;bottom:0;width:10px;background:color-mix(in srgb,currentColor 10%,transparent)}
.fill{position:absolute;left:0;top:0;width:10px;height:100%;background:currentColor;transform:scaleY(0);transform-origin:top}
.meter{position:absolute;left:26px;top:0;display:block}
.tick{display:block;width:4px;height:15px;background:currentColor}
.pct{display:block;margin-top:7px;font-size:39px;font-weight:700;line-height:1;letter-spacing:-.01em}
.status{display:block;margin-top:12px;color:#666;font-size:11px;letter-spacing:.02em}
.brand{position:absolute;right:max(64px,12%);top:50%;transform:translateY(-50%);max-height:min(60vh,460px);max-width:min(44vw,470px);object-fit:contain}
@media (max-width:1100px){.brand{right:max(48px,9%)}}
@media (max-width:760px){.brand{right:max(28px,5%)}}
.wipe{position:absolute;inset:0;background:currentColor;opacity:0;transform:scaleX(.004);transform-origin:left}
`;

/** How far the readout travels: it rides the head of the rail and stops short of the bottom edge. */
const METER_ROOM = 150;

/** Never give an image element a remote or network-share URL, even on malformed IPC. */
function localLogo(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "file:" && !url.host && !url.pathname.startsWith("//") ? url.href : null;
  } catch {
    return null;
  }
}

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export function mountStartupRail(log: (message: string) => void) {
  let dismiss: (() => void) | undefined;

  const play = (appearance: RailAppearance) => {
    let reduced = true;
    try { reduced = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* Not measurable: skip it. */ }
    if (reduced) return;
    const element = document.createElement("zcode-canvas-rail");
    element.style.color = appearance.accent;
    element.style.background = appearance.background;
    const shadow = element.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    shadow.append(style);
    const logo = localLogo(appearance.logo);
    if (logo) {
      const brand = document.createElement("img");
      brand.className = "brand";
      brand.alt = "";
      brand.decoding = "async";
      brand.src = logo;
      shadow.append(brand);
    }
    const make = (className: string, parent: ShadowRoot | HTMLElement = shadow) => {
      const node = document.createElement("span");
      node.className = className;
      parent.append(node);
      return node;
    };
    make("grid");
    make("track");
    const fill = make("fill");
    const meter = make("meter");
    make("tick", meter);
    const pct = make("pct", meter);
    pct.textContent = "0%";
    make("status", meter).textContent = "BOOT SEQUENCE";
    const wipe = make("wipe");

    const start = performance.now();
    const sweepFrom = 10 / Math.max(1, innerWidth);
    let frame = 0;
    const finish = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      dismiss = undefined;
      try { element.remove(); } catch { /* Already gone. */ }
    };
    const step = () => {
      const t = performance.now() - start;
      if (t < FILL_MS) {
        const p = easeOutCubic(t / FILL_MS);
        fill.style.transform = `scaleY(${p})`;
        meter.style.transform = `translateY(${Math.min(Math.max(0, innerHeight - METER_ROOM), p * innerHeight)}px)`;
        pct.textContent = `${Math.round(p * 100)}%`;
      } else if (t < FILL_MS + SWEEP_MS) {
        fill.style.transform = "scaleY(1)";
        meter.style.transform = `translateY(${Math.max(0, innerHeight - METER_ROOM)}px)`;
        pct.textContent = "100%";
        wipe.style.opacity = "1";
        wipe.style.transform = `scaleX(${sweepFrom + (1 - sweepFrom) * easeInOut((t - FILL_MS) / SWEEP_MS)})`;
      } else if (t < FILL_MS + SWEEP_MS + FADE_MS) {
        wipe.style.transform = "scaleX(1)";
        element.style.opacity = String(Math.max(0, 1 - (t - FILL_MS - SWEEP_MS) / FADE_MS));
      } else return finish();
      frame = requestAnimationFrame(step);
    };
    const timer = setTimeout(finish, FAILSAFE_MS);
    dismiss = finish;
    document.documentElement.append(element);
    frame = requestAnimationFrame(step);
    log("startup rail playing");
  };

  const show = (appearance?: RailAppearance) => {
    try {
      dismiss?.();
      dismiss = undefined;
      if (!appearance) return;
      // A session preload can run before the parser creates <html>. Observe only the
      // document's direct children until it appears, then disconnect before first paint.
      if (!document.documentElement) {
        const ready = new MutationObserver(() => {
          if (document.documentElement) show(appearance);
        });
        dismiss = () => ready.disconnect();
        ready.observe(document, { childList: true });
        return;
      }
      play(appearance);
    } catch (error) {
      dismiss?.();
      log(`startup rail: ${String(error)}`);
    }
  };
  return { show };
}
