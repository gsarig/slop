export default {
  id: 'shell',
  title: 'A shell for each session',
  text: ['A button in a session\'s header opens a shell of its own, beside the session or below it and in the same folder. The shell goes wherever its session goes, and closes when the session ends.'],
  shows: 'A click in a session\'s header opens a shell beside it, a command is typed there, and a click on the shell\'s ✕ gives the session its room back.',
  wide: true,
  start: { pane: '%5' },
  play: [
    { wait: 1000 },
    { click: '.frame[data-pane="%5"] .hshell' },
    { wait: 900, expect: '.frame.shell .hclose' },
    { type: 'git status' },
    { wait: 300 },
    { key: 'Enter' },
    { wait: 1400 },
    { click: '.frame.shell .hclose' },
    { wait: 900 },
  ],
};
