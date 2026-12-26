export default {
  id: 'files',
  title: 'Files',
  text: [
    'Click a file that Claude mentions, and it opens beside the session. Markdown looks the way it does in Obsidian: tables, callouts, task lists, pictures and diagrams. Other text files show with colours and line numbers.',
    'You only read files here. A button opens the file in its own program when you need to edit it.',
  ],
  shows: 'A click on a file\'s name in a session opens it in the panel beside it, with a table, a callout, a task list and some code. Then the panel closes.',
  wide: true,
  start: { pane: '%2' },
  play: [
    { wait: 1000 },
    { click: '.pane[data-pane="%2"]', at: [130, 118] },
    { wait: 3500, expect: '.fv-md', text: 'Who asks' },
    { click: '.panel-close' },
    { wait: 700 },
  ],
};
