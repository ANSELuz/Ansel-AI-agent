// Opens the published web app the way an iPhone's Safari does: the WebKit engine with the iPhone 13 profile.
// Checks: the page loads with no script or network errors; the first-run setup asks for the Supabase address
// and key (no connection is built into the public site); the home-screen icon and the web app manifest are
// served. Writes a screenshot and result.json to RUNNER_TEMP/pw-out. No account or password is used here.
const { webkit, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const siteUrl = process.env.SITE_URL;
  if (!siteUrl) throw new Error('SITE_URL is not set');
  const outDir = path.join(process.env.RUNNER_TEMP || '.', 'pw-out');
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await webkit.launch();
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console error: ' + m.text()); });
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('requestfailed', (r) => problems.push('request failed: ' + r.url()));
  page.on('response', (r) => { if (r.status() >= 400) problems.push('HTTP ' + r.status() + ': ' + r.url()); });

  await page.goto(siteUrl, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('[data-test="setup-url"]', { timeout: 30000 });
  await page.waitForTimeout(1000);

  const screen = await page.evaluate(() => ({
    title: document.title,
    setupUrlField: !!document.querySelector('[data-test="setup-url"]'),
    setupKeyField: !!document.querySelector('[data-test="setup-key"]'),
    heading: (document.querySelector('h1') || {}).textContent || '',
    viewportFitCover: /viewport-fit=cover/.test((document.querySelector('meta[name=viewport]') || {}).content || ''),
  }));
  const manifest = await page.evaluate(async () => {
    const r = await fetch(document.querySelector('link[rel=manifest]').href);
    return { status: r.status };
  });
  const icon = await page.evaluate(async () => {
    const r = await fetch(document.querySelector('link[rel=apple-touch-icon]').href);
    return { status: r.status };
  });
  // Errors are read before the screenshot, so the test's own screenshot step cannot count as a page error.
  const pageProblems = problems.slice();
  await page.screenshot({ path: path.join(outDir, 'iphone-first-screen.png'), caret: 'initial' });
  await browser.close();

  const ok = screen.setupUrlField && screen.setupKeyField && manifest.status === 200 && icon.status === 200 && pageProblems.length === 0;
  const report = { siteUrl, ok, screen, manifestStatus: manifest.status, iconStatus: icon.status,
    problems: pageProblems, afterScreenshot: problems.slice(pageProblems.length) };
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!ok) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
