// Jobs: answers the diff and merge viewers in place of the scripts the app
// runs in WSL. A job carries its whole script, so its first line tells which
// it is. The answers are recordings of those same scripts (data/*.json, made
// by build/make_data.py); this file only keeps which conflicted file is
// resolved and which is accepted.

const EXPLAIN_MS = 900;

const json = (file) => fetch(new URL(file, import.meta.url)).then((r) => r.json());
const answer = (value) => ({ out: `${JSON.stringify(value)}\n`, err: '', code: 0 });

export class Jobs {
  // explanations: { model, overall: { path: text }, files: { path: text } },
  // overall by the first file of the diff; diffs: { pane: { repo, patch } },
  // the written ones; onMerge({ left, over }): the files not yet accepted, and
  // whether the merge is committed; onCard(key): a report's card was clicked.
  constructor({ explanations, diffs, onMerge, onCard }) {
    this.explanations = explanations;
    this.diffs = diffs;
    this.onMerge = onMerge;
    this.onCard = onCard;
    this.stage = new Map(); // path -> merge.py's group
    this.over = false;
    this.changes = 0;
    this.data = Promise.all([json('./data/diff.json'), json('./data/merge.json')]).then(([diff, merge]) => {
      for (const f of merge.state.files) this.stage.set(f.path, f.group);
      return { diff, merge };
    });
  }

  async run({ interpreter, script, args, input }) {
    if (interpreter === 'bash') return this._report(args);
    const { diff, merge } = await this.data;
    if (script.startsWith('"""The diff viewer\'s one git caller')) return this._diff(diff, merge, args);
    if (script.startsWith('"""The merge viewer\'s one git caller')) return this._merge(merge, args);
    if (script.startsWith('"""The merge view\'s check')) return answer({ op: this.over ? null : 'merge', token: String(this.changes) });
    return this._explain(JSON.parse(input).prompt);
  }

  // The page viewer's job: a report's program, asked for its page or told of a
  // click.
  _report([, page, command, key]) {
    if (command === 'refresh') return answer({ page, stamp: 'demo' });
    this.onCard(key);
    return answer({ ok: true });
  }

  _diff(diff, merge, [command, pane]) {
    if (command === 'collect') return { out: this._collect(diff, merge, pane), err: '', code: 0 };
    // An explanation asks for the whole file first; the recorded ones need none.
    return answer({ v: 1, error: { key: 'git', text: 'not in the demo' } });
  }

  _collect(diff, merge, pane) {
    if (diff[pane]) return diff[pane];
    const { repo, patch } = this.diffs[pane] || {};
    if (repo) return `${JSON.stringify({ v: 1, repo, cmp: { kind: 'uncommitted', base: 'HEAD', source: 'worktree' }, notes: [], big: [] })}\n${patch}`;
    if (!this.over) return merge.diffs[this.conflicted() ? 'conflict' : 'resolved'];
    return `${merge.diffs.resolved.split('\n', 1)[0]}\n`;
  }

  async _explain(prompt) {
    await new Promise((r) => setTimeout(r, EXPLAIN_MS * (1 + Math.random())));
    const file = /^File: (.+)$/m.exec(prompt);
    const { files, overall } = this.explanations;
    const text = file ? files[file[1]] : overall[Object.keys(overall).find((path) => prompt.includes(path))];
    // About four characters to a token, for the line that adds the calls up.
    return answer({ ok: true, text, usage: { input_tokens: Math.round(prompt.length / 4), output_tokens: Math.round(text.length / 4) }, modelUsage: { [this.explanations.model]: {} } });
  }

  _merge(merge, [command, , path]) {
    if (command === 'state') {
      if (this.over) return answer({ ...merge.state, op: null, unmerged: 0 });
      const files = merge.state.files.map((f) => {
        const group = this.stage.get(f.path);
        return { ...f, group, markers: group === 'unresolved' ? f.markers : 0 };
      });
      return answer({ ...merge.state, files });
    }
    if (command === 'file') return answer((this.stage.get(path) === 'unresolved' ? merge.conflict : merge.resolved)[path]);
    if (command === 'accept' || command === 'discard') {
      this.stage.set(path, command === 'accept' ? 'resolved' : 'unresolved');
      this._changed();
    }
    return answer({ v: 1 });
  }

  _changed() {
    this.changes++;
    this.onMerge({ left: [...this.stage.values()].filter((s) => s !== 'resolved').length, over: this.over });
  }

  // What the scripted Claude does: writes the files without their markers, or
  // commits the merge.
  resolve() {
    for (const [path, group] of this.stage) if (group === 'unresolved') this.stage.set(path, 'auto');
    this._changed();
  }

  commit() {
    this.over = true;
    this._changed();
  }

  conflicted() {
    return !this.over && [...this.stage.values()].includes('unresolved');
  }

  accepted() {
    return !this.over && [...this.stage.values()].every((s) => s === 'resolved');
  }
}
