import {
  dashboardFetch,
  notifyDashboardAuthInvalid,
  type CharonSignal,
  type CharonSignalsResponse,
} from "./dashboardClient";

const MAX_FRAME_BYTES = 2 * 1024 * 1024;
const READ_TIMEOUT_MS = 30_000;
const MIN_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 15_000;

export type ParsedSseEvent = {
  event: string;
  data: string;
  id?: string;
};

export class SignalStreamError extends Error {
  readonly code: "http" | "protocol" | "timeout" | "closed";

  constructor(message: string, code: SignalStreamError["code"] = "protocol") {
    super(message);
    this.name = "SignalStreamError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseSignalSnapshot(value: unknown): CharonSignalsResponse | null {
  if (!isRecord(value) || value.ok !== true || !isRecord(value.data)) return null;
  const data = value.data;
  if (!Array.isArray(data.signals) || typeof data.total !== "number") return null;
  if (!data.signals.every((signal) => isRecord(signal))) return null;
  return data as unknown as CharonSignalsResponse;
}

export class SseParser {
  private buffer = "";
  private frame = { event: "", data: [] as string[], id: undefined as string | undefined };
  private frameBytes = 0;
  private readonly decoder = new TextDecoder();
  private readonly encoder = new TextEncoder();

  constructor(private readonly onEvent: (event: ParsedSseEvent) => void, private readonly maxBytes = MAX_FRAME_BYTES) {}

  push(chunk: Uint8Array | string) {
    this.buffer += typeof chunk === "string" ? chunk : this.decoder.decode(chunk, { stream: true });
    this.consumeLines(false);
    this.assertSize();
  }

  finish() {
    this.buffer += this.decoder.decode();
    this.consumeLines(true);
    this.assertSize();
    this.dispatch();
  }

  private assertSize() {
    if (this.frameBytes + this.encoder.encode(this.buffer).byteLength > this.maxBytes) {
      throw new SignalStreamError("Signal stream frame terlalu besar.", "protocol");
    }
  }

  private consumeLines(flush: boolean) {
    while (true) {
      const newline = this.buffer.indexOf("\n");
      if (newline < 0) break;
      let line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      this.consumeLine(line);
    }
    if (flush && this.buffer) {
      const line = this.buffer.endsWith("\r") ? this.buffer.slice(0, -1) : this.buffer;
      this.buffer = "";
      this.consumeLine(line);
    }
  }

  private consumeLine(line: string) {
    this.frameBytes += this.encoder.encode(line).byteLength + 1;
    if (this.frameBytes > this.maxBytes) {
      throw new SignalStreamError("Signal stream frame terlalu besar.", "protocol");
    }
    if (!line) {
      this.dispatch();
      return;
    }
    if (line.startsWith(":")) return;
    const separator = line.indexOf(":");
    const field = separator < 0 ? line : line.slice(0, separator);
    let value = separator < 0 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") this.frame.event = value;
    else if (field === "data") this.frame.data.push(value);
    else if (field === "id" && !value.includes("\0")) this.frame.id = value;
  }

