// The demo's interactions, one after the other.
const W = Number(process.env.W || 1720);
export default async ({ page, shot, ok, sleep }) => {
  const row = (name) => page.locator('.sb-row', { hasText: name });
  const cls = (l) => l.getAttribute('class');
  const tab = (n) => page.locator('.tab', { hasText: n });
  const header = (id) => page.locator(`.frame[data-pane="${id}"] .header`);
  const box = (l) => l.boundingBox();

  // The arrows work before anything was clicked.
  await page.locator('.caret.back').click(); await sleep(200); ok('back at once', (await cls(tab('Memento'))).includes('current'));
  await page.locator('.caret.forward').click(); await sleep(200); ok('and forward', (await cls(tab('Work'))).includes('current'));

  // Answering a question and a permission clears them in the sidebar.
  await row('refund policy').click();
  ok('the row is current', (await cls(row('refund policy'))).includes('current'));
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await sleep(300);
  ok('answered: working', (await cls(row('refund policy'))).includes('st-working'));
  await row('off switch').click(); await page.keyboard.press('1'); await sleep(200);
  await tab('OpenStreetMap').click(); await sleep(4200);
  ok('allowed, then done while away', (await cls(row('off switch'))).includes('st-done'), await cls(row('off switch')));
  await shot('5-answered');

  // The diff.
  ok('seen: no longer done', (await cls(row('fullscreen'))).includes('st-idle'));
  await page.locator('.frame[data-pane="%5"] .header').getByText('+', { exact: false }).last().click().catch(() => {});
  await sleep(1800);
  ok('diff opens', await page.locator('.panel.viewer-diff, .panel:visible .viewer-diff').count() > 0);
  ok('4 files', (await page.locator('.panel .d2h-file-wrapper').count()) === 4, String(await page.locator('.panel .d2h-file-wrapper').count()));
  await shot('6-diff');
  const explain = page.locator('.panel button', { hasText: /explain/i }).first();
  await explain.click(); await sleep(5500); await shot('7-explained');
  ok('explained', (await page.locator('.panel').innerText()).includes('A new browser test turns the setting on'));
  await page.locator('.panel-toggle').click(); await sleep(400); await shot('8-diff-full');
  await page.locator('.panel-toggle').click(); await sleep(300);
  if (W >= 1700) {
    const h = page.locator('#panes > .divider.vertical').last(); const b = await box(h); const before = await box(page.locator('.panel'));
    await page.mouse.move(b.x + 3, 500); await page.mouse.down(); await page.mouse.move(b.x + 150, 500, { steps: 5 }); await page.mouse.up(); await sleep(300);
    ok('panel edge drags', (await box(page.locator('.panel'))).width < before.width - 100);
  }
  await page.locator('.panel-close').click(); await sleep(200);
  ok('diff closes', !(await page.locator('.panel').isVisible()));

  // The merge, to its commit.
  await tab('Sentinel').click(); await sleep(200);
  await header('%6').getByText('2', { exact: true }).click(); await sleep(1800); await shot('9-merge');
  ok('merge: 2 unresolved', /2/.test(await page.locator('.panel-subtitle').innerText()), await page.locator('.panel-subtitle').innerText());
  await page.locator('.pane[data-pane="%6"]').click(); await page.keyboard.press('Enter');
  await sleep(6500); await shot('10-resolved');
  const accept = page.locator('.panel button', { hasText: /^accept/i }).and(page.locator(':visible'));
  ok('accept offered', await accept.count() > 0);
  for (let i = 0; i < 2; i++) { await page.locator('.panel').getByText(i ? 'src/handlers/leafChangeHandler.ts' : 'src/handlers/eventTracker.ts').first().click(); await sleep(400); await accept.first().click(); await sleep(1200); }
  await shot('11-accepted'); ok('all accepted', /commit/i.test(await page.locator('.panel-subtitle').innerText()), await page.locator('.panel-subtitle').innerText());
  await page.locator('.pane[data-pane="%6"]').click(); await page.keyboard.type('commit it'); await page.keyboard.press('Enter'); await sleep(4800);
  ok('committed: the view closes', !(await page.locator('.panel').isVisible()));
  await shot('12-merged');

  // Dividers, zoom, float, dropdowns, stop, history.
  const div = page.locator('#panes > .divider.vertical').first(); const d = await box(div); const w0 = (await box(page.locator('.frame[data-pane="%6"]'))).width;
  await page.mouse.move(d.x + 3, d.y + 300); await page.mouse.down(); await page.mouse.move(d.x - 200, d.y + 300, { steps: 6 }); await page.mouse.up(); await sleep(200);
  const w1 = (await box(page.locator('.frame[data-pane="%6"]'))).width; ok('divider drags', Math.abs(w0 - w1 - 203) < 12, `${w0} ${w1}`);
  await page.locator('.pane[data-pane="%7"]').click({ button: 'right' }); await page.locator('.menu-item', { hasText: 'Zoom' }).click(); await sleep(200);
  ok('zoom', !(await page.locator('.frame[data-pane="%6"]').isVisible())); await shot('13-zoom');
  await page.locator('.pane[data-pane="%7"]').click({ button: 'right' }); await page.locator('.menu-item', { hasText: 'Unzoom' }).click(); await sleep(200);
  await page.locator('.float-shell').click(); await sleep(200); await page.keyboard.type('ls'); await page.keyboard.press('Enter'); await sleep(200);
  const f = page.locator('.frame[data-pane="%8"]'); const f0 = await box(f);
  await page.mouse.move(f0.x + 200, f0.y + 10); await page.mouse.down(); await page.mouse.move(f0.x + 320, f0.y + 110, { steps: 6 }); await page.mouse.up(); await sleep(200);
  ok('float drags', (await box(f)).y > f0.y + 60); await shot('14-float');
  await tab('Memento').click(); await sleep(200);
  await page.locator('.lchip').first().click(); await sleep(200); await shot('15-lifecycle'); ok('lifecycle table', await page.locator('.ltable').isVisible()); await page.keyboard.press('Escape');
  await page.locator('.res-mark').click(); await sleep(150); ok('resources', await page.locator('.res-report').isVisible()); await page.keyboard.press('Escape');
  await page.locator('.sb-link', { hasText: 'Memento' }).hover(); await sleep(400); await shot('16-link'); ok('branches card', await page.locator('.sb-link-card').isVisible());
  await page.locator('.sb-stop').nth(1).click(); await sleep(150); await page.locator('.sb-stop.armed').click(); await sleep(1300);
  ok('stopped', (await page.locator('.sb-run').count()) <= 2, String(await page.locator('.sb-run').count()));
  await page.locator('.caret.back').click(); await sleep(200); ok('history back', (await cls(tab('Sentinel'))).includes('current'));

  // A floating shell beside a panel: over the diff, and over a report.
  await row('fullscreen').click();
  await page.locator('.frame[data-pane="%5"] .header').getByText('+', { exact: false }).last().click(); await sleep(800);
  await page.locator('.float-shell').click(); await sleep(200);
  ok('float over a diff', await f.isVisible() && await page.locator('.panel').isVisible());
  await tab('Work').click(); await sleep(200); await page.locator('.float-shell').click(); await sleep(200);
  ok('float over a report', await f.isVisible() && await page.locator('.panel').isVisible()); await shot('17-float-report');
  await page.locator('.pane[data-pane="%8"]').click({ button: 'right' }); await page.locator('.menu-item', { hasText: 'Close' }).click(); await sleep(200);
  ok('float closes', !(await f.isVisible()) && await page.locator('.panel').isVisible());

  // A session's own shell: in its frame, never in the sidebar, and back after a
  // diff took its place.
  await tab('Memento').click(); await row('countdown').click(); await sleep(200);
  const own = page.locator('.frame[data-pane="%100"]'); const session = page.locator('.frame[data-pane="%1"]');
  const alone = await box(session); const shells = await page.locator('.sb-row.shellrow').count();
  await header('%1').locator('.hshell').click(); await sleep(200); await page.keyboard.type('ls'); await sleep(100); await shot('23-own-shell');
  const joined = await box(session);
  ok('a session\'s shell opens in its frame', await own.isVisible() && Math.abs(joined.width - alone.width) < 2 && Math.abs(joined.height - alone.height) < 2, JSON.stringify([alone, joined]));
  ok('and is no row of the sidebar', await page.locator('.sb-row.shellrow').count() === shells && (await cls(row('countdown'))).includes('current'));
  const s0 = await box(own);
  await page.mouse.move(s0.x + 80, s0.y + 3); await page.mouse.down(); await page.mouse.move(s0.x + 80, s0.y - 80, { steps: 6 }); await page.mouse.up(); await sleep(200);
  const s1 = await box(own); ok('the line between them drags', s1.height > s0.height + 40, JSON.stringify([s0, s1]));
  await page.locator('.pane[data-pane="%1"]').click({ button: 'right' }); await page.locator('.menu-item', { hasText: 'Zoom' }).click(); await sleep(200); await shot('24-own-shell-zoom');
  ok('full view shows both', await own.isVisible() && !(await page.locator('.frame[data-pane="%2"]').isVisible()));
  await page.locator('.pane[data-pane="%1"]').click({ button: 'right' }); await page.locator('.menu-item', { hasText: 'Unzoom' }).click(); await sleep(200);
  await own.locator('.hclose').click(); await sleep(200);
  ok('its ✕ closes it', !(await own.isVisible()) && await session.isVisible());
  await row('fullscreen').click(); await header('%5').locator('.hshell').click(); await sleep(200);
  await header('%5').getByText('+', { exact: false }).last().click(); await sleep(800);
  ok('a diff takes its place', !(await page.locator('.frame[data-pane="%500"]').isVisible()) && await page.locator('.panel').isVisible());
  await page.locator('.panel-close').click(); await sleep(200);
  ok('and gives it back', await page.locator('.frame[data-pane="%500"]').isVisible());
  await page.locator('.frame[data-pane="%500"] .hclose').click(); await tab('Work').click(); await sleep(200);
  ok('an orchestrator has none', !(await header('%10').locator('.hshell').isVisible()));

  // The bubble, where the demo stops short of the app; voice mode's too.
  const bubble = page.locator('.bubble');
  const mic = page.locator('.mic');
  const tips = page.locator('.sb-hints');
  await mic.click(); await sleep(1500); await shot('18-voice');
  ok('voice on', (await cls(mic)).includes('is-listening') && (await tips.innerText()).includes('πήγαινε') && (await bubble.innerText()).includes('Voice mode is on'));
  await mic.click(); await sleep(200);
  ok('voice off', (await cls(mic)).includes('is-off') && !(await tips.innerText()).includes('πήγαινε') && !(await bubble.isVisible()));
  await mic.focus(); await page.keyboard.press('Enter'); await sleep(200);
  ok('the keyboard turns it on too', await bubble.isVisible());
  await page.locator('.bubble-close').click(); ok('the bubble closes', !(await bubble.isVisible())); await mic.click();
  const link = page.locator('.sb-link', { hasText: 'Sentinel' }); await link.click(); await sleep(200); await shot('19-bubble');
  ok('a quick link says what it opens', (await bubble.innerText()).includes('/home/demo/obsidian-sentinel') && (await box(bubble)).x > (await box(link)).x);
  await page.frameLocator('.pv-frame').locator('.card', { hasText: 'SKY-92' }).click(); await sleep(300); await shot('20-bubble-card');
  ok('a card with no session says so too', (await bubble.innerText()).includes('SKY-92'));

  // Each link that leaves the app says what it opens there.
  const says = async (what, target, words, press = {}) => {
    await target.click(press); await sleep(200);
    const said = await bubble.isVisible() ? await bubble.innerText() : 'no bubble';
    ok(`${what} says what it opens`, said.includes(words), said.includes(words) ? '' : said);
  };
  await tab('Memento').click(); await row('countdown').click(); await sleep(300);
  const items = [
    ['kind-path', 'VS Code'], ['kind-branch', 'VS Code'], ['kind-site', 'site in the browser'], ['kind-note', 'ticket\'s note in Obsidian'], ['kind-ticket', 'Jira'],
  ];
  for (const [name, words] of items) await says(name, header('%1').locator(`.${name}`), words);
  await header('%1').locator('.lchip').click(); await sleep(200);
  await says('the stages table', page.locator('.ltable-foot'), 'status note in Obsidian'); await shot('22-bubble-stages');
  // A file's name in a session: the panel, or its own program with the middle button.
  const name = { position: { x: 130, y: 118 } };
  await row('refund policy').click(); await sleep(300);
  await says('a file, middle-clicked,', page.locator('.pane[data-pane="%2"]'), 'file in Obsidian', { ...name, button: 'middle' });
  await page.locator('.pane[data-pane="%2"]').click(name); await sleep(800); await shot('21-file');
  ok('a file opens in the panel', await page.locator('.panel .fv-md table', { hasText: 'Relatives' }).isVisible() && !(await bubble.isVisible()));
  await says('the panel\'s button', page.locator('.panel-action'), 'file in Obsidian');
};
