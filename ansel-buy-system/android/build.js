// Android ilovasini yig'adi: Ansel-Buy-System.html + telefon qobig'i (src/, res/) = bitta APK.
// Kutubxona va Gradle yo'q, faqat JDK (17 yoki yangi) va Android SDK: platforms;android-36, build-tools;36.0.0.
//
//   ANDROID_HOME=~/Android/Sdk node android/build.js            odamlarga beriladigan ../Ansel-Buy-System.apk
//   ANDROID_HOME=~/Android/Sdk node android/build.js --debug    out/ ichida sinov APK: sahifasini kompyuterdan tekshirsa bo'ladi
//
// Imzo kaliti repoda yo'q (repo ochiq). Uning joyi: ANSEL_KEY=/yo'l/ansel-buy-system.jks, paroli: ANSEL_KEY_PASSWORD.
// Har versiya aynan shu kalit bilan imzolanadi, boshqasi bilan imzolangani eski ilova ustiga o'rnatilmaydi.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('../build.js');
const { version } = require('../package.json');

const HERE = __dirname;
const OUT = path.join(HERE, 'out');
const debug = process.argv.includes('--debug');
const env = (name) => { if (!process.env[name]) throw new Error(`${name} berilmagan (android/build.js boshidagi izohga qarang)`); return process.env[name]; };

const sdk = env('ANDROID_HOME');
const tools = path.join(sdk, 'build-tools', '36.0.0');
const platform = path.join(sdk, 'platforms', 'android-36', 'android.jar');
const run = (name, ...args) => execFileSync(name, args, { cwd: OUT, stdio: ['ignore', 'inherit', 'inherit'] });
const tool = (name, ...args) => run(path.join(tools, name), ...args);
const filesIn = (dir) => fs.readdirSync(dir, { recursive: true }).map((name) => path.join(dir, name)).filter((file) => fs.statSync(file).isFile());

fs.rmSync(OUT, { recursive: true, force: true });
for (const dir of ['assets', 'classes']) fs.mkdirSync(path.join(OUT, dir), { recursive: true });
fs.writeFileSync(path.join(OUT, 'assets', 'index.html'), build());

// 2.1.0 -> 20100: telefon yangi versiyani shu raqamning kattaligidan biladi
const [major, minor, patch] = version.split('.').map(Number);
const code = major * 10000 + minor * 100 + patch;

tool('aapt2', 'compile', '--dir', path.join(HERE, 'res'), '-o', 'res.zip');
tool('aapt2', 'link', '-o', 'app.apk', '-I', platform, '--manifest', path.join(HERE, 'AndroidManifest.xml'), '-A', 'assets', 'res.zip',
  '--min-sdk-version', '24', '--target-sdk-version', '36', '--version-code', String(code), '--version-name', version, ...(debug ? ['--debug-mode'] : []));
run('javac', '--release', '11', '-encoding', 'UTF-8', '-Xlint:-options', '-classpath', platform, '-d', 'classes', ...filesIn(path.join(HERE, 'src')));
tool('d8', '--release', '--min-api', '24', '--lib', platform, '--output', '.', ...filesIn(path.join(OUT, 'classes')));
run('jar', '--update', '--no-manifest', '--file', 'app.apk', 'classes.dex');
tool('zipalign', '4', 'app.apk', 'aligned.apk');

let key = [process.env.ANSEL_KEY, 'env:ANSEL_KEY_PASSWORD'];
if (debug) {
  run('keytool', '-genkeypair', '-keystore', 'sinov.jks', '-storepass', 'sinovkaliti', '-alias', 'sinov', '-keyalg', 'RSA', '-validity', '10000', '-dname', 'CN=Sinov');
  key = [path.join(OUT, 'sinov.jks'), 'pass:sinovkaliti'];
} else { env('ANSEL_KEY'); env('ANSEL_KEY_PASSWORD'); }
const apk = debug ? path.join(OUT, `Ansel-Buy-System-${version}-sinov.apk`) : path.join(HERE, '..', 'Ansel-Buy-System.apk');
tool('apksigner', 'sign', '--ks', key[0], '--ks-pass', key[1], '--v4-signing-enabled', 'false', '--out', apk, 'aligned.apk');
tool('apksigner', 'verify', '--print-certs', apk);
console.log(`${apk}: ${Math.round(fs.statSync(apk).size / 1024)} KB, versiya ${version} (${code})`);
