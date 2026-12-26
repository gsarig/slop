// One pane's program: draws the demo's pane <id> at this terminal's size.
import { session, screen } from './data.mjs';

const pane = session.panes.get(process.argv[2]);
const draw = () => {
  const { columns, rows } = process.stdout;
  process.stdout.write(pane.kind === 'claude' ? screen.claudeScreen(pane, columns, rows, 0) : screen.shellScreen(pane, columns, rows));
};
process.stdout.on('resize', draw);
process.stdin.setRawMode(true);
process.stdin.resume();
draw();
