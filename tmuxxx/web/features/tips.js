export default {
  id: 'tips',
  title: 'Tips',
  text: [
    'A few commands and shortcuts are always in view at the bottom of the sidebar, and they change with where you are and what\'s going on.',
    'A shell gets different ones from a Claude session, and they change again for a merge conflict, a session that\'s been idle for a while or a Friday afternoon. Click one to see what it does.',
  ],
  shows: 'The tips of an idle session change when a shell with a merge conflict is picked, and a click on one shows its explanation.',
  crop: '.sidebar',
  start: { pane: '%6', low: true },
  play: [
    { wait: 800, expect: '.sb-hints', text: '/clear' },
    { click: '.sb-hint:nth-of-type(2)' },
    { wait: 1800, expect: '.sb-hint-explain', text: 'has cost' },
    { click: '.sb-row', text: 'obsidian-sentinel' },
    { wait: 1500, expect: '.sb-hints', text: 'git mergetool' },
    { click: '.sb-hint:nth-of-type(2)' },
    { wait: 1800, expect: '.sb-hint-explain', text: 'copied image' },
  ],
};
