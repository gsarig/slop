export default {
  id: 'drop',
  title: 'Drop files',
  text: ['Drag files from Explorer onto a pane and their paths are typed in for you, ready to send to Claude.'],
  shows: 'A file is dropped on a session, and its path appears in the session\'s input box.',
  crop: '.frame[data-pane="%5"]',
  wide: true,
  start: { pane: '%5' },
  play: [
    { wait: 800 },
    { drop: '.pane[data-pane="%5"]', file: 'fullscreen error.log' },
    { wait: 2500 },
  ],
};
