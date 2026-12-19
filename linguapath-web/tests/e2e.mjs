// End-to-end test in headless Chromium with an iPhone-sized viewport.
// It serves the app, completes lesson 1 of the English course by answering every
// exercise correctly, then walks through reading, profile, play, tutor and the
// second language. Fails on any page error, console warning/error or failed request.
// Run with: npm run e2e   (screenshots go to .e2e-output/ unless E2E_SHOTS is set)
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

import { buildCourse, learningPath } from '../js/lib/courses.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shotsDir = process.env.E2E_SHOTS || join(root, '.e2e-output');
const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function startServer() {
  const server = http.createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, `.${pathname.endsWith('/') ? `${pathname}index.html` : pathname}`);
    if (!file.startsWith(root + '/') && file !== root) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

async function readCourse(language) {
  const base = join(root, 'courses', language);
  const read = async (name) => JSON.parse(await readFile(join(base, name), 'utf8'));
  const meta = await read('meta.json');
  const levels = [];
  for (const c of CEFR) levels.push(await read(`${c.toLowerCase()}.json`));
  return buildCourse({ meta, levels, stories: await read('stories.json') });
}

// Comparison key used to match reorder tokens to tiles (letters and digits only).
const keyOf = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Gives the correct answer to one exercise, the way a learner would. */
async function answer(page, exercise) {
  switch (exercise.type) {
    case 'choice':
      await page.click(`.option[data-i="${exercise.answer}"]`);
      break;
    case 'fill':
      await page.click(`.chip[data-i="${exercise.answer}"]`);
      break;
    case 'translate':
    case 'listen':
      await page.fill('[data-text]', exercise.accepted[0]);
      break;
    case 'speak':
      await page.fill('[data-text]', exercise.target);
      break;
    case 'reorder':
      for (const token of exercise.answer.split(/\s+/)) {
        const index = await page.evaluate((want) => {
          const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
          const tile = [...document.querySelectorAll('[data-add]')].find((b) => norm(b.textContent) === want);
          return tile ? tile.dataset.add : null;
        }, keyOf(token));
        assert.notEqual(index, null, `reorder tile for "${token}"`);
        await page.click(`[data-add="${index}"]`);
      }
      break;
    case 'match':
      for (const pair of exercise.pairs) {
        const left = await page.evaluate((want) => {
          const b = [...document.querySelectorAll('[data-left]:not(.paired)')].find((x) => x.textContent.trim() === want);
          return b ? b.dataset.left : null;
        }, pair.left);
        assert.notEqual(left, null, `left tile "${pair.left}"`);
        await page.click(`[data-left="${left}"]`);
        const right = await page.evaluate((want) => {
          const b = [...document.querySelectorAll('[data-right]:not(.paired)')].find((x) => x.textContent.trim() === want);
          return b ? b.dataset.right : null;
        }, pair.right);
        assert.notEqual(right, null, `right tile "${pair.right}"`);
        await page.click(`[data-right="${right}"]`);
      }
      break;
    default:
      throw new Error(`unknown exercise type ${exercise.type}`);
  }
}

