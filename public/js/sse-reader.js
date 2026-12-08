/**
 * Reads a Server-Sent Events stream with fetch instead of EventSource, so comments
 * (the service's `: connected`, `: ping` and `: empty`) are visible too. Reconnects when a
 * stream ends, as EventSource does, until stopped.
 *
 * Events (CustomEvent detail):
 *  - open    { stream }               a stream started (stream counts from 1)
 *  - message { id, data, chunk }      an event; chunk numbers the network read it came in
 *  - comment { text }
 *  - close   { stream }               the stream ended; a reconnect follows
 *  - failure { status?, error? }      couldn't connect; retried after a pause
 */
export class SseReader extends EventTarget {
  #fetch;
  #url;
  #retryMs = 1000;
  #failureMs;
  #controller = null;
  #stream = 0;
  #chunk = 0;

  /**
   * @param {typeof fetch} fetchFn
   * @param {string} url
   * @param {number} failureMs wait after a failed connect
   */
  constructor(fetchFn, url, failureMs) {
    super();
    this.#fetch = fetchFn;
    this.#url = url;
    this.#failureMs = failureMs;
  }

  start() {
    if (this.#controller) return;
    this.#controller = new AbortController();
    this.#loop(this.#controller.signal);
  }

  stop() {
    this.#controller?.abort();
    this.#controller = null;
  }

  async #loop(signal) {
    while (!signal.aborted) {
      let failed = false;
      try {
        const res = await this.#fetch(this.#url, { signal, headers: { Accept: "text/event-stream" } });
        if (!res.ok || !res.body) {
          const body = await res.json().catch(() => ({}));
          this.#emit("failure", { status: res.status, error: body.error ?? `HTTP ${res.status}` });
          failed = true;
        } else {
          const stream = ++this.#stream;
          this.#emit("open", { stream });
          await this.#read(res.body, signal);
          if (!signal.aborted) this.#emit("close", { stream });
        }
      } catch (err) {
        if (signal.aborted) return;
        this.#emit("failure", { error: String(err?.message ?? err) });
        failed = true;
      }
      // The retry hint arrives inside the stream, so read it only now.
      await this.#sleep(failed ? this.#failureMs : this.#retryMs, signal);
    }
  }

  async #read(body, signal) {
    const reader = body.pipeThrough(new TextDecoderStream()).getReader();
    signal.addEventListener("abort", () => reader.cancel().catch(() => {}), { once: true });
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }));
      if (done) return;
      this.#chunk++;
      buffer += value.replace(/\r\n?/g, "\n");
      let end;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        this.#block(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
      }
    }
  }

  #block(block) {
    let id = "";
    const data = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) {
        this.#emit("comment", { text: line.slice(1).trim() });
        continue;
      }
      const colon = line.indexOf(":");
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "id") id = value;
      else if (field === "data") data.push(value);
      else if (field === "retry" && /^\d+$/.test(value)) this.#retryMs = Number(value);
    }
    if (data.length) this.#emit("message", { id, data: data.join("\n"), chunk: this.#chunk });
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  #sleep(ms, signal) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
    });
  }
}
