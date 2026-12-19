// Unit tests for the pure logic and the shipped course content.
// Run with: npm test   (Node 18+, no dependencies)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalize, similarity, matchesAny, wordOverlap } from '../js/lib/text.js';
import { isCorrect, correctAnswerText, isSpokenGood, Rewards } from '../js/lib/grading.js';
import { review } from '../js/lib/sm2.js';
import { parseSrt } from '../js/lib/srt.js';
import { buildCourse, learningPath, unlockedKeys, nextLesson } from '../js/lib/courses.js';
import { validateExercises, TutorError, chat, generateExercises, tutorSystem } from '../js/lib/tutor.js';
import { DICTIONARIES } from '../js/i18n.js';
import { addVocabulary, dueCards, reviewCard, recordLesson, completedKeys, streakDays, addClips, listClips, todayEpochDay } from '../js/lib/store.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const LANGUAGES = ['en', 'de', 'ru'];
const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

function readJson(path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

function loadCourseFromDisk(language) {
  const base = `courses/${language}/`;
  const meta = readJson(`${base}meta.json`);
  const levels = CEFR.map((c) => readJson(`${base}${c.toLowerCase()}.json`));
  const stories = readJson(`${base}stories.json`);
  return buildCourse({ meta, levels, stories });
}

// ---- text matching --------------------------------------------------------

test('normalize folds case, umlauts, accents and punctuation like the Android app', () => {
  assert.equal(normalize('Müde!'), 'muede');
  assert.equal(normalize("don't"), 'dont');
  assert.equal(normalize('Привет, мир!'), 'привет мир');
  assert.equal(normalize('Ёлка'), 'елка');
  assert.equal(normalize('Straße'), 'strasse');
});

test('similarity tolerates small typos and matchesAny uses the threshold', () => {
  assert.equal(similarity('Hello', 'hello!'), 1);
  assert.ok(similarity('hello', 'helo') >= 0.8);
  assert.equal(matchesAny('Good morning', ['Good morning', 'Hi']), true);
  assert.equal(matchesAny('banana', ['Good morning']), false);
});

test('wordOverlap counts matched target words', () => {
  assert.equal(wordOverlap('I want a big sandwich', 'I want a big sandwich'), 1);
  assert.equal(wordOverlap('want sandwich', 'I want a big sandwich'), 0.4);
});

// ---- grading and rewards --------------------------------------------------

test('choice and fill are graded by option index', () => {
  const exercise = { type: 'choice', instruction: 'x', prompt: 'p', options: ['a', 'b'], answer: 1 };
  assert.equal(isCorrect(exercise, { kind: 'choice', index: 1 }), true);
  assert.equal(isCorrect(exercise, { kind: 'choice', index: 0 }), false);
  assert.equal(isCorrect(exercise, null), false);
  assert.equal(correctAnswerText(exercise), 'b');
});

test('reorder requires the words in the right order', () => {
  const exercise = { type: 'reorder', instruction: 'x', words: ['home', 'go', 'I'], answer: 'I go home' };
  assert.equal(isCorrect(exercise, { kind: 'words', words: ['I', 'go', 'home'] }), true);
  assert.equal(isCorrect(exercise, { kind: 'words', words: ['go', 'I', 'home'] }), false);
});

test('translate and listen accept close typed answers', () => {
  const exercise = { type: 'translate', instruction: 'x', prompt: 'p', accepted: ['Where is the station?'] };
  assert.equal(isCorrect(exercise, { kind: 'text', value: 'where is the station' }), true);
  assert.equal(isCorrect(exercise, { kind: 'text', value: 'hello' }), false);
});

test('match needs every pair', () => {
  const exercise = {
    type: 'match', instruction: 'x',
    pairs: [{ left: 'dog', right: 'Hund' }, { left: 'cat', right: 'Katze' }],
  };
  assert.equal(isCorrect(exercise, { kind: 'pairs', map: { dog: 'Hund', cat: 'Katze' } }), true);
  assert.equal(isCorrect(exercise, { kind: 'pairs', map: { dog: 'Hund' } }), false);
});

test('spoken answers pass on similarity or word overlap', () => {
  assert.equal(isSpokenGood('Здравствуйте очень приятно', 'Здравствуйте, очень приятно познакомиться.'), true);
  assert.equal(isSpokenGood('', 'Hello'), false);
});

test('rewards match the Android rules', () => {
  assert.equal(Rewards.stars(10, 10), 3);
  assert.equal(Rewards.stars(8, 10), 2);
  assert.equal(Rewards.stars(5, 10), 1);
  assert.equal(Rewards.xp(10, 10), 35);
  assert.equal(Rewards.gems(3), 5);
  assert.equal(Rewards.gems(0), 0);
});

// ---- spaced repetition ----------------------------------------------------

test('SM-2 schedules review intervals and resets on failure', () => {
  const fresh = { ease: 2.5, intervalDays: 0, repetitions: 0, dueDay: 100 };
  const first = review(fresh, 'GOOD', 100);
  assert.equal(first.intervalDays, 1);
  const second = review(first, 'GOOD', 101);
  assert.equal(second.intervalDays, 6);
  const failed = review(second, 'AGAIN', 107);
  assert.equal(failed.repetitions, 0);
  assert.equal(failed.dueDay, 108);
  assert.equal(review(fresh, 'EASY', 100).intervalDays, 4);
});

// ---- subtitles ------------------------------------------------------------

test('SRT parser strips markup and reads timings', () => {
  const raw = '\uFEFF1\r\n00:00:01,500 --> 00:00:03,250\r\n<i>Hello there</i>\r\n\r\n'
    + '2\n00:01:00.000 --> 00:01:02.000\n{\\an8}Second line\nwith two rows\n';
  const cues = parseSrt(raw);
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], { index: 1, startMs: 1500, endMs: 3250, text: 'Hello there' });
  assert.equal(cues[1].startMs, 60000);
  assert.equal(cues[1].text, 'Second line with two rows');
});

