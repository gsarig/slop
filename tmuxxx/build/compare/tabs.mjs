// Prints what tabs.py needs of the scene, as JSON.
import { scene, session } from './data.mjs';

const panes = Object.fromEntries([...session.panes.values()].map((p) => [p.id, {
  kind: p.kind, name: p.name, colour: scene.PROFILES[p.profile] || '', platform: p.platform ? 'wordpress' : '',
  header: JSON.stringify(p.header || ''), stages: JSON.stringify(p.stages || ''),
}]));
const running = Object.values(scene.RUNNING.sessions).map((make, i) => make([3, 4, 1][i]));
console.log(JSON.stringify({ tabs: scene.TABS.filter((t) => t.panes.length), panes, bar: { ...scene.BAR, running: [...scene.RUNNING.others, ...running] } }));
process.exit(0);
