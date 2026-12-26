// Update command: brings the interface code over from the app's repo, then runs
// the browser checks. The only file that knows how the
// app's folders are laid out.
//
//   update.mjs <the app's folder> [--clips]     --clips records the clips again
//
// It reads the app's last commit, so unfinished work there never comes along,
// and copies only over files the demo already has. One the app newly needs
// shows as a failed request in the checks, and a person adds it on purpose.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUILD = fileURLToPath(new URL('.', import.meta.url));
const WEB = join(BUILD, '..', 'web');
const COPIED = ['src', 'viewers', 'themes', 'icons', 'app.css', 'strings.json', 'panel.json'];
const BODY = /<body>\n([\s\S]*)<\/body>/;
const APP_SLOT = '<!-- app -->\n';

const [app, option] = process.argv.slice(2);
if (!app || (option && option !== '--clips')) {
  console.error('use: update.mjs <the app\'s folder> [--clips]');
  process.exit(1);
}

// The demo's files under one of its folders, or the file itself, from web/.
const files = (name) => (statSync(join(WEB, name)).isDirectory()
  ? readdirSync(join(WEB, name), { recursive: true }).map((f) => join(name, f)).filter((f) => statSync(join(WEB, f)).isFile())
  : [name]);

const committed = mkdtempSync(join(tmpdir(), 'demo-update-'));
try {
  const commit = execFileSync('git', ['-C', app, 'log', '-1', '--format=%h %s'], { encoding: 'utf8' }).trim();
  execFileSync('git', ['-C', app, 'archive', `--output=${join(committed, 'web.tar')}`, 'HEAD', 'web']);
  execFileSync('tar', ['-xf', join(committed, 'web.tar'), '-C', committed]);
  // vendor/ is built in the app's folder, so no commit holds it.
  const pairs = [
    ...COPIED.flatMap(files).map((f) => [join(committed, 'web', f), f]),
    ...files('vendor').map((f) => [join(app, 'web', f), f]),
  ];
  const gone = pairs.filter(([from]) => !existsSync(from)).map(([, f]) => f);
  if (gone.length) throw new Error(`the app no longer has:\n${gone.join('\n')}\nNothing was copied.`);
  for (const [from, f] of pairs) copyFileSync(from, join(WEB, f));
  const [, body] = BODY.exec(readFileSync(join(committed, 'web', 'index.html'), 'utf8'));
  writeFileSync(join(WEB, 'live.html'), readFileSync(join(WEB, 'demo', 'shell.html'), 'utf8').replace(APP_SLOT, () => body));
  console.log(`Copied from the app's commit ${commit}`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  rmSync(committed, { recursive: true });
}

if (!process.exitCode) {
  const run = (...command) => execFileSync(command[0], command.slice(1), { cwd: BUILD, stdio: 'inherit' });
  try {
    run('npm', 'run', 'check');
    if (option) run(process.execPath, 'record.mjs');
    console.log('Updated. Nothing was committed or published.');
  } catch {
    console.error('Stopped: the files are copied, but the step above failed. Nothing was committed or published.');
    process.exitCode = 1;
  }
}
