export default {
  id: 'floating',
  title: 'A floating shell',
  text: ['One button opens a shell on top of whatever you\'re doing, for a quick command. Move it, resize it, and press the button again to bring it back to the front.'],
  shows: 'A command is typed in a shell that floats over a session, and then the shell is dragged to another spot.',
  wide: true,
  start: { pane: '%5', float: true },
  play: [
    { wait: 800 },
    { type: 'ls' },
    { wait: 300 },
    { key: 'Enter' },
    { wait: 700 },
    { drag: '.frame[data-pane="%8"] .header', by: [180, 100] },
    { wait: 900 },
  ],
};
