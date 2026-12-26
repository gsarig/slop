// Explanations: one Claude call per file, then one for the whole change,
// with no DOM. The calls are injected (viewer.js runs them as jobs
// through claude.py), so the tests drive this with stand-ins.
//
// What it holds: the skip list (classify.js); the prompts
// (prompts.json) and their layout; a file's diff text rebuilt from its
// parsed blocks and cut at 20,000 bytes on a line, with the "partial" badge;
// the file's whole text as context only when it is under 20,000 bytes, read
// from the same revision as the diff, and never for a deleted file or a cut
// diff; 4 calls at a time; one retry, 1.5 s later, after a timeout or an
// error that reads as passing (overloaded, rate limits, 5xx, network); and
// the breaker: 3 failures among the last 5 calls, or 5 minutes since the
// first, stops the rest, which are marked aborted. The 240-character cap the
// prompt asks for is applied here too, cut at a word.
//
// Answers are kept for the panel's life, keyed by a file's path and its
// diff text as the page received it: after a refresh, a file whose key is
// unchanged keeps its answer, a changed or new file goes back to "Not
// explained yet", and Explain sends only those. A call in flight when the
// refresh lands keeps its answer only if its file's key is still there;
// queued calls are dropped. The overall summary is kept only while the set
// of files and every key are unchanged.

import { classify } from './classify.js';

export const CONCURRENCY = 4;
export const RETRY_BACKOFF_MS = 1500;
export const BREAKER_WINDOW = 5;
export const BREAKER_FAILURES = 3;
export const BREAKER_MS = 5 * 60 * 1000;
export const MAX_FILE_BYTES = 20000;
export const MAX_TEXT = 240;
// Over this many files to send, Explain asks first.
export const ASK_OVER = 20;
const TRANSIENT = /overloaded|rate.?limit|too many requests|\b5\d\d\b|\b429\b|econnreset|etimedout|enotfound|socket hang up/i;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// A words.json or prompts.json template with its {name} fields filled.
export function fill(template, values = {}) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (values[k] === undefined ? m : String(values[k])));
}

export function fileStatus(file) {
  if (file.isNew) return 'added';
  if (file.isDeleted) return 'deleted';
  if (file.isRename) return 'renamed';
  return 'modified';
}

// A file's path: the new one, or the old one for a deleted file.
export function pathOf(file) {
  return file.newName && file.newName !== '/dev/null' ? file.newName : file.oldName;
}

export const byteLength = (text) => encoder.encode(text).length;

// The first maxBytes of text, cut back to its last whole line.
export function headSlice(text, maxBytes = MAX_FILE_BYTES) {
  const bytes = encoder.encode(text);
  if (bytes.length <= maxBytes) return { text, truncated: false };
  let slice = decoder.decode(bytes.slice(0, maxBytes));
  const nl = slice.lastIndexOf('\n');
  if (nl > 0) slice = slice.slice(0, nl);
  return { text: slice, truncated: true };
}

// A file's diff as text, from diff2html's parsed blocks.
export function buildDiffText(file) {
  const lines = [];
  for (const block of file.blocks || []) {
    lines.push(block.header);
    for (const line of block.lines || []) lines.push(line.content);
  }
  return lines.join('\n');
}

export function buildPrompt(prompts, { path, status, diffText, fullContent, partial }) {
  const p = prompts.file;
  const parts = [fill(p.file, { path }), fill(p.status, { status }), ''];
  if (fullContent !== null && fullContent !== undefined) {
    parts.push(p.fullContent, '```', fullContent, '```', '');
  }
  parts.push(partial ? p.diffPartial : p.diff, '```', diffText, '```', '', p.ask);
  return parts.join('\n');
}

export function overallPrompt(prompts, files, entries) {
  const p = prompts.overall;
  const lines = files.map((file, i) => {
    const status = fileStatus(file);
    const e = entries[i];
    const summary = e && e.kind === 'explained' ? e.text : fill(p.noSummary, { status });
    return fill(p.line, { path: pathOf(file), status, summary });
  });
  return [fill(p.intro, { count: files.length }), '', ...lines, '', p.ask].join('\n');
}

// The cap the prompt asks for, cut at the last word boundary before it.
export function cutText(text, max = MAX_TEXT) {
  const t = String(text).trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max - 1);
  const space = head.search(/\s\S*$/);
  return `${(space > 0 ? head.slice(0, space) : head).trimEnd()}…`;
}

