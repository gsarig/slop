export default {
  id: 'load',
  title: 'Memory and CPU',
  text: ['Many sessions at once can use up what Linux has. Two small bars show how close it is, and a click shows which sessions take the most.'],
  shows: 'A click on the two small bars opens a report of the processor, the memory and the heaviest sessions.',
  crop: '.res-mark',
  pad: { top: 8, right: 8, bottom: 260, left: 340 },
  start: { pane: '%1' },
  play: [
    { wait: 700 },
    { click: '.res-mark' },
    { wait: 2800, expect: '.res-report' },
    { key: 'Escape' },
    { wait: 700 },
  ],
};
