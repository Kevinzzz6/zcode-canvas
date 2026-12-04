// The pet's speed readout: output tokens per second of a main session's current turn. Pure, no
// node or DOM imports: tested against recorded log lines and usage rows. Three inputs, all ZCode
// internals (docs/design.md §3):
//
// - ZCode's JSONL event log, the one pet-state.ts follows: when a main session's turn starts and
//   ends, when each of its model requests finishes, and when each request's first token came.
// - ZCode's usage table `model_usage` (runtime/pet-usage.ts): one row per model request, written
//   as the request finishes, with its exact output token count.
// - Which conversation each ZCode window has open, as its renderer reports it to the main process
//   (main.ts): every pet shows that conversation's speed first.
//
// Nothing is exposed while a response streams (the log redacts token counts, and the stream goes
// from ZCode's host process straight to its page), so while the turn runs the figure is an
// estimate: the pace of the turn's requests finished so far or, before the first one finishes,
// the session's recent pace. Once the turn ends all its rows are in and the figure is exact.
//
// A figure is only ever shown where it cannot be taken for another conversation's: the open one's,
// or, while ZCode has not said which that is, the only one running. Otherwise the pet just says how
// many are running ("在忙 · 2").

/** One model request, as `model_usage` records it. Times are epoch ms. */
export interface UsageRow {
  startedAt: number;
  /** First text or reasoning token; ZCode leaves it empty for a response that only calls tools. */
  firstTokenAt: number | null;
  completedAt: number | null;
  outputTokens: number;
}

/** Where the rows come from (runtime/pet-usage.ts). Throws when ZCode's database cannot be read. */
export interface UsageSource {
  /** One turn's main-session requests, finished so far. */
  turn(sessionId: string, turnId: string): UsageRow[];
  /** The session's latest finished requests; for a session without any, those of any main session. */
  recent(sessionId: string): UsageRow[];
}

/**
 * "warmup": nothing of this turn has finished yet; the value is the session's recent pace, if any.
 * "live": the pace of the turn's requests finished so far. "final": the finished turn, exact.
 */
export type TpsPhase = "warmup" | "live" | "final";
export const TPS_PHASES: readonly TpsPhase[] = ["warmup", "live", "final"];

export interface PetTps {
  /** Counts the turns followed: a new number is a new reading, the same one an update of it. */
  turn: number;
  phase: TpsPhase;
  /** Output tokens per second; null while there is nothing to go on. */
  value: number | null;
  /** Final readings only: the turn's average wait for a request's first token, in ms, when known. */
  wait?: number;
  /** No request was seen writing (see BURST_RATE): timed from their start, the figure includes waiting. */
  buffered?: boolean;
}

/** A place showing the readout: a ZCode window's pet, or the one desktop pet. */
export interface TpsViewer {
  id: string;
  /**
   * The conversation open there: a session id; null when none is (ZCode's start page); undefined
   * while ZCode has not said, as an older ZCode never does.
   */
  viewing?: string | null;
}

/** What one viewer shows. */
export interface TpsView {
  /** The figure in the bubble; null when there is none to show for certain. */
  reading: PetTps | null;
  /** With no figure shown: how many main conversations are running ("在忙 · 2"), else 0. */
  busy: number;
  /**
   * The open conversation's latest exact figure, from turns finished since the pet started, shown
   * while the pointer rests on her; null while ZCode has not said which one is open.
   */
  last: PetTps | null;
}

export const TPS_TIMING = {
  /** How long a finished turn's exact figure is shown before the readout moves on or goes away. */
  finalMs: 12_000,
  /** A turn without any event for this long is assumed over, as in pet-state.ts. */
  staleMs: 10 * 60_000,
};

type TpsTiming = typeof TPS_TIMING;

/** Less than this is too little to tell a speed from (a burst that arrived in one piece). */
const MIN_TOKENS = 8;
const MIN_MS = 250;

