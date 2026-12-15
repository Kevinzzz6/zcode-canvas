// The channel names and payload format shared by the Canvas main-process runtime and its session
// preload. The runtime is loaded from ~/.zcode-canvas once, when ZCode starts, while the preload is
// re-read from disk for every page: after `zcode-canvas apply` upgrades the runtime on disk, a
// running ZCode briefly mixes the old main with the new preload. The payload therefore carries a
// version, decoders accept one version back (and the pre-versioning bare string), and anything
// newer is ignored rather than misinterpreted — styling then resumes on the next ZCode start.

export const CHANNEL_GET = "zcode-canvas:get";
export const CHANNEL_CSS = "zcode-canvas:css";
export const CHANNEL_PANEL_GET = "zcode-canvas:panel-get";
export const CHANNEL_PANEL_APPLY = "zcode-canvas:panel-apply";
export const CHANNEL_PANEL_PREVIEW = "zcode-canvas:panel-preview";
export const CHANNEL_PANEL_PICK_WALLPAPER = "zcode-canvas:panel-pick-wallpaper";
export const CHANNEL_PANEL_SELECT_WALLPAPER = "zcode-canvas:panel-select-wallpaper";
export const CHANNEL_PANEL_SAVE_THEME = "zcode-canvas:panel-save-theme";
export const CHANNEL_PANEL_OPEN = "zcode-canvas:panel-open";
export const CHANNEL_PANEL_CHANGED = "zcode-canvas:panel-changed";
export const CHANNEL_PANEL_LOG = "zcode-canvas:panel-log";
/** The desktop pet: GET answers the current payload (shared/pet.ts), PET pushes every change. */
export const CHANNEL_PET_GET = "zcode-canvas:pet-get";
export const CHANNEL_PET = "zcode-canvas:pet";
/**
 * Only between the main process and the desktop-mode pet page (runtime/pet-desktop-*.ts), accepted
 * from that page's own webContents and nowhere else. POINTER reports what is under the cursor,
 * PROBE asks the page to check one point when no move told it, DRAG moves the window, FACING tells
 * the page which way to look, HOVER that the cursor rests on her, LOG carries its errors.
 */
export const CHANNEL_PET_POINTER = "zcode-canvas:pet-pointer";
export const CHANNEL_PET_PROBE = "zcode-canvas:pet-probe";
export const CHANNEL_PET_DRAG = "zcode-canvas:pet-drag";
export const CHANNEL_PET_FACING = "zcode-canvas:pet-facing";
export const CHANNEL_PET_HOVER = "zcode-canvas:pet-hover";
export const CHANNEL_PET_LOG = "zcode-canvas:pet-log";

/**
 * Not a Canvas channel: ZCode's own notification that its shortcut recorder armed/disarmed
 * (desktopMainIpcPlatform.ts). The runtime observes it so the panel shortcut stands down while a
 * recording is in progress — otherwise the user could never bind this combination in ZCode.
 */
export const ZCODE_SET_SHORTCUT_RECORDING = "zcode:set-shortcut-recording-active";

/**
 * Not a Canvas channel: ZCode's renderer asks its main process for a system notification here,
 * among others when a question or approval card appears (packages/shared channels.ts
 * `ShowTaskNotification`). The pet reads it as "waiting for the user" (shared/pet-state.ts).
 */
export const ZCODE_SHOW_TASK_NOTIFICATION = "zcode:show-task-notification";

/**
 * Not a Canvas channel: each ZCode window's renderer tells its main process which conversation it
 * has open whenever that changes (packages/shared channels.ts `SyncActiveTaskSession`), a session id
 * or null. The pet's speed readout follows it (runtime/main.ts).
 */
export const ZCODE_SYNC_ACTIVE_TASK_SESSION = "zcode:sync-active-task-session";

export const PROTOCOL_VERSION = 1;

/** Sent only on initial GET or to the window explicitly previewing the rail. */
export interface RailAppearance {
  accent: string;
  background: string;
  logo: string | null;
}

export interface CanvasStatePayload {
  v: number;
  css: string;
  rail?: RailAppearance;
}

export function encodeState(css: string, rail?: RailAppearance): CanvasStatePayload {
  return { v: PROTOCOL_VERSION, css, ...(rail && { rail }) };
}

/** A legacy main can supply just CSS. Ignore an incompatible (newer) protocol. */
export function decodeState(payload: unknown): CanvasStatePayload | null {
  if (typeof payload === "string") return encodeState(payload);
  if (typeof payload !== "object" || payload === null) return null;
  const { v, css, rail } = payload as Partial<CanvasStatePayload>;
  if (v !== PROTOCOL_VERSION || typeof css !== "string") return null;
  return encodeState(css, rail);
}
