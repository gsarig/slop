export default {
  id: 'orchestrators',
  title: 'Orchestrators',
  text: [
    'Work and Home are two sessions that keep an eye on everything else. Each has a report beside it, so you know what to pick up next.',
    'Click a ticket and the orchestrator opens a session for it, or takes you to the one that\'s already on it.',
  ],
  shows: 'A click on a ticket in the Work report tells the orchestrator to start it. A new tab appears, with a session that is already reading the ticket.',
  wide: true,
  start: { pane: '%10' },
  play: [
    { wait: 1000 },
    { click: '.card', text: 'ACM-31', frame: true },
    { wait: 4200, expect: '.tab', text: 'ACME' },
    { click: '.tab', text: 'ACME' },
    { wait: 1800, expect: '.frame[data-pane="%11"]' },
  ],
};
