# Publishing LinguaPath to Google Play — checklist

Application ID: `com.linguapath.app` · versionCode `1` · versionName `1.0.0` · minSdk 26 · targetSdk 35.

Items marked **(you)** need your Google account, your signature, or your
machine. Everything else is in the repo.

## 1. Backend (before the first release)

1. **(you)** Create a Supabase project for LinguaPath. Do not reuse an
   unrelated project.
2. Apply the two migrations in `linguapath-backend/supabase/migrations/` in
   filename order (see `linguapath-backend/README.md`).
3. **(you)** Put the project URL and anon key in `linguapath-android/local.properties`:
   ```properties
   supabase.url=https://<project-ref>.supabase.co
   supabase.anonKey=<anon key>
   ```
   These are read at build time (`BuildConfig`) and are never committed.
4. Run the database test once: `LP_DATABASE_URL=… bash linguapath-backend/scripts/test-db.sh`.

## 2. Upload signing key (one time, on your machine)

Google Play App Signing is used: you keep an **upload key**, and Google signs
the app for users.

```bash
keytool -genkeypair -v -keystore ~/linguapath-upload.keystore \
  -alias linguapath-upload -keyalg RSA -keysize 2048 -validity 10000
```

**(you)** Back up the keystore and both passwords somewhere safe (password
manager + offline copy). If you lose the upload key you need a Google support
reset.

Create `linguapath-android/keystore.properties` (git-ignored):

```properties
storeFile=/absolute/path/to/linguapath-upload.keystore
storePassword=…
keyAlias=linguapath-upload
keyPassword=…
```

Without this file the release build is produced **unsigned**, which Play will
not accept.

## 3. Build the release bundle

Bump `versionCode` in `app/build.gradle.kts` for every upload (2, 3, …).

```bash
cd linguapath-android
./gradlew :app:testDebugUnitTest      # must pass
./gradlew :app:bundleRelease          # R8 minify + shrink are on
```

Output: `app/build/outputs/bundle/release/app-release.aab`.
Check the bundle is signed (`jarsigner -verify -verbose -certs app-release.aab`
should say "jar verified"). Test the release build on a device once before
uploading, because R8 can strip code the app needs. The Kotlinx-serialization
keep rules are already in `proguard-rules.pro`.

## 4. Google Play Console

1. **(you)** Register a developer account at https://play.google.com/console
   (one-time US$25 fee). Personal accounts created after late 2023 must run a
   closed test with at least 12 testers for 14 continuous days before
   production access. Check the current requirement on the sign-up screen,
   since it changes.
2. Create the app: name `LinguaPath`, default language English (United States),
   app, free.
3. Opt in to **Play App Signing** and upload the `.aab`.
4. Complete the **Dashboard** declarations: privacy policy URL, app access
   (ranking and AI tutor need no login; tell reviewers that the AI tutor
   needs a user-supplied API key, and that the ranking works without one),
   ads (No), content rating questionnaire, target audience (13+ recommended),
   news app (No), government app (No), data safety (see below).
5. **Store listing:** use `play-store/STORE_LISTING.md`. Upload graphics:
   app icon 512×512 PNG, feature graphic 1024×500 PNG, at least 2 phone
   screenshots (16:9 or 9:16, min 320 px side). Take them from a real device
   or an emulator running the app; do not use mock-ups.
6. Start with an **Internal testing** release, then Closed, then Production.

## 5. Data safety answers (matches the code)

| Question | Answer |
|---|---|
| Does the app collect or share user data? | Yes (optional ranking data and AI tutor requests). |
| Data encrypted in transit? | Yes (HTTPS only; app sends to `api.anthropic.com` and the Supabase project). |
| Users can request deletion? | Yes: "Delete my ranking data" in Profile removes the server player and its scores; uninstall removes local data. |
| **Personal info → Name / User IDs** | Collected. A default nickname is created on first launch (changeable, public) and a random device token (stored on the server only as a hash). Used for app functionality (energy and ranking). Not shared with third parties for ads. |
| **App activity → In-app actions** | Collected: lesson accuracy, XP, energy and VIP status. Used for app functionality. |
| **Voice or sound** | The microphone is used for speaking practice through Android's speech recognizer. The app does not record or store audio itself. Declare it as processed by the system speech service, and verify this against the speech service your devices use. |
| **Messages / AI tutor text** | Lesson text you type or speak to the AI tutor is sent to Anthropic using the API key you enter; declare it as shared with a processor for app functionality. |
| Ads / analytics SDKs | None included. |

Re-check this table if you add any SDK (Firebase, ads, crash reporting).

## 6. Content rating and policy items

- Rating questionnaire: no violence, no sexual content, no gambling. The
  ranking shows user-entered nicknames, so answer "users can interact or
  share" = **Yes**. The resulting rating may be higher than "Everyone"; use
  what the questionnaire returns.
- User-generated content: nicknames are public. The app has a report button
  on each player (reasons: spam, offensive name, impersonation), a "Leave the
  ranking" option, and server-side nickname checks (length, characters,
  reserved names). Reports land in `player_reports` in Supabase; review them
  regularly, because Play expects you to act on them.
- Permissions used: `INTERNET`, `RECORD_AUDIO` (speaking practice only). No
  location, contacts, storage, or background access.

## 7. Privacy policy

Host `play-store/privacy-policy.html` on any HTTPS address you control (for
example GitHub Pages from this repo). Replace the `[CONTACT EMAIL]` and
`[DATE]` placeholders, then paste the URL in the Play Console.

## Before you press "Send for review"

- [ ] `versionCode` incremented, `.aab` signed (`jarsigner -verify`).
- [ ] `local.properties` and `keystore.properties` are **not** in git (`git status`).
- [ ] Ranking tested on a real device: join, submit a lesson, see it in the
      leaderboard, report, leave.
- [ ] Offline behaviour: app still works without the network; ranking shows
      "network" error only.
- [ ] Privacy policy URL opens without login.
- [ ] Supabase: public sign-up is off and the administrator account exists (see `linguapath-backend/README.md`).
- [ ] No in-app purchase is sold yet: VIP is granted by the administrator. If you add Play Billing subscriptions, declare them in the Play Console and verify each purchase on the server before granting VIP.