// The calls line's figures, from the successful calls' own reports: input
// counts cache writes and reads too, and models are the names the backend
// answered with (modelUsage's keys), which show whose backend served them.
export function summarizeUsage(results) {
  let inputTokens = 0;
  let outputTokens = 0;
  let costUsd = 0;
  let calls = 0;
  const models = [];
  for (const r of results) {
    if (!r || !r.ok) continue;
    const u = r.usage || {};
    inputTokens += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    outputTokens += u.output_tokens || 0;
    if (typeof r.costUsd === 'number') costUsd += r.costUsd;
    for (const m of Object.keys(r.modelUsage || {})) if (!models.includes(m)) models.push(m);
    calls += 1;
  }
  return calls ? { inputTokens, outputTokens, costUsd, calls, models } : null;
}

export function isRetryable(result) {
  if (result.timeout) return true;
  return TRANSIENT.test(result.error || '');
}

export class Explainer {
  // prompts: prompts.json; words: words.json; call(system, prompt) and
  // content(file) return promises (a call's result is claude.py's JSON;
  // content's is the file's text or null); onEntry(index, entry) and
  // onState() report changes.
  constructor({ prompts, words, call, content, sleep, now, onEntry, onState }) {
    this.prompts = prompts;
    this.words = words;
    this.call = call;
    this.content = content;
    this.sleep = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = now || (() => Date.now());
    this.onEntry = onEntry || (() => {});
    this.onState = onState || (() => {});
    this.answers = new Map();
    this.inFlight = new Set();
    this.files = [];
    this.keys = [];
    this.entries = [];
    this.gen = 0;
    this.running = null;
    this.asking = 0;
    this.message = null;
    this.summary = null;      // { signature, text }
    this.usage = null;
  }

  get system() {
    return this.prompts.explainSystem.join('\n');
  }

  // A new draw's files; cut(i) tells a file whose diff did not load.
  // Returns each file's entry for its box: null for "Not explained yet".
  setFiles(files, cut = () => false) {
    this.gen++;
    this.asking = 0;
    this.files = files;
    this.keys = files.map((f) => `${pathOf(f)}\0${buildDiffText(f)}`);
    const w = this.words.explanation;
    this.skips = files.map((f, i) => (cut(i) ? w.notLoaded : (classify(f) ? fill(w.skipped, { reason: classify(f) }) : null)));
    this.entries = files.map((f, i) => this._entryFor(i));
    if (this.summary && this.summary.signature !== this._signature()) this.summary = null;
    this.onState();
    return this.entries.slice();
  }

  _signature() {
    return this.keys.join('\n\u0001');
  }

  _entryFor(i) {
    if (this.skips[i]) return { kind: 'skipped', text: this.skips[i] };
    const a = this.answers.get(this.keys[i]);
    if (a) return { kind: 'explained', text: a.text, partial: a.partial };
    if (this.inFlight.has(this.keys[i])) return { kind: 'explaining', text: this.words.explanation.explaining };
    return null;
  }

  // A file that came cut, now loaded whole (Load diff): its key and box
  // follow its new diff.
  replaceFile(index, file) {
    if (!this.files[index]) return;
    this.files[index] = file;
    this.keys[index] = `${pathOf(file)}\0${buildDiffText(file)}`;
    const reason = classify(file);
    this.skips[index] = reason ? fill(this.words.explanation.skipped, { reason }) : null;
    this.entries[index] = this._entryFor(index);
    this.onEntry(index, this.entries[index]);
    if (this.summary && this.summary.signature !== this._signature()) this.summary = null;
    this.onState();
  }

  // The files Explain would send: not skipped, without an answer, not in
  // flight.
  pending() {
    return this.files.map((_, i) => i).filter((i) => this.entries[i] === null);
  }

  state() {
    const r = this.running;
    return {
      running: !!r,
      done: r ? r.done : 0,
      total: r ? r.total : 0,
      asking: this.asking,
      message: this.message,
      pending: this.pending().length,
      overall: this.summary ? this.summary.text : null,
      usage: this.usage,
    };
  }

