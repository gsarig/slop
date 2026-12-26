// The scene: every invented session, tab and sidebar entry the demo shows,
// and what each scripted session does when it is answered. Content only;
// session.js runs it. The agency's clients come from fiction, one of them from
// the author's own novel, and so do their tickets; the personal projects are
// public repos.
//
// A step list plays in order: { wait } in ms, { add } a block for the
// session's text (screen.js), { mode } its new state, { run } a job of the
// merge view's ('resolve' or 'commit'), { open } a pane to put in the tab { tab }.

const WORDPRESS = '\u{F05B4}';
const day = (back) => {
  const d = new Date();
  d.setDate(d.getDate() - back);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

const STAGES = ['Context', 'Spec', 'Plan', 'Build', 'Test', 'PR', 'Review', 'UAT', 'Done'];
const stages = (ticket, current, date, details) => ({
  v: 1, ticket, route: 'feature', date, url: 'obsidian://demo/statusNote',
  stages: STAGES.map((name, i) => ({ name, state: i < current ? 'done' : i === current ? 'current' : 'pending', detail: details[i] || '' })),
});

// An orchestrator's folder is no git repo: only its path shows.
const hubHeader = (name) => ({ v: 1, items: [{ kind: 'path', icon: '\uF07C', full: `/home/demo/${name}`, forms: [`~/${name}`], url: 'vscode://demo/folder' }] });

const header = ({ name, branch, ticket, site, merge }) => {
  const repo = `/home/demo/${name}`;
  return {
    v: 1,
    items: [
      { kind: 'path', icon: '\uF07C', full: repo, forms: [`~/${name}`, name], url: 'vscode://demo/folder' },
      { kind: 'branch', icon: '\uEC6F', text: branch, url: 'vscode://demo/folder' },
      site && { kind: 'site', icon: '🌐', url: 'https://demo.example/site' },
      { kind: 'note', icon: '\uE6BB', tone: 'obsidian', target: ticket ? 'ticket' : 'project', url: `obsidian://demo/${ticket ? 'ticketNote' : 'projectNote'}` },
      ticket && { kind: 'ticket', icon: '\u{F0303}', tracker: 'jira', id: ticket, url: 'https://demo.example/ticket' },
      { kind: 'review', repo },
      merge && { kind: 'merge', repo, count: String(merge), op: 'merge' },
    ].filter(Boolean),
  };
};

export const REPLY = 'Nobody is reading this one: the page is a demo and its sessions are scripted. In the app, this pane is a live Claude Code session.';
export const SHELL_REPLY = 'This is a demo: no command runs here.';
// What a bubble says where the demo can't do what the app does (bubble.js):
// `more` is its link's text, to the page's section `section`. A link's address
// ends in the name of its notice; any other address is a web page's.
const HEADERS = { more: 'About pane headers', section: 'headers' };
export const NOTICES = {
  folder: { text: 'In the app this opens the project in VS Code.', ...HEADERS },
  site: { text: 'In the app this opens the project\'s site in the browser.', ...HEADERS },
  ticketNote: { text: 'In the app this opens the ticket\'s note in Obsidian.', ...HEADERS },
  projectNote: { text: 'In the app this opens the project\'s note in Obsidian.', ...HEADERS },
  ticket: { text: 'In the app this opens the ticket in Jira.', ...HEADERS },
  statusNote: { text: 'In the app this opens the ticket\'s status note in Obsidian.', more: 'About ticket stages', section: 'stages' },
  file: { text: 'In the app this opens the file in Obsidian.', more: 'About files', section: 'files' },
  web: { text: 'In the app this opens in the browser.' },
  launch: { text: 'In the app this opens a new session in {folder}.', more: 'About quick links', section: 'links' },
  card: { text: 'In the app this tells the orchestrator to open a session on {key}.', more: 'About orchestrators', section: 'orchestrators' },
  voice: {
    title: 'Voice mode is on.', text: 'The app would now listen for spoken commands. This page doesn\'t use your microphone.',
    note: 'Click the microphone again to turn it off.', more: 'How voice works', section: 'voice',
  },
};

// The files a session's links open in the panel: the path there, and the text
// beside this file.
const REFUND_NOTES = '/home/demo/memento-mori/docs/MEM-230/notes.md';
export const FILES = { [REFUND_NOTES]: './files/refund-notes.md' };

export const PROFILES = { work: '#f49ac1', personal: '#8fd9a8', deepseek: '#7fb2f0' };

export const PANES = {
  '%10': {
    kind: 'claude', hub: true, profile: 'work', name: 'Work',
    model: 'Opus 5.6', effort: 'medium', ctx: 12, folder: '/home/demo/agency', mode: 'idle', input: 'Start ACM-31',
    header: hubHeader('agency'),
    log: [
      { user: 'What needs me today?' },
      { tool: 'Read', arg: 'agency/this-week.md', out: ['Read 58 lines'] },
      { say: '*Two sessions wait for you.* Skynet wants your yes before it changes the live system, and Memento Mori has a question about refunds.\n\n*Due soon:* `MEM-212`, the countdown calendar, tomorrow. Its session is on step 3 of 5.\n\n*Not started:* `ACM-31`, the size guide for ACME\'s rocket skates, due in 4 days. Shall I open a session for it?' },
    ],
  },
  '%11': {
    kind: 'claude', profile: 'work', name: 'ACME: rocket skates size guide',
    model: 'Opus 5.6', effort: 'high', ctx: 4, folder: '/home/demo/acme', mode: 'working', verb: 'Reading',
    stages: stages('ACM-31', 0, day(0), ['Reading what the shop sent']),
    header: header({ name: 'acme', branch: 'feature/ACM-31-size-guide', ticket: 'ACM-31' }),
    log: [
      { user: 'Start ACM-31, the size guide for the rocket skates. The shop sent its size chart last week; the page should help a customer pick a pair from their foot length and weight. Not checked: whether the chart covers coyotes.' },
      { tool: 'Read', arg: 'docs/ACM-31/size-chart.csv', out: ['Read 36 lines'] },
      { say: 'The chart covers 9 sizes, coyotes included. Next I\'m looking at how the product page picks a size now.' },
    ],
  },
  '%12': {
    kind: 'claude', hub: true, profile: 'personal', name: 'Home',
    model: 'Opus 5.6', effort: 'medium', ctx: 9, folder: '/home/demo/home', mode: 'idle', input: 'Yes, open one for the screenshots',
    header: hubHeader('home'),
    log: [
      { user: 'Anything small I could finish tonight?' },
      { tool: 'Read', arg: 'ootb-openstreetmap/docs/ideas.md', out: ['Read 22 lines'] },
      { say: 'Two that fit an evening:\n1. *New screenshots for the OpenStreetMap readme.* They still show the map without the fullscreen button.\n2. *Remember the window size* in meldown. Small, but it needs a test on two screens.\n\nShall I open a session for either?' },
    ],
  },
  '%13': {
    kind: 'claude', profile: 'personal', name: 'OpenStreetMap: readme screenshots', platform: WORDPRESS,
    model: 'Opus 5.6', effort: 'medium', ctx: 3, folder: '/home/demo/ootb-openstreetmap', mode: 'working', verb: 'Taking screenshots',
    header: header({ name: 'ootb-openstreetmap', branch: 'feature/fullscreen' }),
    log: [
      { user: 'Take new screenshots for the readme. The old ones show the map without the fullscreen button.' },
      { tool: 'Bash', arg: 'ls .wordpress-org/screenshot-*.png', out: ['5 files'] },
      { say: 'Five screenshots, three of them with a map on the page. I\'ll retake those three.' },
    ],
  },
  '%14': {
    kind: 'claude', profile: 'deepseek', name: 'publishing-house: EPUB check',
    model: 'DeepSeek V4 Pro', effort: '', ctx: 38, folder: '/home/demo/publishing-house', mode: 'working', verb: 'Checking', busyFor: 412,
    step: { n: 3, total: 5, round: 1, name: 'Check the chapter links', skill: 'auto-implement' },
    header: header({ name: 'publishing-house', branch: 'feature/epub-check' }),
    log: [
      { user: '/auto-implement plans/proofread-an-epub.md' },
      { say: 'Steps 1 and 2 are done: the export unpacks the book and reads its table of contents. Starting step 3, the links between chapters.' },
      { tool: 'Bash', arg: 'python3 tools/check_links.py sample.epub', out: ['214 links, 2 broken'] },
      { say: 'Both broken links point at a chapter that was renamed. The export keeps the old name in its notes, so I\'m fixing it there.' },
    ],
  },
  '%16': {
    kind: 'claude', profile: 'deepseek', name: 'publishing-house: proofreader',
    model: 'DeepSeek V4 Pro', effort: '', ctx: 12, folder: '/home/demo/publishing-house', mode: 'working', verb: 'Proofreading', busyFor: 95,
    header: header({ name: 'publishing-house', branch: 'feature/epub-check' }),
    log: [
      { user: 'Proofread the sample story. Only list what\'s wrong, don\'t fix it' },
      { tool: 'Read', arg: 'sample/story.md', out: ['Read 312 lines'] },
      { say: 'Four so far: two missing commas, a "the the" and a quote that never closes. Two chapters to go.' },
    ],
  },
  '%1': {
    kind: 'claude', profile: 'work', name: 'Memento Mori: countdown calendar', platform: WORDPRESS,
    model: 'Opus 5.6', effort: 'high', ctx: 46, folder: '/home/demo/memento-mori', mode: 'working', verb: 'Building', busyFor: 134,
    stages: stages('MEM-212', 3, day(0), ['Users want to see the days they have left', 'Agreed with the client', '5 steps', 'Step 3 of 5']),
    header: header({ name: 'memento-mori', branch: 'feature/MEM-212-calendar', ticket: 'MEM-212', site: true }),
    log: [
      { user: '/auto-implement MEM-212' },
      { say: 'Steps 1 and 2 are done: the `countdown` post type has its last day, and the REST route returns a month at a time. Starting step 3, the month view.' },
      { tool: 'Read', arg: 'src/blocks/calendar/edit.js', out: ['Read 84 lines'] },
      {
        edit: 'src/blocks/calendar/month.js', note: 'Added 6 lines, removed 2 lines',
        lines: [
          [' ', 6, 'export function Month( { year, month } ) {'],
          ['-', 7, '  const days = daysIn( year, month );'],
          ['-', 8, '  return <ol>{ days.map( renderDay ) }</ol>;'],
          ['+', 7, '  const weeks = weeksOf( year, month );'],
          ['+', 8, '  return ('],
          ['+', 9, '    <table className="calendar">'],
          ['+', 10, '      <tbody>{ weeks.map( renderWeek ) }</tbody>'],
          ['+', 11, '    </table>'],
          ['+', 12, '  );'],
          [' ', 13, '}'],
        ],
      },
      { tool: 'Bash', arg: 'npm test -- calendar', out: ['Tests: 14 passed, 14 total'] },
      { say: 'The month view passes its tests. Next I\'m checking countdowns that end in the middle of a month.' },
    ],
  },
  '%2': {
    kind: 'claude', profile: 'work', name: 'Memento Mori: refund policy', platform: WORDPRESS,
    model: 'Opus 5.6', effort: 'medium', ctx: 22, folder: '/home/demo/memento-mori', mode: 'ask', verb: 'Writing the spec',
    stages: stages('MEM-230', 1, day(6), ['Users can ask for their money back', 'One question open']),
    header: header({ name: 'memento-mori', branch: 'feature/MEM-230-refunds', ticket: 'MEM-230' }),
    log: [
      { user: 'Write the spec for MEM-230' },
      { tool: 'Read', arg: 'docs/MEM-230/notes.md', file: REFUND_NOTES, out: ['Read 41 lines'] },
      { say: 'The notes cover who can ask for a refund, but not what happens when the app gets the date wrong.' },
    ],
    ask: {
      title: 'Refunds', question: 'A user is still alive the day after their date. What do they get?',
      options: [
        { name: 'A full refund', note: 'Simple, and they\'re around to receive it' },
        { name: 'A new date', note: 'Free of charge, but they may not want it' },
        { name: 'Ask the client', note: 'Leaves the question open in the spec' },
      ],
    },
    answers: [
      'Going with a full refund. The spec now says it in one line.',
      'Going with a new date. The spec says it\'s free, and that the user can say no.',
      'Left open. I\'ve added it to the spec\'s questions for the client.',
    ],
  },
  '%3': {
    kind: 'claude', profile: 'work', name: 'Skynet: off switch', platform: '',
    model: 'Opus 5.6', effort: 'high', ctx: 71, folder: '/home/demo/skynet', mode: 'ask', verb: 'Migrating',
    stages: stages('SKY-87', 4, day(1), ['Someone should be able to turn it off', 'Agreed, after some discussion', '3 steps', 'Built', 'Checking on real units']),
    header: header({ name: 'skynet', branch: 'feature/SKY-87-off-switch', ticket: 'SKY-87' }),
    log: [
      { user: 'Add the off switch to the units that have none' },
      { tool: 'Bash', arg: 'node scripts/off-switch.mjs --dry-run', out: ['38 units would change'] },
      { say: 'The dry run looks right: 38 units get an off switch. The real run changes the live system, so it needs your yes.' },
    ],
    ask: {
      title: 'Bash command', note: 'Add an off switch to 38 units', command: 'node scripts/off-switch.mjs --write',
      question: 'Do you want to proceed?',
      options: [{ name: 'Yes' }, { name: 'Yes, and don\'t ask again for this script' }, { name: 'No' }],
    },
    tool: { tool: 'Bash', arg: 'node scripts/off-switch.mjs --write', out: ['38 units updated'] },
    answers: [
      'Done: all 38 units have an off switch, and none of them objected.',
      'Done: all 38 units have an off switch. I won\'t ask again for this script.',
      'Not run. Tell me what to change first.',
    ],
  },
  '%4': {
    kind: 'shell', name: 'skynet', prompt: '~/skynet', busy: true,
    lines: [
      { typed: 'npm run dev' },
      { text: '' },
      { text: '  VITE  ready in 412 ms', green: true },
      { text: '' },
      { text: '  ➜  Local:   http://localhost:5173/' },
      { text: '  ➜  press h + enter to show help', grey: true },
    ],
  },
  '%5': {
    kind: 'claude', profile: 'personal', name: 'OpenStreetMap: fullscreen button', platform: WORDPRESS,
    model: 'Opus 5.6', effort: 'high', ctx: 34, folder: '/home/demo/ootb-openstreetmap', mode: 'idle', fresh: true,
    header: header({ name: 'ootb-openstreetmap', branch: 'feature/fullscreen' }),
    log: [
      { user: 'The fullscreen button never shows in the block editor. Find out why and fix it.' },
      { tool: 'Grep', arg: 'Control.Fullscreen', out: ['Found 3 files'] },
      { say: 'The plugin was adding the button to a second copy of Leaflet, one the editor never uses.' },
      { tool: 'Bash', arg: 'npx playwright test block-editor', out: ['9 passed (41.2s)'] },
      { say: 'Fixed. The button now shows in the editor and on the page, its assets load only where a map is, and a new test looks for it.\n\nFour files changed. Open the diff with the *+ −* button in this pane\'s header.' },
      { done: 'Worked for 6m 12s' },
    ],
  },
  '%6': {
    kind: 'claude', profile: 'personal', name: 'Sentinel: merge background tabs', platform: '',
    model: 'Opus 5.6', effort: 'medium', ctx: 18, folder: '/home/demo/obsidian-sentinel', mode: 'idle', cold: true,
    input: 'Take theirs in both files, but keep my line that makes reopening a note a first open',
    header: header({ name: 'obsidian-sentinel', branch: 'feature/reset-first-open', merge: 2 }),
    log: [
      { user: 'Merge fix/background-tabs into this branch' },
      {
        tool: 'Bash', arg: 'git merge fix/background-tabs',
        out: ['CONFLICT (content): Merge conflict in src/handlers/eventTracker.ts', 'CONFLICT (content): Merge conflict in src/handlers/leafChangeHandler.ts'],
      },
      { say: 'Two files conflict: both branches changed what happens when a note closes. Look at them with the *⑂ 2* button in this pane\'s header, then tell me which side to keep.' },
      { done: 'Worked for 9s' },
    ],
  },
  '%7': {
    kind: 'shell', name: 'obsidian-sentinel', prompt: '~/obsidian-sentinel',
    lines: [{ typed: 'git branch' }, { text: '  fix/background-tabs' }, { text: '* feature/reset-first-open', green: true }, { text: '  main' }],
  },
  '%15': {
    kind: 'claude', profile: 'personal', name: 'publishing-house: beta reader', platform: '',
    model: 'Opus 5.6', effort: 'medium', ctx: 21, folder: '/home/demo/publishing-house', mode: 'idle',
    header: header({ name: 'publishing-house', branch: 'feature/epub-check' }),
    log: [
      { user: 'Try the beta reader on the sample story' },
      { tool: 'Read', arg: 'sample/story.md', out: ['Read 312 lines'] },
      { say: 'It read the story as someone who picks it up for the first time. The opening works, but two things stopped it: the lighthouse keeper has two names, and the storm ends between two paragraphs.' },
      { done: 'Worked for 3m 40s' },
    ],
  },
  '%17': {
    kind: 'shell', name: 'publishing-house', prompt: '~/publishing-house',
    lines: [{ typed: 'git status --short' }, { text: ' M tools/export.py' }, { text: '?? sample.epub' }],
  },
  '%8': {
    kind: 'shell', name: 'scratch', prompt: '~', floating: true,
    lines: [{ text: 'A floating shell: drag its header to move it, its edges to resize it.', grey: true }],
  },
  '%9': { kind: 'shell', name: 'demo', prompt: '~', placeholder: true, lines: [] },
};

// Where a file dropped on a pane comes from: the browser tells its name alone.
export const DROP_FOLDER = 'C:\\Users\\demo\\Downloads\\';

// How a tab's panes sit: `split` is the first pane's share of the room, `dir`
// h for side by side and v for one above the other; more than two panes share
// it evenly. A hub tab holds one
// orchestrator, with its report (reports/<page>.html) pinned beside it; a tab
// with no panes shows once a session opens in it, or a feature starts there.
export const TABS = [
  { id: '@5', name: 'Work', hub: 'work', page: 'work', panes: ['%10'] },
  { id: '@6', name: 'Home', hub: 'personal', page: 'home', panes: ['%12'] },
  { id: '@9', name: 'Main', panes: [] },
  { id: '@1', name: 'Memento Mori', panes: ['%1', '%2'], dir: 'h', split: 0.5 },
  { id: '@2', name: 'Skynet', panes: ['%3', '%4'], dir: 'v', split: 0.7 },
  { id: '@7', name: 'ACME', panes: [] },
  { id: '@3', name: 'OpenStreetMap', panes: ['%5'], dir: 'h', split: 0.5 },
  { id: '@4', name: 'Sentinel', panes: ['%6', '%7'], dir: 'h', split: 0.62 },
  { id: '@8', name: 'publishing-house', panes: ['%14', '%15', '%16', '%17'] },
];

// The panes visited before the page opened, the oldest first.
export const TRAIL = ['%5', '%1'];

// What each orchestrator does when it is told to start: it opens a session
// with everything the two of you said about it. Once the session is open, it
// answers as any other pane does.
const opens = (pane, tab, prompt, said) => ({
  pane,
  steps: [
    { mode: 'working', verb: 'Handing over' }, { wait: 1500 },
    { add: { tool: 'Write', arg: prompt, out: ['Wrote 6 lines'] } }, { wait: 900 },
    { open: pane, tab }, { add: { say: said } }, { mode: 'idle' },
  ],
});
export const HUB_STEPS = {
  '%10': opens('%11', '@7', 'prompts/acm-31.txt', 'Opened a session for `ACM-31` in the ACME tab, with the size chart and what we don\'t know yet. It\'s reading now.'),
  '%12': opens('%13', '@3', 'prompts/readme-screenshots.txt', 'Opened a session in the OpenStreetMap tab, beside the one that fixed the button.'),
};

// The pane whose session the merge view belongs to, and what its scripted
// Claude does there.
export const MERGE_PANE = '%6';
export const MERGE_STEPS = {
  resolve: [
    { mode: 'working', verb: 'Resolving' }, { wait: 1800 },
    { add: { tool: 'Update', arg: 'src/handlers/eventTracker.ts', out: ['Resolved 1 conflict'] } }, { wait: 1200 },
    { add: { tool: 'Update', arg: 'src/handlers/leafChangeHandler.ts', out: ['Resolved 1 conflict'] } }, { run: 'resolve' }, { wait: 900 },
    { add: { say: 'Both files are resolved and nothing is staged yet. Read them in the merge view and press *Accept* on each, then tell me to commit.' } }, { mode: 'idle' },
  ],
  commit: [
    { mode: 'working', verb: 'Committing' }, { wait: 1300 },
    { add: { tool: 'Bash', arg: 'git commit --no-edit', out: ['Merge branch \'fix/background-tabs\''] } }, { run: 'commit' }, { wait: 500 },
    { add: { say: 'Merged and committed.' } }, { mode: 'idle' },
  ],
};

// What the diff viewer shows beside the sessions with no recorded diff, by
// pane; an empty patch is a repo with nothing changed.
export const DIFFS = {
  '%1': {
    repo: '/home/demo/memento-mori',
    patch: `diff --git a/src/blocks/calendar/month.js b/src/blocks/calendar/month.js
index 3f1c2aa..9b04e71 100644
--- a/src/blocks/calendar/month.js
+++ b/src/blocks/calendar/month.js
@@ -1,9 +1,13 @@
-import { daysIn, renderDay } from './days';
+import { renderWeek, weeksOf } from './weeks';
 
 /**
  * One month of a countdown.
  */
 export function Month( { year, month } ) {
-  const days = daysIn( year, month );
-  return <ol>{ days.map( renderDay ) }</ol>;
+  const weeks = weeksOf( year, month );
+  return (
+    <table className="calendar">
+      <tbody>{ weeks.map( renderWeek ) }</tbody>
+    </table>
+  );
 }
`,
  },
  '%2': { repo: '/home/demo/memento-mori-1', patch: '' },
  '%11': { repo: '/home/demo/acme', patch: '' },
  '%14': { repo: '/home/demo/publishing-house', patch: '' },
  '%15': { repo: '/home/demo/publishing-house', patch: '' },
  '%16': { repo: '/home/demo/publishing-house', patch: '' },
  '%3': { repo: '/home/demo/skynet', patch: '' },
};

// The diff viewer's explanations: each file's, and each diff's summary by its
// first file.
export const EXPLANATIONS = {
  model: 'claude-haiku-5-5',
  overall: {
    'includes/classes/Assets.php': 'The fullscreen button of the map block now works in the editor as well as on the page. The plugin code loads into the same copy of Leaflet the block uses, its files load only on pages with a map, and a browser test keeps the button from disappearing again.',
    'src/blocks/calendar/month.js': 'The calendar block shows a month as a table of weeks, where it used to be one long list of days.',
    'src/handlers/eventTracker.ts': 'Closing a note in a background tab now fires its close actions, which it never did before, and opening a closed note again counts as its first open.',
  },
  files: {
    'includes/classes/Assets.php': 'Pages without a map no longer load the fullscreen files; shortcode maps still get them.',
    'src/block/Elements/Fullscreen.js': 'The button now appears in the block editor, and its tooltips can be translated.',
    'src/block/block.json': 'The block itself now names the fullscreen files it needs, so WordPress loads them with it.',
    'tests/playwright/block-editor.spec.ts': 'A new browser test turns the setting on and checks that the button is there.',
    'src/blocks/calendar/month.js': 'A month reads as a calendar page, one row a week, instead of a plain list.',
    'src/handlers/eventTracker.ts': 'A note closed in a background tab now fires its close actions; the note you are leaving is skipped here so they never fire twice.',
    'src/handlers/leafChangeHandler.ts': 'A closed note is forgotten at once, so its close actions cannot fire a second time.',
  },
};

const CARD = '\u{F0FEF}';
const FIVE_HOURS = { kind: 'five_hour', icon: '\u{F051B}', stale: false };
const SEVEN_DAYS = { kind: 'seven_day', icon: '\u{F00ED}', stale: false };

export const SIDEBAR = {
  usage: {
    work: [
      { ...FIVE_HOURS, pct: 62, level: '', pie: '\u{F0AA0}', pace: 'ok', text: '1h 52m' },
      { ...SEVEN_DAYS, pct: 78, level: 'warn', pie: '\u{F0AA1}', pace: 'warn', text: 'Mon 09:00' },
    ],
    personal: [
      { ...FIVE_HOURS, pct: 24, level: '', pie: '\u{F0AA2}', pace: 'ok', text: '2h 53m' },
      { ...SEVEN_DAYS, pct: 41, level: '', pie: '\u{F0AA1}', pace: 'ok', text: 'Sat 14:00' },
      { kind: 'credit', icon: CARD, pct: 27, level: '', stale: false, amount: '$5.40 / $20' },
    ],
    deepseek: [{ kind: 'balance', icon: CARD, amount: '$18.42', peak: 'ok', text: 'until 03:00' }],
  },
  // A project's button: its panes, and the tab a click gathers them in.
  pills: [{ folder: '/home/demo/memento-mori', title: 'Memento Mori', colour: 'work', panes: ['%1', '%2'], tab: '@1' }],
  // Sessions outside the tabs.
  alerts: [{ status: 'question', project: 'meldown' }],
  links: [
    {
      folder: '/home/demo/memento-mori', title: 'Memento Mori', colour: 'work', branch: 'feature/MEM-212-calendar',
      slots: [
        { n: 1, folder: '/home/demo/memento-mori-1', branch: 'feature/MEM-230-refunds', free: false },
        { n: 2, folder: '/home/demo/memento-mori-2', branch: 'slot-2', free: true },
      ],
    },
    { folder: '/home/demo/skynet', title: 'Skynet', colour: 'work', branch: 'feature/SKY-87-off-switch', slots: [] },
    { folder: '/home/demo/ootb-openstreetmap', title: 'OpenStreetMap', colour: 'personal', branch: 'feature/fullscreen', slots: [] },
    { folder: '/home/demo/obsidian-sentinel', title: 'Sentinel', colour: 'personal', branch: 'feature/reset-first-open', slots: [] },
    { folder: '/home/demo/publishing-house', title: 'publishing-house', colour: 'personal', branch: 'feature/epub-check', slots: [] },
  ],
  // `ends`: the shell whose program a stop ends.
  running: [
    { key: 'site', icon: '\uF0AC', words: 'memento-mori', state: 'running', now: '' },
    { key: 'dev', icon: '\u{F048B}', words: 'skynet :5173', state: 'running', now: '', ends: '%4' },
  ],
};

// The sidebar's tips, by what the active pane is and what goes on in it. cold:
// a session idle for so long (its `cold`) that going on costs more.
export const TIPS = {
  claude: [
    { hint: '/compact <focus>', explain: 'summarises the session so far, so it can go on' },
    { hint: 'shift+tab', explain: 'switches between asking, auto and plan mode' },
  ],
  cold: [
    { hint: '/clear <name>', explain: 'starts fresh, instead of reading it all again' },
    { hint: '/usage', explain: 'shows what this session has cost' },
  ],
  shell: [
    { hint: 'clip', explain: 'pastes a copied image as a file path' },
    { hint: 'site <name>', explain: 'goes to a local site\'s folder' },
  ],
  merge: [
    { hint: 'git mergetool', explain: 'opens the conflicts side by side' },
    { hint: 'clip', explain: 'pastes a copied image as a file path' },
  ],
};

// The tab row's running icons; the sessions' ones are made from how many are
// open.
const icon = (key, glyph, label) => ({ key, glyph, count: 1, countShown: false, glyphTone: '', countTone: 'count', label, state: '' });
const claude = (key, glyph, tone, name) => (n) => ({ key, glyph, count: n, countShown: n > 1 || !!tone, glyphTone: tone, countTone: tone ? key : 'count', label: `${n} ${name}${n > 1 ? 's' : ''}`, state: '' });
export const RUNNING = {
  others: [icon('globe', '\uF0AC', '1 local site up'), icon('server', '\u{F048B}', '1 dev server on a port')],
  sessions: {
    personal: claude('personal', '\uEC82', 'claude', 'personal Claude session'),
    work: claude('work', '\uEC82', 'claude', 'work Claude session'),
    deepseek: claude('deepseek', '🐋', '', 'DeepSeek session'),
  },
};

export const BAR = {
  // The Work report's next call (reports/work-data.js).
  meeting: '\u{F009A} Memento Mori review 12:30',
  resources: {
    at: 1, cpu: { level: 'ok', waiting: 6 }, memory: { level: 'ok', free: 7.4, total: 15.6 }, by: 'cores',
    rows: [
      { tab: 'Memento Mori', name: 'countdown calendar', cores: 1.3, memory: 1.1 },
      { tab: 'Skynet', name: 'skynet', cores: 0.4, memory: 0.6 },
      { tab: 'OpenStreetMap', name: 'fullscreen button', cores: 0.1, memory: 0.5 },
      { tab: null, name: null, cores: 0.3, memory: 2.2 },
    ],
  },
};
