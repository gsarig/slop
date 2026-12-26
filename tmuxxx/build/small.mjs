export default async ({ page, shot, ok, sleep }) => {
  ok('report hidden when narrow', !(await page.locator('.panel').isVisible()));
  await page.locator('.tab', { hasText: 'Memento' }).click(); await sleep(300); await shot('s1'); await page.locator('.frame[data-pane="%1"] .header').getByText('+', { exact: false }).last().click(); await sleep(1500); await shot('s4'); ok('own diff', (await page.locator('.panel').innerText()).includes('month.js')); await page.locator('.panel-close').click();
  await page.locator('.tab', { hasText: 'OpenStreetMap' }).click(); await sleep(200);
  await page.locator('.frame[data-pane="%5"] .header').getByText('+', { exact: false }).last().click(); await sleep(1500); await shot('s2');
  ok('diff at this size', await page.locator('.panel').isVisible(), await page.locator('.panel').getAttribute('class'));
  await page.locator('.tab', { hasText: 'Sentinel' }).click(); await sleep(200);
  await page.locator('.frame[data-pane="%6"] .header').getByText('2', { exact: true }).click(); await sleep(1500); await shot('s3');
  ok('merge at this size', await page.locator('.panel').isVisible(), await page.locator('.panel').getAttribute('class'));
};
