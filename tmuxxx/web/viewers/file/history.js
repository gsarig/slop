// The file viewer's back and forward list, pure: the files shown while the
// panel stays open, the place in the list, and each entry's scroll position.
// A new file drops the entries ahead of the current one, as a browser does;
// the same file again adds nothing.

export class History {
  constructor() {
    this.entries = [];
    this.index = -1;
  }

  get current() {
    return this.entries[this.index] || null;
  }

  get canBack() {
    return this.index > 0;
  }

  get canForward() {
    return this.index < this.entries.length - 1;
  }

  // Adds a path after the current entry; false when it is the current one.
  push(path) {
    if (this.current && this.current.path === path) return false;
    this.entries.splice(this.index + 1);
    this.entries.push({ path, scroll: 0 });
    this.index = this.entries.length - 1;
    return true;
  }

  // Keeps the current entry's scroll position, to restore on coming back.
  saveScroll(top) {
    if (this.current) this.current.scroll = top;
  }

  // The entry one step back or forward, made current, or null.
  back() {
    if (!this.canBack) return null;
    this.index--;
    return this.current;
  }

  forward() {
    if (!this.canForward) return null;
    this.index++;
    return this.current;
  }
}