test('SRT parser skips cues that are too long or empty', () => {
  const long = 'x'.repeat(200);
  assert.equal(parseSrt(`1\n00:00:01,000 --> 00:00:02,000\n${long}\n`).length, 0);
  assert.equal(parseSrt(`1\n00:00:02,000 --> 00:00:01,000\nBackwards\n`).length, 0);
});

// ---- learning path --------------------------------------------------------

test('lessons unlock strictly one after another', () => {
  const course = loadCourseFromDisk('en');
  const path = learningPath(course);
  assert.ok(path.length >= 24, 'expected at least 24 lessons');
  const none = new Set();
  assert.deepEqual([...unlockedKeys(path, none)], [path[0].key]);
  const afterFirst = unlockedKeys(path, new Set([path[0].key]));
  assert.equal(afterFirst.has(path[1].key), true);
  assert.equal(afterFirst.has(path[2].key), false);
  assert.equal(nextLesson(path, new Set([path[0].key])).key, path[1].key);
  assert.equal(nextLesson(path, new Set(path.map((ref) => ref.key))), null);
});

// ---- shipped content ------------------------------------------------------

for (const language of LANGUAGES) {
  test(`${language} course: every level, unique lesson ids and valid exercises`, () => {
    const course = loadCourseFromDisk(language);
    assert.equal(course.language, language);
    assert.equal(course.levels.length, 6);
    course.levels.forEach((level, i) => assert.equal(level.cefr, CEFR[i], 'level file matches its cefr'));

    const ids = learningPath(course).map((ref) => ref.key);
    assert.equal(new Set(ids).size, ids.length, 'lesson ids must be unique');

    for (const level of course.levels) {
      for (const unit of level.units) {
        assert.ok(unit.lessons.length > 0, `${unit.id} has lessons`);
        for (const lesson of unit.lessons) {
          assert.ok(lesson.exercises.length > 0, `${lesson.id} has exercises`);
          for (const ex of lesson.exercises) {
            const where = `${lesson.id}: ${ex.instruction}`;
            assert.ok(ex.instruction?.trim(), `instruction in ${where}`);
            if (ex.type === 'choice' || ex.type === 'fill') {
              assert.ok(ex.answer >= 0 && ex.answer < ex.options.length, `answer index in ${where}`);
              assert.equal(new Set(ex.options).size, ex.options.length, `duplicate options in ${where}`);
            }
            if (ex.type === 'fill') assert.ok(ex.sentence.includes('___'), `blank in ${where}`);
            if (ex.type === 'reorder') {
              const pool = ex.words.flatMap((w) => normalize(w).split(' ')).filter(Boolean).sort();
              const answer = normalize(ex.answer).split(' ').filter(Boolean).sort();
              assert.deepEqual(pool, answer, `words build the answer in ${where}`);
            }
            if (ex.type === 'match') {
              assert.ok(ex.pairs.length >= 2, `at least two pairs in ${where}`);
              assert.equal(new Set(ex.pairs.map((p) => p.left)).size, ex.pairs.length, `unique left in ${where}`);
              assert.equal(new Set(ex.pairs.map((p) => p.right)).size, ex.pairs.length, `unique right in ${where}`);
            }
            if (ex.type === 'translate' || ex.type === 'listen') {
              assert.ok(ex.accepted.some((a) => a.trim()), `accepted answer in ${where}`);
            }
            if (ex.type === 'listen') assert.ok(ex.audio.trim(), `audio in ${where}`);
            if (ex.type === 'speak') assert.ok(ex.target.trim() && ex.translation.trim(), `speak text in ${where}`);
          }
        }
      }
    }
  });

  test(`${language} stories: one per level, valid answers and lowercase glossary keys`, () => {
    const course = loadCourseFromDisk(language);
    assert.equal(course.stories.length, 6);
    assert.deepEqual(course.stories.map((s) => s.cefr), CEFR);
    for (const story of course.stories) {
      assert.ok(story.text.trim(), `${story.id} has text`);
      for (const question of story.questions) {
        assert.ok(question.answer >= 0 && question.answer < question.options.length, `answer in ${story.id}`);
      }
      for (const key of Object.keys(story.glossary)) {
        assert.equal(key, key.toLowerCase(), `glossary key "${key}" in ${story.id} must be lowercase`);
      }
    }
  });
}

