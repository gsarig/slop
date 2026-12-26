export default {
  id: 'running',
  title: 'What\'s running',
  text: ['Dev servers and local sites that are still up are listed in the sidebar, so none is left on by accident. The first click on stop asks, the second one stops.'],
  shows: 'A dev server is stopped from the sidebar with two clicks, and the shell it ran in gets its prompt back.',
  wide: true,
  start: { pane: '%4', low: true },
  play: [
    { wait: 700 },
    { click: '.sb-run:nth-child(2) .sb-stop' },
    { wait: 900 },
    { click: '.sb-stop.armed' },
    { wait: 2000, expect: '.sb-run:nth-child(2) .sb-stop', text: 'stop all' },
  ],
};
