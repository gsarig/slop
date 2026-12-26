export default {
  id: 'empty',
  title: 'An empty tab',
  text: ['When the last pane of the main tab closes, you get a button for a new shell instead of a surprise prompt. Work and Home get one that starts their session again.'],
  shows: 'A tab with no panes shows one button. A click on it opens a shell, where a command is typed.',
  wide: true,
  start: { tabs: { '@9': ['%9'] }, tab: '@9' },
  play: [
    { wait: 1200 },
    { click: '.empty-new' },
    { wait: 800 },
    { type: 'ls' },
    { wait: 300 },
    { key: 'Enter' },
    { wait: 1200, expect: '.sb-row.shellrow', text: 'demo' },
  ],
};