test('validateExercises rejects malformed AI output', () => {
  const good = [{ type: 'choice', instruction: 'x', prompt: 'p', options: ['a', 'b'], answer: 0 }];
  assert.equal(validateExercises(good).length, 1);
  assert.throws(() => validateExercises([{ type: 'choice', instruction: 'x', prompt: 'p', options: ['a'], answer: 3 }]), TutorError);
  assert.throws(() => validateExercises([{ type: 'essay', instruction: 'x' }]), TutorError);
  assert.throws(() => validateExercises([]), TutorError);
});

// ---- AI tutor client ------------------------------------------------------

test('chat sends the browser access header and returns the text reply', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Hello!' }] }), { status: 200 });
  };
  const reply = await chat({ apiKey: 'k', model: 'm', system: 's', messages: [{ role: 'user', content: 'hi' }], fetchImpl });
  assert.equal(reply, 'Hello!');
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(seen.init.headers['x-api-key'], 'k');
});

test('chat reports API and network errors as TutorError', async () => {
  const apiError = async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 });
  await assert.rejects(chat({ apiKey: 'k', model: 'm', system: 's', messages: [], fetchImpl: apiError }), (e) => e instanceof TutorError && e.message === 'bad key');
  const offline = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(chat({ apiKey: 'k', model: 'm', system: 's', messages: [], fetchImpl: offline }), TutorError);
});

test('generateExercises strips code fences and validates the result', async () => {
  const json = '```json\n[{"type":"speak","instruction":"Say it","target":"Hallo","translation":"Salom"}]\n```';
  const fetchImpl = async () => new Response(JSON.stringify({ content: [{ type: 'text', text: json }] }), { status: 200 });
  const list = await generateExercises({ apiKey: 'k', model: 'm', language: 'de', cefr: 'A1', topic: 'Travel', fetchImpl });
  assert.equal(list[0].type, 'speak');
});

test('tutor system prompt names the language and level', () => {
  const prompt = tutorSystem('ru', 'B2');
  assert.match(prompt, /Russian teacher/);
  assert.match(prompt, /CEFR level B2/);
});

// ---- store ----------------------------------------------------------------

test('lesson results, streaks and vocabulary are stored per language', () => {
  const today = todayEpochDay();
  const rewards = recordLesson('en', 'en/test-lesson', { correct: 9, total: 10, minutes: 3 }, today);
  assert.equal(rewards.stars, 2);
  assert.ok(completedKeys('en').has('en/test-lesson'));
  assert.equal(completedKeys('de').has('en/test-lesson'), false);
  assert.ok(streakDays(today) >= 1);

  addVocabulary('en', [['station', 'vokzal'], ['station', 'vokzal'], ['', 'skip']], today);
  const due = dueCards('en', 50, today).filter((card) => card.front === 'station');
  assert.equal(due.length, 1, 'duplicates are skipped');
  reviewCard(due[0].id, 'EASY', today);
  assert.equal(dueCards('en', 50, today).some((card) => card.front === 'station'), false);
});

test('imported clips replace the earlier import from the same source', () => {
  addClips('en', 'Movie', [{ text: 'one', startMs: 0, endMs: 1000 }]);
  addClips('en', 'Movie', [{ text: 'two', startMs: 0, endMs: 1000 }, { text: 'three', startMs: 1000, endMs: 2000 }]);
  const texts = listClips('en').filter((clip) => clip.sourceTitle === 'Movie').map((clip) => clip.text);
  assert.deepEqual(texts, ['two', 'three']);
});

// ---- translations ---------------------------------------------------------

test('every translated string used in the code exists in English and Uzbek', () => {
  const jsDir = join(root, 'js');
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.js') && entry.name !== 'i18n.js') files.push(path);
    }
  };
  walk(jsDir);
  const used = new Set();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bt\(\s*['"]([a-z][a-z0-9_]*)['"]/g)) used.add(match[1]);
    for (const match of source.matchAll(/['"]((?:nav|stat|learn|lesson|read|play|clips|tutor|profile|summary|common)_[a-z0-9_]+)['"]/g)) used.add(match[1]);
  }
  for (let i = 0; i < 6; i++) used.add(`play_topic_${i}`);
  for (const key of used) {
    assert.ok(key in DICTIONARIES.en, `missing English text: ${key}`);
    assert.ok(key in DICTIONARIES.uz, `missing Uzbek text: ${key}`);
  }
  assert.ok(used.size > 50);
});