  // Explain pressed: asks first when over ASK_OVER files would be sent.
  request() {
    if (this.running) return;
    const n = this.pending().length;
    if (!n) return;
    if (n > ASK_OVER) {
      this.asking = n;
      this.onState();
      return;
    }
    this.run();
  }

  confirm() {
    if (!this.asking) return;
    this.asking = 0;
    this.run();
  }

  cancel() {
    this.asking = 0;
    this.onState();
  }

  _set(key, entry) {
    const i = this.keys.indexOf(key);
    if (i < 0) return;
    this.entries[i] = entry;
    this.onEntry(i, entry);
  }

  async _call(system, prompt) {
    try {
      const r = await this.call(system, prompt);
      return r && typeof r === 'object' ? r : { ok: false, error: 'no answer' };
    } catch (err) {
      const message = (err && err.message) || String(err);
      return { ok: false, error: message, timeout: message === 'timeout' };
    }
  }

  async _withRetry(system, prompt) {
    let r = await this._call(system, prompt);
    if (!r.ok && !r.noSession && isRetryable(r)) {
      await this.sleep(RETRY_BACKOFF_MS);
      r = await this._call(system, prompt);
    }
    return r;
  }

  async _context(file, truncated) {
    if (truncated || file.isDeleted) return null;
    try {
      const text = await this.content(file);
      return typeof text === 'string' && byteLength(text) < MAX_FILE_BYTES ? text : null;
    } catch {
      return null;
    }
  }

  // Sends every pending file, 4 at a time, then the overall call.
  async run() {
    if (this.running) return;
    const gen = this.gen;
    const queue = this.pending().map((i) => ({ file: this.files[i], key: this.keys[i] }));
    const r = { total: queue.length, done: 0, next: 0, recent: [], failed: 0, tripped: false, noSession: false, start: this.now(), results: [] };
    this.running = r;
    this.message = null;
    this.onState();
    const outcome = (ok) => {
      r.recent.push(ok);
      if (r.recent.length > BREAKER_WINDOW) r.recent.shift();
      if (r.recent.filter((x) => !x).length >= BREAKER_FAILURES || this.now() - r.start > BREAKER_MS) r.tripped = true;
    };
    const worker = async () => {
      for (;;) {
        if (r.tripped || r.noSession || gen !== this.gen) return;
        const job = queue[r.next++];
        if (!job) return;
        const { file, key } = job;
        this.inFlight.add(key);
        this._set(key, { kind: 'explaining', text: this.words.explanation.explaining });
        let entry;
        try {
          const { text: diffText, truncated } = headSlice(buildDiffText(file));
          const fullContent = await this._context(file, truncated);
          const prompt = buildPrompt(this.prompts, { path: pathOf(file), status: fileStatus(file), diffText, fullContent, partial: truncated });
          const res = await this._withRetry(this.system, prompt);
          if (res.noSession) {
            r.noSession = true;
            entry = null;
          } else if (res.ok) {
            r.results.push(res);
            entry = { kind: 'explained', text: cutText(res.text || ''), partial: truncated };
            // An answer for a file the refresh changed or removed is dropped.
            if (this.keys.includes(key)) this.answers.set(key, { text: entry.text, partial: truncated });
            outcome(true);
          } else {
            r.failed += 1;
            entry = { kind: 'unavailable', text: this.words.explanation.unavailable };
            outcome(false);
          }
        } catch {
          r.failed += 1;
          entry = { kind: 'unavailable', text: this.words.explanation.unavailable };
          outcome(false);
        }
        this.inFlight.delete(key);
        r.done += 1;
        this._set(key, entry);
        this.onState();
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    if (r.noSession) {
      this.message = this.words.noClaude;
      for (const job of queue) if (!this.inFlight.has(job.key) && !this.answers.has(job.key)) this._set(job.key, null);
    } else if (gen === this.gen) {
      for (const job of queue.slice(r.next)) this._set(job.key, { kind: 'aborted', text: fill(this.words.explanation.aborted, { failed: r.failed }) });
      const overall = await this._withRetry(this.prompts.overallSystem.join('\n'), overallPrompt(this.prompts, this.files, this.entries));
      if (overall.ok && gen === this.gen) {
        r.results.push(overall);
        this.summary = { signature: this._signature(), text: String(overall.text || '').trim() };
      }
    }
    this.usage = summarizeUsage(r.results);
    this.running = null;
    this.onState();
  }
}
