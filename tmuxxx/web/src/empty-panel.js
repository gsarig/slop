// Empty panel: what an emptied Main shows over its placeholder shell's island
// (session.js reads the placeholder, frames.js keeps the island): a message,
// the New shell button and a hint pointing at the sidebar's quick links. In a
// hub tab (a placeholder with a hub line, such as the Work tab's) it shows a
// message of its own and one Start hub button, with no hint.
// Markup is the <template> in index.html, styles in app.css, words in
// strings.json, each set with textContent.
//
// It is a child of the pane area, never of a terminal's .pane element: touch
// in a .pane becomes mouse presses (touch.js) that never make a click, so the
// button would not answer a tap there. The page's mousedown handler (view.js)
// refuses it the focus, so the keyboard stays with the placeholder's terminal
// and tmux's shortcuts keep working while the panel shows.

export class EmptyPanel {
  // area: the pane area; template: the <template> holding one .empty-panel;
  // strings: emptyTitle, emptyNewShell, emptyHint, emptyHubTitle and
  // emptyStartHub.
  constructor(area, template, strings) {
    this.el = template.content.firstElementChild.cloneNode(true);
    this.strings = strings;
    this.title = this.el.querySelector('.empty-title');
    this.hint = this.el.querySelector('.empty-hint');
    this.hint.textContent = strings.emptyHint;
    this.button = this.el.querySelector('.empty-new');
    this.hub = null;
    this.onNewShell = () => {};
    this.onStartHub = () => {};
    this.button.addEventListener('click', () => (this.hub ? this.onStartHub() : this.onNewShell()));
    this.el.hidden = true;
    area.append(this.el);
  }

  // box: the island in the pane area's pixels { left, top, width, height }
  // (frames.js boxOf); z: a z-index above the placeholder's terminal and
  // below every floating pane; hub: whether the placeholder stands in a hub
  // tab.
  show(box, z, hub = false) {
    const s = this.el.style;
    s.left = `${box.left}px`;
    s.top = `${box.top}px`;
    s.width = `${box.width}px`;
    s.height = `${box.height}px`;
    s.zIndex = String(z);
    if (this.hub !== hub) {
      this.hub = hub;
      this.title.textContent = hub ? this.strings.emptyHubTitle : this.strings.emptyTitle;
      this.button.textContent = hub ? this.strings.emptyStartHub : this.strings.emptyNewShell;
      this.hint.hidden = hub;
    }
    this.el.hidden = false;
  }

  hide() {
    this.el.hidden = true;
  }
}
