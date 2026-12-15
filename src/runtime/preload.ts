// Session preload: runs in every page of ZCode's default session before any page script, so the
// CSS is in place for the very first paint (including the startup screen).
import { ipcRenderer, webFrame } from "electron";
import { CHANNEL_CSS, CHANNEL_GET, CHANNEL_PANEL_GET, CHANNEL_PANEL_APPLY, CHANNEL_PANEL_PICK_WALLPAPER, CHANNEL_PANEL_SELECT_WALLPAPER, CHANNEL_PANEL_OPEN, CHANNEL_PANEL_CHANGED, CHANNEL_PANEL_PREVIEW, CHANNEL_PANEL_LOG, CHANNEL_PANEL_SAVE_THEME, CHANNEL_PET, CHANNEL_PET_GET, decodeState } from "../shared/protocol.ts";
import { regionHighlightCss, type GlassRegion } from "../shared/glass.ts";
import { decodePet } from "../shared/pet.ts";
import { isMainWindowUrl } from "../shared/window.ts";
import { mountOverlay } from "./overlay.ts";
import { mountPet, type PetView } from "./pet.ts";
import { createPreviewController } from "./preview-controller.ts";
import { mountStartupRail } from "./startup-rail.ts";

const isMainWindow = window === window.top && isMainWindowUrl(location.href);

if (isMainWindow) {
  const log = (message: string) => { try { ipcRenderer.send(CHANNEL_PANEL_LOG, message); } catch { /* Old runtimes may lack this channel. */ } };
  let key: string | null = null;
  // Playback is independent of stylesheet updates, including previews and other windows' edits.
  const rail = mountStartupRail(log);
  const apply = (css: string) => {
    const nextKey = css ? webFrame.insertCSS(css) : null;
    if (key) webFrame.removeInsertedCSS(key);
    key = nextKey;
  };
  const preview = createPreviewController((input) => ipcRenderer.invoke(CHANNEL_PANEL_PREVIEW, input), apply);
  // Its own sheet: never part of the preview or committed CSS, never saved or sent to other windows.
  let highlightKey: string | null = null;
  const highlight = (region: GlassRegion | null) => {
    try {
      const css = regionHighlightCss(region);
      const nextKey = css ? webFrame.insertCSS(css) : null;
      if (highlightKey) webFrame.removeInsertedCSS(highlightKey);
      highlightKey = nextKey;
    } catch (error) {
      log(`highlight: ${String(error)}`);
    }
  };
  try {
    // A payload from a newer runtime protocol (main upgraded on disk, ZCode not restarted) is
    // ignored: half-understood styling is worse than none until the next launch.
    const initial = decodeState(ipcRenderer.sendSync(CHANNEL_GET));
    if (initial) {
      preview.setBase(initial.css);
      if (initial.rail) rail.show(initial.rail);
    }
  } catch (error) {
    log(`initial CSS: ${String(error)}`);
  }
  ipcRenderer.on(CHANNEL_CSS, (_event, payload: unknown) => {
    try {
      const state = decodeState(payload);
      if (state) preview.setBase(state.css);
    } catch (error) {
      log(`updated CSS: ${String(error)}`);
    }
  });
  let overlay: ReturnType<typeof mountOverlay> | undefined;
  let requested = false;
  const mount = () => {
    try {
      overlay = mountOverlay({
        get: () => ipcRenderer.invoke(CHANNEL_PANEL_GET),
        apply: async (value) => {
          const result = await ipcRenderer.invoke(CHANNEL_PANEL_APPLY, value);
          if (value.startupAnimation !== undefined || value.enabled === false) rail.show(result?.rail);
          return result;
        },
        selectWallpaper: (id) => ipcRenderer.invoke(CHANNEL_PANEL_SELECT_WALLPAPER, id),
        pickWallpaper: () => ipcRenderer.invoke(CHANNEL_PANEL_PICK_WALLPAPER),
        saveTheme: (request) => ipcRenderer.invoke(CHANNEL_PANEL_SAVE_THEME, request),
        preview: preview.preview,
        clearPreview: preview.clear, highlight, log,
      });
      if (requested) overlay.open();
    } catch (error) { log(`mount: ${String(error)}`); }
  };
  try {
    ipcRenderer.on(CHANNEL_PANEL_OPEN, () => {
      try { if (overlay) overlay.open(); else requested = true; } catch (error) { log(String(error)); }
    });
    ipcRenderer.on(CHANNEL_PANEL_CHANGED, () => {
      try { overlay?.refresh(); } catch (error) { log(String(error)); }
    });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
    else mount();
  } catch (error) { log(`overlay wiring: ${String(error)}`); }
  // The pet only builds its DOM once it is turned on; a main process without the pet channels
  // (older runtime still running) rejects the GET and the pet simply stays away.
  try {
    let pet: ReturnType<typeof mountPet> | undefined;
    let latest: PetView | null = null;
    const show = (payload: unknown) => {
      const view = decodePet(payload);
      if (!view) return;
      latest = view;
      pet?.update(view);
    };
    ipcRenderer.on(CHANNEL_PET, (_event, payload: unknown) => { try { show(payload); } catch (error) { log(`pet: ${String(error)}`); } });
    void ipcRenderer.invoke(CHANNEL_PET_GET).then(show).catch((error) => log(`pet: ${String(error)}`));
    const mountPetLater = () => {
      try {
        pet = mountPet({ log });
        if (latest) pet.update(latest);
      } catch (error) { log(`pet mount: ${String(error)}`); }
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountPetLater, { once: true });
    else mountPetLater();
  } catch (error) { log(`pet wiring: ${String(error)}`); }
}
