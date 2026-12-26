export default {
  id: 'diffs',
  title: 'Diffs',
  text: [
    'See what a session changed without leaving it. One button asks Claude to explain each file.',
    'You can\'t edit anything in it, because the editing happens in the chat. When something needs to change, you tell Claude.',
  ],
  shows: 'A diff is open beside its session. Claude\'s explanation appears above each file, and then the diff fills the tab and goes back.',
  wide: true,
  start: { pane: '%5', viewer: 'diff' },
  play: [
    { wait: 1000 },
    { click: '.panel button', text: 'Explain' },
    { wait: 5500, expect: '.panel', text: 'A new browser test turns the setting on' },
    { click: '.panel-toggle' },
    { wait: 1800 },
    { click: '.panel-toggle' },
    { wait: 800 },
  ],
};
