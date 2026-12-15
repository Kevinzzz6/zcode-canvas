// The progress-rail startup screen (startup.animation = "rail"): a plate with a rail filling down
// the left edge, the readout riding its head, then a sweep across the screen and a fade.
//
// It cannot be made from ZCode's own #loading, which ZCode takes down after about a second, so the
// session preload draws it. The sheet only says that it is wanted (the root's --zc-rail-fill) and
// what it looks like (--zc-rail-accent / -background / -logo); this file draws and never throws.
// Nothing waits for it: it lets clicks through, it is removed on a timer whatever the clocks do,
// and with reduced motion it is skipped altogether.

const FILL_MS = 1750;
const SWEEP_MS = 520;
const FADE_MS = 620;
/** However stalled every clock is, the plate is gone by then. */
const FAILSAFE_MS = FILL_MS + SWEEP_MS + FADE_MS + 800;

const STYLE = `
:host{all:initial;position:fixed;inset:0;z-index:2147483000;pointer-events:none;overflow:hidden;background:var(--zc-rail-background,#101110);color:#f5f5f0;font:14px/1.4 Arial,"Helvetica Neue","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;user-select:none;-webkit-user-select:none}
.grid{position:absolute;inset:0;opacity:.55;background-image:repeating-linear-gradient(0deg,rgba(255,255,255,.014) 0 1px,transparent 1px 4px),repeating-linear-gradient(90deg,rgba(255,255,255,.010) 0 1px,transparent 1px 120px)}
.track{position:absolute;left:0;top:0;bottom:0;width:10px;background:color-mix(in srgb,var(--zc-rail-accent,#fff500) 10%,transparent)}
.fill{position:absolute;left:0;top:0;width:10px;height:100%;background:var(--zc-rail-accent,#fff500);transform:scaleY(0);transform-origin:top}
.meter{position:absolute;left:26px;top:0;display:block}
.tick{display:block;width:4px;height:15px;background:var(--zc-rail-accent,#fff500)}
.pct{display:block;margin-top:7px;color:var(--zc-rail-accent,#fff500);font-size:39px;font-weight:700;line-height:1;letter-spacing:-.01em}
.status{display:block;margin-top:12px;color:#666;font-size:11px;letter-spacing:.02em}
.brand{position:absolute;right:max(64px,12%);top:50%;transform:translateY(-50%);max-height:min(60vh,460px);max-width:min(44vw,470px);object-fit:contain}
@media (max-width:1100px){.brand{right:max(48px,9%)}}
@media (max-width:760px){.brand{right:max(28px,5%)}}
.wipe{position:absolute;inset:0;background:var(--zc-rail-accent,#fff500);opacity:0;transform:scaleX(.004);transform-origin:left}
`;

/** How far the readout travels: it rides the head of the rail and stops short of the bottom edge. */
const METER_ROOM = 150;

interface Signal {
  /** The sheet asks for the rail. */
  fill: boolean;
  /** What the rail looks like; a change replays it. */
  signature: string;
  accent: string;
  background: string;
  logo: string;
}

/** The rail's look as the sheet declares it on the root. */
function readSignal(): Signal {
  const style = getComputedStyle(document.documentElement);
  const accent = style.getPropertyValue("--zc-rail-accent").trim();
  const background = style.getPropertyValue("--zc-rail-background").trim();
  const logo = style.getPropertyValue("--zc-rail-logo").trim();
  return { fill: style.getPropertyValue("--zc-rail-fill").trim() === "1", signature: `${accent}|${background}|${logo}`, accent, background, logo };
}

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export interface StartupRail {
  /** Call whenever the sheet changes: starts the plate, replays it when it is asked for again, or takes it away. */
  sync(): void;
}

export function mountStartupRail(log: (message: string) => void): StartupRail {
  /** The plate on screen, if any; bumping `generation` ends the one that is running. */
  let host: HTMLElement | null = null;
  let generation = 0;
  /** The look last played, so the many sheet updates of one session do not each replay it. */
  let played = "";

  const dismiss = () => {
    generation++;
    const element = host;
    host = null;
    try { element?.remove(); } catch { /* Already gone. */ }
  };

  const play = (signal: Signal) => {
    const mine = ++generation;
    played = signal.signature;
    let reduced = true;
    try { reduced = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* Not measurable: skip it. */ }
    if (reduced) return;
    const element = document.createElement("zcode-canvas-rail");
    host = element;
    const shadow = element.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    shadow.append(style);
    if (signal.logo && signal.logo !== "none") {
      const brand = document.createElement("img");
      brand.className = "brand";
      brand.alt = "";
      brand.decoding = "async";
      brand.src = signal.logo.replace(/^url\("?/, "").replace(/"\)$/, "");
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
    document.documentElement.append(element);

    const start = performance.now();
    const railWidth = 10;
    const sweepFrom = railWidth / Math.max(1, element.clientWidth || innerWidth);
    let finished = false;
    let frame = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      cancelAnimationFrame(frame);
      if (host === element) host = null;
      try { element.remove(); } catch { /* Already gone. */ }
    };
    const step = () => {
      if (mine !== generation) return finish();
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
    // rAF stalls in a background tab, so an interval drives the same clock alongside it; and when
    // the tab is hidden both are throttled, which the failsafe below covers.
    const timer = setInterval(step, 50);
    frame = requestAnimationFrame(step);
    setTimeout(finish, FAILSAFE_MS);
    log("startup rail playing");
  };

  return {
    sync() {
      try {
        const signal = readSignal();
        if (!signal.fill) {
          // Asking for the rail again later is a new request, and plays again.
          if (played) played = "";
          if (host) dismiss();
          return;
        }
        // One plate at a time, and not again for the same look: a panel slider sends many sheets.
        if (!host && signal.signature !== played) play(signal);
      } catch (error) {
        log(`startup rail: ${String(error)}`);
        dismiss();
      }
    },
  };
}
