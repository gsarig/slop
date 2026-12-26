export default {
  id: 'projects',
  title: 'Project buttons',
  text: ['When a project\'s sessions end up mixed with others in a tab, a button with their number appears in the sidebar. One click gathers them in a tab of their own.'],
  shows: 'Two sessions of one project share a tab with a shell. A click on the project\'s button moves both to a new tab.',
  wide: true,
  start: { tabs: { '@1': [], '@4': ['%6'], '@9': ['%1', '%2', '%7'] }, tab: '@9', low: true },
  play: [
    { wait: 1200 },
    { click: '.sb-pill' },
    { wait: 2500, expect: '.tab.current', text: 'Memento Mori' },
  ],
};
