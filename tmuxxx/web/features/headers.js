export default {
  id: 'headers',
  title: 'Pane headers',
  text: ['A session\'s header shows its folder, branch, site, notes and ticket, and each one is a click away. When there\'s no room, the rest hides behind three dots.'],
  shows: 'A pane gets narrower, the items of its header fold behind three dots, and a click on the dots lists them.',
  crop: '.frame[data-pane="%6"]',
  start: { pane: '%6' },
  play: [
    { wait: 700 },
    { drag: '#panes > .divider.vertical', by: [-520, 0] },
    { wait: 700 },
    { click: '.frame[data-pane="%6"] .more' },
    { wait: 1800, expect: '.menu-item', text: 'Merge conflicts' },
    { key: 'Escape' },
    { drag: '#panes > .divider.vertical', by: [520, 0] },
    { wait: 700 },
  ],
};
