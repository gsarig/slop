export default {
  id: 'stages',
  title: 'Ticket stages',
  text: ['A session on a ticket shows how far the ticket is, from the first read to done, so you can tell where it stands without opening it. Click the dots for the whole list.'],
  shows: 'A click on the dots in a pane\'s header opens the list of the ticket\'s nine stages, each with a short note.',
  crop: '.frame[data-pane="%1"]',
  start: { pane: '%1' },
  play: [
    { wait: 700 },
    { click: '.lchip' },
    { wait: 2500, expect: '.ltable' },
    { key: 'Escape' },
    { wait: 800 },
  ],
};
