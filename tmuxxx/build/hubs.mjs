// The orchestrators, their reports, and the sessions they open.
export default async ({ page, shot, ok, sleep }) => {
  const tab = (n) => page.locator('.tab', { hasText: n });
  const row = (n) => page.locator('.sb-row', { hasText: n });
  await shot('h1-work');
  const frame = page.frameLocator('.pv-frame');
  ok('work report pinned', await frame.locator('.card').count() === 5, String(await frame.locator('.card').count()));
  ok('no close button', !(await page.locator('.panel-close').isVisible()));
  ok('two hub rows', await page.locator('.sb-row.hub').count() === 2);
  ok('no tab for ACME yet', await tab('ACME').count() === 0);
  // Whatever the time is here.
  ok('the next call is the next meeting', /12:30/.test(await page.locator('#tabbar').innerText()) && /12:30 · in 38 min\s+Memento Mori review/.test(await frame.locator('#now').innerText()));
  ok('never two bars in a row', await page.evaluate(() => [...document.querySelectorAll('.sb-row')].every((r) => !(r.querySelector('.sb-step') && r.querySelector('.life-line')))));
  await tab('Home').click(); await sleep(900); await shot('h2-home');
  ok('home report', await frame.locator('#ready .it').count() === 3, String(await frame.locator('#ready .it').count()));
  await page.keyboard.press('Enter'); await sleep(3800);
  ok('home opened a session', await row('readme screenshots').count() === 1);
  await tab('Work').click(); await sleep(700);
  await frame.locator('.card', { hasText: 'ACM-31' }).click(); await sleep(4000); await shot('h3-opened');
  ok('card click started it', await tab('ACME').count() === 1 && await row('size guide').count() === 1);
  await frame.locator('.card', { hasText: 'SKY-87' }).click(); await sleep(500);
  ok('card click jumps', (await tab('Skynet').getAttribute('class')).includes('current') && !(await page.locator('.panel').isVisible()));
  await tab('OpenStreetMap').click(); await sleep(400); await shot('h4-osm');
  await tab('publishing-house').click(); await sleep(400); await shot('h5-deepseek');
  const four = await Promise.all(['%14', '%15', '%16', '%17'].map((id) => page.locator(`.frame[data-pane="${id}"]`).boundingBox()));
  const [a, b, c, d] = four;
  ok('four panes, two by two', a.x === b.x && c.x === d.x && a.y === c.y && b.y === d.y && a.x < c.x && a.y < b.y && Math.abs(a.width - c.width) < 20 && Math.abs(a.height - b.height) < 60, JSON.stringify(four));
};
