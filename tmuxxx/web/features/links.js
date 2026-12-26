export default {
  id: 'links',
  title: 'Quick links',
  text: ['The projects I use most are one click away. Hover over one to see which branch each of its copies is on.'],
  shows: 'The pointer rests on a project\'s link in the sidebar, and a card lists the branch of each of its copies.',
  crop: '.sidebar',
  start: { pane: '%5', low: true },
  play: [
    { wait: 600 },
    { hover: '.sb-link', text: 'Memento Mori' },
    { wait: 3500, expect: '.sb-link-card', text: 'feature/MEM-230-refunds' },
  ],
};