  private dispatch() {
    if (!this.frame.data.length) {
      this.frame = { event: "", data: [], id: undefined };
      this.frameBytes = 0;
      return;
    }
    this.onEvent({
      event: this.frame.event || "message",
      data: this.frame.data.join("\n"),
      ...(this.frame.id == null ? {} : { id: this.frame.id }),
    });
    this.frame = { event: "", data: [], id: undefined };
    this.frameBytes = 0;
  }
}

function abortError(signal: AbortSignal) {
  return signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError");
}

async function readWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (signal.aborted) throw abortError(signal);
  let timeout: number | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<ReadableStreamReadResult<Uint8Array>>((_, reject) => {
        timeout = window.setTimeout(() => reject(new SignalStreamError("Signal stream timeout.", "timeout")), READ_TIMEOUT_MS);
        onAbort = () => reject(abortError(signal));
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } finally {
    if (timeout != null) window.clearTimeout(timeout);
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

type SignalStreamAttempt = {
  response: Response;
  signal: AbortSignal;
  close: () => Promise<void>;
};

async function fetchWithHeaderTimeout(path: string, externalSignal: AbortSignal): Promise<SignalStreamAttempt> {
  const attemptController = new AbortController();
  const abortAttempt = () => attemptController.abort(abortError(externalSignal));
  let timer: number | undefined;
  let response: Response | null = null;
  let closed = false;
  externalSignal.addEventListener("abort", abortAttempt, { once: true });
  try {
    timer = window.setTimeout(() => {
      attemptController.abort(new SignalStreamError("Signal stream connection timeout.", "timeout"));
    }, READ_TIMEOUT_MS);
    response = await dashboardFetch(path, {
      cache: "no-store",
      headers: { accept: "text/event-stream" },
      signal: attemptController.signal,
    });
    const streamResponse = response;
    return {
      response: streamResponse,
      signal: attemptController.signal,
      close: async () => {
        if (closed) return;
        closed = true;
        externalSignal.removeEventListener("abort", abortAttempt);
        attemptController.abort();
        await streamResponse.body?.cancel().catch(() => undefined);
      },
    };
  } catch (error) {
    externalSignal.removeEventListener("abort", abortAttempt);
    throw error;
  } finally {
    if (timer != null) window.clearTimeout(timer);
    if (!response) externalSignal.removeEventListener("abort", abortAttempt);
  }
}

async function consumeResponse(response: Response, signal: AbortSignal, onSnapshot: (snapshot: CharonSignalsResponse) => void) {
  if (!response.body) throw new SignalStreamError("Signal stream tidak memiliki body.", "protocol");
  const reader = response.body.getReader();
  const parser = new SseParser((event) => {
    if (event.event !== "signals" || !event.data.trim()) return;
    let payload: unknown;
    try {
      payload = JSON.parse(event.data);
    } catch {
      throw new SignalStreamError("Data Signal stream tidak valid.", "protocol");
    }
    const snapshot = parseSignalSnapshot(payload);
    if (!snapshot) throw new SignalStreamError("Format data Signal stream tidak valid.", "protocol");
    onSnapshot(snapshot);
  });

  try {
    while (true) {
      const chunk = await readWithTimeout(reader, signal);
      if (chunk.done) break;
      if (chunk.value) parser.push(chunk.value);
    }
    parser.finish();
    throw new SignalStreamError("Signal stream terputus.", "closed");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function reconnectDelay(attempt: number) {
  const base = Math.min(MAX_RECONNECT_MS, MIN_RECONNECT_MS * 2 ** Math.min(attempt, 4));
  return Math.round(base * (0.85 + Math.random() * 0.3));
}

function waitForReconnect(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError(signal));
      return;
    }
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(abortError(signal));
    };
    const onTimer = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      resolve();
    };
    const timer = window.setTimeout(onTimer, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export type SignalStreamOptions = {
  signal: AbortSignal;
  onSnapshot: (snapshot: CharonSignalsResponse) => void;
  onError?: (error: unknown) => void;
};

export function startSignalStream({ signal, onSnapshot, onError }: SignalStreamOptions) {
  let stopped = false;
  let attempt = 0;
  const runController = new AbortController();
  const forwardAbort = () => runController.abort(abortError(signal));
  if (signal.aborted) runController.abort(abortError(signal));
  else signal.addEventListener("abort", forwardAbort, { once: true });
  const runSignal = runController.signal;

  const run = async () => {
    while (!stopped && !runSignal.aborted) {
      let streamAttempt: SignalStreamAttempt | null = null;
      try {
        streamAttempt = await fetchWithHeaderTimeout("/api/charon/signals/stream", runSignal);
        const { response } = streamAttempt;
        if (response.status === 401) {
          notifyDashboardAuthInvalid();
          return;
        }
        if (!response.ok) throw new SignalStreamError(`Signal stream HTTP ${response.status}.`, "http");
        const contentType = response.headers.get("content-type") || "";
        if (!contentType.toLowerCase().includes("text/event-stream")) {
          throw new SignalStreamError("Signal stream content type tidak valid.", "protocol");
        }
        await consumeResponse(response, streamAttempt.signal, (snapshot) => {
          attempt = 0;
          onSnapshot(snapshot);
        });
      } catch (error) {
        if (stopped || runSignal.aborted) return;
        // Release failed HTTP bodies before sleeping for reconnect.
        if (streamAttempt) await streamAttempt.close().catch(() => undefined);
        onError?.(error);
        try {
          await waitForReconnect(reconnectDelay(attempt), runSignal);
        } catch {
          return;
        }
        attempt += 1;
      } finally {
        await streamAttempt?.close();
      }
    }
  };

  void run().finally(() => {
    signal.removeEventListener("abort", forwardAbort);
  });
  return () => {
    stopped = true;
    runController.abort(new DOMException("Signal stream stopped", "AbortError"));
  };
}

export type { CharonSignal };
