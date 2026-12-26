export default {
  id: 'panes',
  title: 'Tabs and panes',
  text: ['Each session has its own pane, so you can work on two things side by side. Drag the line between them to resize.'],
  shows: 'The line between two sessions is dragged to the right and back. Then the session on the right gets the answer it was waiting for, while the one on the left keeps working.',
  wide: true,
  start: { pane: '%2' },
  play: [
    { wait: 700 },
    { drag: '#panes > .divider.vertical', by: [200, 0] },
    { wait: 500 },
    { drag: '#panes > .divider.vertical', by: [-200, 0] },
    { wait: 500 },
    { key: 'ArrowDown' },
    { wait: 500 },
    { key: 'Enter' },
    { wait: 4000, expect: '.sb-row.st-idle', text: 'refund policy' },
  ],
};