async function main() {
  await mkdir(shotsDir, { recursive: true });
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['iPhone 13'], locale: 'en-US' });
  // Looping animations (the pulsing current lesson node) keep elements "unstable" for
  // Playwright's click checks. Turn them off for the test only.
  await context.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
      document.head.appendChild(style);
    });
  });
  const page = await context.newPage();

  const problems = [];
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`console ${message.type()}: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) problems.push(`HTTP ${response.status()} ${response.url()}`);
  });
  page.on('dialog', (dialog) => dialog.accept());

  const shot = (name) => page.screenshot({ path: join(shotsDir, `${name}.png`) });
  const storage = () => page.evaluate(() => JSON.parse(localStorage.getItem('linguapath.v1') || '{}'));

  try {
    const en = await readCourse('en');
    const enPath = learningPath(en);
    const firstLesson = enPath[0];
    const secondLesson = enPath[1];

    // 1. Launch: splash, tabs, learning path with only the first lesson open.
    await page.goto(`${base}/#/learn`);
    await page.waitForSelector('.node[data-key]');
    assert.ok(await page.isVisible('#tabbar'), 'tab bar is visible');
    assert.equal(await page.locator('#tabbar [data-go]').count(), 5, 'five tabs');
    assert.match(await page.getAttribute(`.node[data-key="${firstLesson.key}"]`, 'class'), /current/);
    assert.equal(await page.getAttribute(`.node[data-key="${secondLesson.key}"]`, 'data-locked'), 'true');
    await shot('01-learn-start');

    // 2. Opening a locked lesson is refused with a message.
    await page.click(`.node[data-key="${secondLesson.key}"]`);
    await page.waitForSelector('#toast.toast');
    assert.equal(await page.locator('.session').count(), 0, 'locked lesson does not open');

    // 3. Complete lesson 1 with correct answers and check each feedback.
    await page.click(`.node[data-key="${firstLesson.key}"]`);
    await page.waitForSelector('.session');
    assert.equal(await page.locator('#tabbar').isVisible(), false, 'tab bar hidden during a lesson');
    for (const [index, exercise] of firstLesson.lesson.exercises.entries()) {
      await page.waitForSelector('[data-check]:not([disabled])', { timeout: 5000 }).catch(() => {});
      await answer(page, exercise);
      await page.waitForSelector('[data-check]:not([disabled])');
      if (index === 1) await shot('02-lesson-exercise');
      await page.click('[data-check]');
      await page.waitForSelector('[data-feedback] b');
      const feedback = await page.getAttribute('[data-feedback]', 'class');
      assert.match(feedback, /\bok\b/, `exercise ${index + 1} (${exercise.type}) should be marked correct`);
      await page.click('[data-check]'); // Continue
    }

    // 4. Summary: three stars, next lesson offered, progress saved.
    await page.waitForSelector('.summary .trophy');
    assert.equal(await page.locator('.summary .star.on').count(), 3, 'perfect score earns three stars');
    await shot('03-lesson-summary');
    const saved = await storage();
    assert.ok(saved.progress?.en?.[firstLesson.key] || JSON.stringify(saved).includes(firstLesson.key), 'lesson progress stored');

    // 5. Next lesson is unlocked and opens.
    await page.click('[data-next]');
    await page.waitForSelector('.session');
    await page.click('[data-exit]');
    await page.waitForSelector('.node[data-key]');
    assert.match(await page.getAttribute(`.node[data-key="${firstLesson.key}"]`, 'class'), /done/);
    assert.match(await page.getAttribute(`.node[data-key="${secondLesson.key}"]`, 'class'), /current/);
    await shot('04-learn-progress');

    // 6. Reading: six stories, gloss on tap, questions and score.
    await page.click('#tabbar [data-go="#/read"]');
    await page.waitForSelector('[data-story]');
    assert.equal(await page.locator('[data-story]').count(), 6, 'six stories');
    await page.click('[data-story]');
    await page.waitForSelector('[data-word]');
    const before = await page.textContent('[data-gloss]');
    await page.locator('[data-word]').nth(2).click();
    assert.notEqual(await page.textContent('[data-gloss]'), before, 'tapping a word shows its gloss');
    const questions = en.stories[0].questions;
    for (const [qi, question] of questions.entries()) {
      await page.click(`[data-q="${qi}"] [data-q-option="${question.answer}"]`);
      await page.waitForSelector(`[data-q="${qi}"] .right`);
    }
    assert.equal(await page.textContent('[data-score]'), `Score: ${questions.length} of ${questions.length}`);
    await shot('05-read-story');

    // 7. Profile: change language to Russian, check the Russian path, then go back.
    await page.click('#tabbar [data-go="#/profile"]');
    await page.waitForSelector('[data-field="language"]');
    await page.selectOption('[data-field="language"]', 'ru');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('linguapath.v1')).settings.language === 'ru');
    await page.click('#tabbar [data-go="#/learn"]');
    await page.waitForSelector('.node[data-key^="ru/"]');
    assert.match(await page.getAttribute('.node[data-key^="ru/"]', 'class'), /current/, 'first Russian lesson is open');
    await shot('06-learn-russian');
    await page.click('#tabbar [data-go="#/profile"]');
    await page.selectOption('[data-field="language"]', 'en');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('linguapath.v1')).settings.language === 'en');
    // Other settings show the "Saved" confirmation.
    await page.selectOption('[data-field="dailyGoalMinutes"]', '15');
    await page.waitForSelector('#toast.toast:has-text("Saved")');
    assert.equal((await storage()).settings.dailyGoalMinutes, 15);

    // 8. API key: save and clear, stored in this browser only.
    await page.fill('[data-key]', 'sk-test-placeholder');
    await page.click('[data-save-key]');
    await page.waitForSelector('[data-clear-key]');
    assert.equal((await storage()).settings.apiKey, 'sk-test-placeholder');
    await shot('07-profile');
    await page.click('[data-clear-key]');
    assert.equal((await storage()).settings.apiKey, '');

    // 9. Play: menu, flashcards (lesson vocabulary is due), AI practice without a key.
    await page.click('#tabbar [data-go="#/play"]');
    await page.waitForSelector('.card.game');
    assert.equal(await page.locator('.card.game').count(), 4, 'four play modes');
    await shot('08-play-menu');
    await page.click('[data-go="#/play/flash"]');
    await page.waitForSelector('[data-reveal]');
    await page.click('[data-reveal]');
    await page.click('[data-grade="EASY"]');
    await page.goto(`${base}/#/play/ai`);
    await page.waitForSelector('[data-go="#/profile"]');
    await page.goto(`${base}/#/tutor`);
    await page.waitForSelector('#screen [data-go="#/profile"]');
    await shot('09-tutor-needs-key');

    // 10. Dictation starts a listening session.
    await page.goto(`${base}/#/play/dictation`);
    await page.waitForSelector('.session .instruction');
    await page.click('[data-exit]');
    await page.waitForSelector('.card.game');

    // 11. Every other tab renders something.
    for (const hash of ['#/read', '#/play/clips', '#/tutor', '#/profile']) {
      await page.goto(`${base}/${hash}`);
      await page.waitForFunction(() => document.querySelector('#screen')?.textContent.trim().length > 0);
    }

    const readable = (await page.textContent('#screen')).trim();
    assert.ok(readable.length > 0, 'profile screen is not blank');
    assert.deepEqual(problems, [], `no page errors, warnings or failed requests:\n${problems.join('\n')}`);
    console.log(`E2E OK: lesson 1 (${firstLesson.lesson.exercises.length} exercises) completed, ${problems.length} problems. Screenshots: ${shotsDir}`);
  } catch (error) {
    await shot('failure').catch(() => {});
    if (problems.length) console.error(`Problems seen before the failure:\n${problems.join('\n')}`);
    throw error;
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
