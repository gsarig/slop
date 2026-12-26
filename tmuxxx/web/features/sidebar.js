export default {
  id: 'sidebar',
  title: 'The sidebar',
  text: [
    'Every session in every tab, in one list. You see which ones are working, which are done and which are waiting for you, and how full their context is.',
    'Click a session to go to it. Each account has its own card, with its limits and when they reset.',
  ],
  shows: 'The sidebar lists the sessions of three accounts, the shells and one alert. Two sessions that were waiting for an answer get it, start working and then turn to done.',
  crop: '.sidebar',
  start: { pane: '%1' },
  play: [
    { wait: 700 },
    { click: '.sb-row', text: 'refund policy' },
    { wait: 1000 },
    { key: 'Enter' },
    // Gone before the answer comes, or it would not count as unread.
    { wait: 250 },
    { click: '.sb-row', text: 'off switch' },
    { wait: 900 },
    { key: '1' },
    { wait: 250 },
    { click: '.sb-row', text: 'fullscreen button' },
    // Finished. On a slow computer the answer can come before the visitor has
    // left, and the session is then idle, as one already read.
    { wait: 3500, expect: '.sb-row:is(.st-done, .st-idle)', text: 'refund policy' },
    { expect: '.sb-row:is(.st-done, .st-idle)', text: 'off switch' },
  ],
};
