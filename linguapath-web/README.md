# LinguaPath Web (PWA)

The iPhone and Android version of LinguaPath. It is a Progressive Web App: plain
HTML, CSS and JavaScript modules with no build step. It runs in Safari on iPhone
and in Chrome on Android, can be added to the Home Screen, and works offline after
the first visit.

Learn English, German or Russian from A1 to C2: lesson path with sequential units,
reading with tap-to-translate, listening and speaking exercises, flashcards with
spaced repetition, subtitle clips from films and cartoons, and an AI tutor.

## Run it locally

```bash
npm test          # unit tests: text matching, grading, SM-2, SRT, course content, translations
npm run e2e       # browser test: full lesson flow and every screen (headless Chromium, iPhone 13 size)
python3 -m http.server 8080   # then open http://localhost:8080
```

`npm run e2e` writes screenshots to `.e2e-output/`.

## Put it on the internet (HTTPS is required)

The service worker, the microphone and "Add to Home Screen" only work over HTTPS
(localhost is also allowed). Any static host works, for example:

- **Netlify Drop**: drag the folder onto app.netlify.com/drop.
- **GitHub Pages**: publish this folder from a branch.
- **Cloudflare Pages**: connect the repository, no build command, output folder `linguapath-web`.

## Install on iPhone

1. Open the HTTPS address in **Safari** (it does not work in Chrome for iOS).
2. Tap **Share** → **Add to Home Screen**.
3. Open LinguaPath from the Home Screen. It runs full screen, like an app.

## Install on Android

Open the address in Chrome and choose **Install app** (or **Add to Home screen**).

## Features and limits

- **Progress** is stored in this browser (`localStorage`, key `linguapath.v1`).
  Clearing website data erases it. Safari can clear storage for sites that are not
  used for a long time; adding the app to the Home Screen reduces this risk.
- **AI tutor and AI practice** call the Anthropic API directly from the browser.
  The learner enters their own API key and a model name in **Profile**. The model
  name is not hard-coded. The key is stored in plain text in this browser's storage,
  so use it only on a device you control. For a public release, put a small server
  proxy in front of the API so the key never reaches the browser.
- **Speech output** (listen buttons) uses the device's voices.
- **Speech input** (tap to speak) uses the Web Speech API. Support varies: it works
  in Chrome on Android and is partial in Safari on iOS. Every speaking exercise has a
  typed answer as a fallback, so lessons never block on the microphone.
- **Languages**: English, German and Russian courses live in `courses/<lang>/`.
  The interface is available in English and Uzbek.

## Project layout

```
index.html, manifest.webmanifest, sw.js   app shell, install metadata, offline cache
css/app.css                               mobile-first styles (safe-area aware)
js/app.js                                 router, tab bar, service worker registration
js/screens/*.js                           Learn, Read, Play, Clips, AI Tutor, Profile, Session
js/lib/*.js                               pure logic: text matching, grading, SM-2, SRT, store, API client
js/exercises.js                           renders the seven exercise types
js/i18n.js                                interface strings (en, uz)
courses/<lang>/                           meta.json, a1..c2.json, stories.json
tests/unit.test.mjs                       node:test unit tests and content validation
tests/e2e.mjs                             Playwright end-to-end test
```

## Adding content

Each `courses/<lang>/<level>.json` holds units, lessons and exercises. Exercise
types: `choice`, `fill`, `translate`, `reorder`, `listen`, `speak`, `match`.
`npm test` checks ids, answer indexes, reorder word counts, match uniqueness and
glossary keys, so run it after every content change.

## Before a store release

The end-to-end test runs in Chromium with iPhone emulation. Test on a real iPhone in
Safari (Home Screen install, microphone, audio playback) before you publish.
