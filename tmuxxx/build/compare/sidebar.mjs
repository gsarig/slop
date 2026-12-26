// A sidebar pane's program: answers the app's hello with the demo's sidebar.
// argv[2]: a JSON file mapping the demo's pane ids to tmux's.
import { readFileSync } from 'node:fs';
import { sidebar } from './data.mjs';

process.stdin.setRawMode(true);
process.stdin.on('data', () => {
  // In one pass: both sides use the same small numbers.
  const ids = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const text = JSON.stringify({ v: 1, ...sidebar }).replace(/"(%\d+)"/g, (all, id) => (ids[id] ? `"${ids[id]}"` : all));
  process.stdout.write(`\x1b]7373;${text.replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\x07`);
});