/** What the log adds to a turn's rows. */
export interface PaceHints {
  /** First-token times, for rows that lack their own. */
  firstTokens?: readonly number[];
}

/**
 * Faster than this from first token to completion, a request was not seen writing. Either a relay
 * buffered the response and flushed it at the end, or the model thought before its first visible
 * token without streaming the thought, and the thought's tokens count as output all the same: the
 * window covers only the tail. Measured on ZCode's usage table: models that do not think stay under
 * 340 (DeepSeek V4 Flash, 1 of 790 requests over), while 12% of Claude Opus requests appear to
 * write at 600 to 7000 tokens per second.
 */
const BURST_RATE = 600;

/**
 * Σ output tokens / Σ time from first token to completion: the speed of the writing itself, without
 * the wait for the first token or the time tools take. A row without its own first token borrows
 * one of the log's first-token times that falls within the request. Rows without a first token,
 * or not seen writing (see BURST_RATE), are left out. When that leaves nothing to time and some row
 * was left out for its speed, the turn is timed from each request's start instead, the only bound
 * left: its figure includes the wait for the first token, and `buffered` says so.
 */
export function measurePace(rows: readonly UsageRow[], hints: PaceHints = {}): { value: number | null; buffered: boolean; wait: number | null } {
  let tokens = 0, ms = 0;
  /** From each request's start, for when no row could be timed from its first token. */
  let allTokens = 0, allMs = 0;
  let waited = 0, waits = 0;
  let unseen = false;
  for (const row of rows) {
    const end = row.completedAt;
    if (end === null || !(row.outputTokens > 0) || end <= row.startedAt) continue;
    allTokens += row.outputTokens;
    allMs += end - row.startedAt;
    const first = row.firstTokenAt ?? hints.firstTokens?.find((at) => at >= row.startedAt && at <= end);
    if (first === undefined || end <= first) continue;
    if ((row.outputTokens * 1000) / (end - first) > BURST_RATE) {
      unseen = true;
      continue;
    }
    tokens += row.outputTokens;
    ms += end - first;
    if (first > row.startedAt) {
      waited += first - row.startedAt;
      waits++;
    }
  }
  const timed = (t: number, m: number) => (t >= MIN_TOKENS && m >= MIN_MS ? (t * 1000) / m : null);
  const value = timed(tokens, ms);
  if (value !== null) return { value, buffered: false, wait: waits ? waited / waits : null };
  const fromStart = unseen ? timed(allTokens, allMs) : null;
  return { value: fromStart, buffered: fromStart !== null, wait: null };
}

export function pace(rows: readonly UsageRow[], hints: PaceHints = {}): number | null {
  return measurePace(rows, hints).value;
}

interface TpsEvent {
  event: string;
  sessionId: string;
  turnId?: string;
  querySource?: string;
  /** ttft.model.first_content: when the request's first token (text, reasoning or tool) came. */
  at?: number;
}

/** Cheap prefilter, like pet-state.ts's. */
const RELEVANT = /"event":"(?:turn\.(?:started|completed|failed)|model\.request\.completed|ttft\.model\.first_content)"/;

/** Subagents report to their parent's turn; their speed is not the main session's. */
const SUBAGENT_PREFIX = "sess_subagent_";

