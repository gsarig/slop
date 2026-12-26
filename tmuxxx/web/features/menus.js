export default {
  id: 'menus',
  title: 'tmux\'s own menus',
  text: ['Right-click a pane or a tab and you get tmux\'s menu. It comes from your own tmux setup, so there\'s nothing to set up twice.'],
  shows: 'A right-click on a pane opens a menu. Zoom makes the pane fill the tab, and Unzoom brings the other pane back.',
  wide: true,
  start: { pane: '%7' },
  play: [
    { wait: 700 },
    { rightClick: '.pane[data-pane="%7"]' },
    { wait: 800 },
    { click: '.menu-item', text: 'Zoom' },
    { wait: 1400 },
    { rightClick: '.pane[data-pane="%7"]' },
    { wait: 800 },
    { click: '.menu-item', text: 'Unzoom' },
    { wait: 1200, expect: '.frame[data-pane="%6"]' },
  ],
};