const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export function parseTpsLine(line: string): TpsEvent | null {
  if (!RELEVANT.test(line)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  const entry = record(raw);
  const event = text(entry.event);
  const sessionId = text(entry.sessionId);
  if (!event || !sessionId || sessionId.startsWith(SUBAGENT_PREFIX)) return null;
  const context = record(entry.context);
  const at = context.at;
  return {
    event,
    sessionId,
    turnId: text(entry.turnId),
    querySource: text(context.querySource),
    at: typeof at === "number" && Number.isFinite(at) ? at : undefined,
  };
}

interface Turn {
  seq: number;
  sessionId: string;
  turnId: string;
  /** First-token times from the log, for rows that lack their own. */
  firstTokens: number[];
  /** Rows changed since they were last read. */
  dirty: boolean;
  prior: number | null | undefined;
  pace: number | null;
  /** From the last read of its rows; see PetTps. */
  wait: number | null;
  buffered: boolean;
  endedAt: number | null;
  /** Last event. */
  at: number;
}

/**
 * Follows every main session's open turn, and the finished ones while their exact figure is shown.
 * Each viewer is shown the conversation open there, if it has a turn running or just finished;
 * while ZCode has not said which that is, the one turn running, or the one that just finished.
 * Usage rows are read only for turns some viewer shows (or, for `last`, that just finished), and
 * only after the log said something changed.
 */
export function createTpsTracker(timing: TpsTiming = TPS_TIMING) {
  const turns = new Map<string, Turn>();
  /** Each session's latest exact figure, for TpsView.last; kept in memory only. */
  const lastFinals = new Map<string, PetTps>();
  let seq = 0;

  function begin(sessionId: string, turnId: string, now: number): Turn {
    const next: Turn = { seq: ++seq, sessionId, turnId, firstTokens: [], dirty: true, prior: undefined, pace: null, wait: null, buffered: false, endedAt: null, at: now };
    turns.set(sessionId, next);
    return next;
  }

  /**
   * The open turn a main-session request belongs to. One not seen starting (the readout was turned
   * on mid-turn) is followed from here; its earlier requests count too, rows are read by turn id.
   */
  function requestTurn(event: TpsEvent, now: number): Turn | null {
    if (!event.turnId || event.querySource !== "main_turn") return null;
    const turn = turns.get(event.sessionId);
    if (turn?.turnId !== event.turnId) return begin(event.sessionId, event.turnId, now);
    return turn.endedAt === null ? turn : null;
  }

  function ingest(event: TpsEvent, now: number) {
    const turn = turns.get(event.sessionId);
    switch (event.event) {
      case "turn.started":
        if (event.turnId) begin(event.sessionId, event.turnId, now);
        return;
      case "ttft.model.first_content":
      case "model.request.completed": {
        const open = requestTurn(event, now);
        if (!open) return;
        open.at = now;
        if (event.event === "model.request.completed") open.dirty = true;
        else if (event.at !== undefined) open.firstTokens.push(event.at);
        return;
      }
      case "turn.completed":
      case "turn.failed":
        if (!turn || turn.turnId !== event.turnId || turn.endedAt !== null) return;
        turn.endedAt = now;
        turn.dirty = true;
    }
  }

  function drop(turn: Turn) {
    if (turns.get(turn.sessionId) === turn) turns.delete(turn.sessionId);
  }

  /** The turn's reading, its rows read if anything changed; null for a turn stopped before writing anything. */
  function measure(turn: Turn, usage: UsageSource): PetTps | null {
    if (turn.prior === undefined && turn.endedAt === null) turn.prior = pace(usage.recent(turn.sessionId));
    if (turn.dirty) {
      const measured = measurePace(usage.turn(turn.sessionId, turn.turnId), { firstTokens: turn.firstTokens });
      turn.pace = measured.value;
      turn.wait = measured.wait;
      turn.buffered = measured.buffered;
      turn.dirty = false;
    }
    if (turn.endedAt !== null) {
      if (turn.pace === null) {
        drop(turn);
        return null;
      }
      const final: PetTps = { turn: turn.seq, phase: "final", value: turn.pace };
      // Timed from start, the turn has no wait for first tokens of its own to show.
      if (turn.buffered) final.buffered = true;
      else if (turn.wait !== null) final.wait = turn.wait;
      lastFinals.set(turn.sessionId, final);
      return final;
    }
    return turn.pace !== null
      ? { turn: turn.seq, phase: "live", value: turn.pace }
      : { turn: turn.seq, phase: "warmup", value: turn.prior ?? null };
  }

  /** Without word from ZCode: the one turn running, or else the latest that just finished. */
  function only(usage: UsageSource, running: number): PetTps | null {
    if (running > 1) return null;
    const ordered = [...turns.values()].sort((a, b) => (a.endedAt === null ? -1 : b.endedAt === null ? 1 : b.endedAt - a.endedAt));
    for (const turn of ordered) {
      const reading = measure(turn, usage);
      if (reading) return reading;
    }
    return null;
  }

  /** What each viewer shows now, by viewer id. Throws what `usage` throws; the next call tries again. */
  function readings(now: number, usage: UsageSource, viewers: readonly TpsViewer[]): Map<string, TpsView> {
    for (const turn of [...turns.values()]) {
      if (turn.endedAt === null ? now - turn.at > timing.staleMs : now - turn.endedAt >= timing.finalMs) drop(turn);
    }
    let running = 0;
    for (const turn of turns.values()) if (turn.endedAt === null) running++;
    const shown = new Map<string, TpsView>();
    for (const viewer of viewers) {
      const known = viewer.viewing !== undefined;
      const own = typeof viewer.viewing === "string" ? turns.get(viewer.viewing) : undefined;
      const reading = known ? (own ? measure(own, usage) : null) : only(usage, running);
      shown.set(viewer.id, { reading, busy: reading ? 0 : running, last: null });
    }
    // Finished turns no viewer shows still get their exact figure, for `last`; a failed read only
    // leaves it out. Not needed, and not read, while no viewer knows which conversation is open.
    if (viewers.some((viewer) => typeof viewer.viewing === "string")) {
      for (const turn of [...turns.values()]) {
        if (turn.endedAt === null) continue;
        try {
          measure(turn, usage);
        } catch {
          // No figure for it then.
        }
      }
    }
    for (const viewer of viewers) {
      if (typeof viewer.viewing === "string") shown.get(viewer.id)!.last = lastFinals.get(viewer.viewing) ?? null;
    }
    return shown;
  }

  return { ingest, readings };
}

/** Readings that would look the same; the value only to the tenth the bubble shows. */
export function sameTps(a: PetTps | null, b: PetTps | null): boolean {
  if (!a || !b) return a === b;
  const tenth = (value: number | null) => (value === null ? null : Math.round(value * 10));
  const hundred = (wait: number | undefined) => (wait === undefined ? null : Math.round(wait / 100));
  return a.turn === b.turn && a.phase === b.phase && tenth(a.value) === tenth(b.value)
    && hundred(a.wait) === hundred(b.wait) && !!a.buffered === !!b.buffered;
}

/** Views that would look the same. */
export function sameView(a: TpsView | null, b: TpsView | null): boolean {
  if (!a || !b) return a === b;
  return sameTps(a.reading, b.reading) && a.busy === b.busy && sameTps(a.last, b.last);
}

/** Null unless it is a reading this version would send; checked by the pages. */
export function decodeTps(raw: unknown): PetTps | null {
  const { turn, phase, value, wait, buffered } = record(raw) as Partial<PetTps>;
  if (typeof turn !== "number" || !Number.isFinite(turn) || !TPS_PHASES.includes(phase as TpsPhase)) return null;
  if (value !== null && !(typeof value === "number" && Number.isFinite(value) && value >= 0)) return null;
  const reading: PetTps = { turn, phase: phase as TpsPhase, value };
  if (buffered === true) reading.buffered = true;
  else if (typeof wait === "number" && Number.isFinite(wait) && wait >= 0 && wait < 3_600_000) reading.wait = wait;
  return reading;
}

/** Null unless it is a view this version would send. */
export function decodeView(raw: unknown): TpsView | null {
  if (!raw || typeof raw !== "object") return null;
  const { reading, busy, last } = record(raw);
  const count = typeof busy === "number" && Number.isInteger(busy) && busy > 0 && busy < 1000 ? busy : 0;
  return { reading: decodeTps(reading), busy: count, last: decodeTps(last) };
}
