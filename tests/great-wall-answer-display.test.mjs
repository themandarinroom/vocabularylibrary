// Build the Great Wall: answer display (original / English). Pure rules and source checks;
// the in-browser behaviour is covered by the Great Wall browser harness (work/great-wall-answer-display).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DISPLAY, meaningKey, ambiguousMeanings, originalContent, cardContent, toggleLabel, meaningSize } from '../tools/great-wall/answer-display.mjs';
import { createWallGame } from '../tools/great-wall/game.mjs';
import { buildQuestion } from '../tools/listening-core/rounds.mjs';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const seeded = (seed = 11) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const word = (i, extra = {}) => ({ key: `k${i}`, chinese: `字${i}`, english: `word ${i}`, image: `https://x/${i}.png`, aiEnabled: true, ...extra });
const byMeaning = item => meaningKey(item.english);

test('the original display is the default and the toggle names the display it switches to', () => {
  const app = read('tools/great-wall/app.mjs'), html = read('tools/great-wall/index.html');
  assert.match(app, /let display = DISPLAY\.ORIGINAL;/);
  for (const originals of [['picture', 'picture'], ['chinese', 'chinese'], ['picture', 'chinese']]) assert.equal(toggleLabel(DISPLAY.ORIGINAL, originals), 'English');
  assert.equal(toggleLabel(DISPLAY.ENGLISH, ['picture', 'picture', 'picture']), 'Pictures');
  assert.equal(toggleLabel(DISPLAY.ENGLISH, ['chinese', 'chinese']), 'Chinese');
  assert.equal(toggleLabel(DISPLAY.ENGLISH, ['picture', 'chinese']), 'Original');
  assert.match(html, /<button id="display-toggle" type="button" class="display-toggle" aria-controls="choices" aria-label="Show English">English<\/button>/);
  // Visible label without "Show"; the accessible name keeps the action and contains the visible word.
  assert.match(app, /function setToggleLabel\(label\) \{ \$\('display-toggle'\)\.textContent = label; \$\('display-toggle'\)\.setAttribute\('aria-label', `Show \$\{label\}`\); \}/);
  // Placed straight after the answer choices, before "Change words or level".
  const choices = html.indexOf('id="choices"'), toggle = html.indexOf('id="display-toggle"'), change = html.indexOf('id="change-set"');
  assert(choices < toggle && toggle < change);
});

test('English display shows each stored English meaning; Pictures display shows each picture', () => {
  const items = [word(1), word(2), word(3)];
  for (const item of items) {
    assert.equal(cardContent(item, { questionMode: 'picture', display: DISPLAY.ORIGINAL }), 'picture');
    assert.equal(cardContent(item, { questionMode: 'picture', display: DISPLAY.ENGLISH }), 'english');
  }
});

test('the stored English text is shown as is (no rewriting of case or punctuation)', () => {
  const app = read('tools/great-wall/app.mjs');
  assert.match(app, /meaning\.textContent = item\.english;/);
  assert.doesNotMatch(app, /english\.(toLowerCase|toUpperCase|replace)\(/);
});

test('switching display is presentation only: no new question, no reshuffle, no state change', () => {
  const app = read('tools/great-wall/app.mjs');
  const toggle = app.slice(app.indexOf('function toggleDisplay()'), app.indexOf('function renderGame()'));
  const apply = app.slice(app.indexOf('function applyDisplay()'), app.indexOf('function toggleDisplay()'));
  for (const forbidden of ['game.answer', 'game.place', 'renderChoices', 'renderGame', 'player.', 'stopAudio', 'guard.', 'startGame', 'later(', 'clearTimers', '.disabled', 'replaceChildren', 'feedback(']) {
    assert(!toggle.includes(forbidden), `toggleDisplay must not use ${forbidden}`);
    assert(!apply.includes(forbidden), `applyDisplay must not use ${forbidden}`);
  }
  // The game object has no display state at all.
  const game = createWallGame({ pool: [1, 2, 3, 4, 5].map(i => word(i)), level: 'challenge', random: seeded(3), meaningKey: byMeaning });
  assert.equal(Object.keys(game.state).includes('display'), false);
});

test('the toggle is not a Listen tap and is locked during a Listening Break', () => {
  const app = read('tools/great-wall/app.mjs');
  assert.match(app, /\$\('display-toggle'\)\.addEventListener\('click', toggleDisplay\);/);
  const toggle = app.slice(app.indexOf('function toggleDisplay()'), app.indexOf('function renderGame()'));
  assert.match(toggle, /if \(!game \|\| onBreak\(\)\) return;/);
  // The toggle sits inside #main, which the existing break makes inert.
  const html = read('tools/great-wall/index.html');
  assert(html.indexOf('id="display-toggle"') > html.indexOf('<main id="main">') && html.indexOf('id="display-toggle"') < html.indexOf('</main>'));
});

test('display carries over to later questions and Build Again; a game from the setup screen starts with Pictures', () => {
  const app = read('tools/great-wall/app.mjs');
  assert.match(app, /if \(!keepDisplay\) display = DISPLAY\.ORIGINAL;/);
  assert.match(app, /\$\('build-again'\)\.addEventListener\('click', \(\) => startGame\(\{ keepDisplay: true \}\)\)/);
  assert.match(app, /\$\('start'\)\.addEventListener\('click', \(\) => \{\n  startGame\(\);/);
  // Every rendered question applies the current display.
  const render = app.slice(app.indexOf('function renderChoices()'), app.indexOf('function applyDisplay()'));
  assert.match(render, /applyDisplay\(\);\n\}/);
});

test('a word without a picture stays playable: Chinese characters by default (as before), English in English display', () => {
  const pool = [word(1, { image: '' }), word(2), word(3), word(4)];
  const seen = new Set();
  for (let seed = 1; seed < 80; seed++) {
    const question = buildQuestion({ pool, targetKey: 'k1', choices: 3, random: seeded(seed * 104729), meaningKey: byMeaning });
    assert.equal(question.targetKey, 'k1');
    assert.equal(question.mode, 'hanzi', 'no mix of pictures and text in one question');
    for (const key of question.options) {
      const item = pool.find(entry => entry.key === key);
      assert.equal(cardContent(item, { questionMode: question.mode, display: DISPLAY.ORIGINAL }), 'chinese');
      assert.equal(cardContent(item, { questionMode: question.mode, display: DISPLAY.ENGLISH }), 'english');
    }
    question.options.forEach(key => seen.add(key));
  }
  assert.equal(seen.size, 4);
  // As a target it is asked like any other word (every word comes up once per round of the bag).
  const game = createWallGame({ pool, level: 'medium', random: seeded(5), meaningKey: byMeaning });
  const asked = new Set();
  for (let round = 0; round < 4; round++) {
    asked.add(game.state.question.targetKey);
    assert.equal(game.answer(game.state.question.targetKey), 'correct');
    game.place(game.legalSlots()[0]);
  }
  assert(asked.has('k1'), 'the picture-less word is asked');
  // When too few words have pictures, it is also used as a distractor (existing rule: pictures preferred).
  const sparse = [word(1, { image: '' }), word(2), word(3, { image: '' })];
  const used = new Set();
  for (let seed = 1; seed < 40; seed++) buildQuestion({ pool: sparse, targetKey: 'k2', choices: 2, random: seeded(seed * 104729), meaningKey: byMeaning }).options.forEach(key => used.add(key));
  assert(used.has('k1') && used.has('k3'));
  assert.equal(originalContent('picture'), 'picture'); assert.equal(originalContent('hanzi'), 'chinese');
  // The catalogue never drops a word only because it has no picture.
  assert.doesNotMatch(read('tools/listening-core/vocabulary.mjs'), /if \(!item\.image\)|image\) continue/);
});

test('switching back restores each original; missing English keeps the original', () => {
  const item = word(9);
  for (const questionMode of ['picture', 'hanzi']) {
    const original = cardContent(item, { questionMode, display: DISPLAY.ORIGINAL });
    assert.equal(cardContent(item, { questionMode, display: DISPLAY.ENGLISH }), 'english');
    assert.equal(cardContent(item, { questionMode, display: DISPLAY.ORIGINAL }), original);
  }
  const noEnglish = word(1, { english: '' });
  assert.equal(cardContent(noEnglish, { questionMode: 'picture', display: DISPLAY.ENGLISH }), 'picture');
  assert.equal(cardContent(noEnglish, { questionMode: 'hanzi', display: DISPLAY.ENGLISH }), 'chinese');
});

test('identical English meanings are never offered together when the pool allows it', () => {
  // 日 / 太阳 = "sun" and 月 / 月亮 = "moon" (Year 1 Nature I) — with different pictures.
  const pool = [
    word(1, { chinese: '日', english: 'sun' }), word(2, { chinese: '太阳', english: 'Sun.' }),
    word(3, { chinese: '月', english: 'moon' }), word(4, { chinese: '月亮', english: 'moon' }),
    word(5, { chinese: '星星', english: 'star' }), word(6, { chinese: '云', english: 'cloud' })
  ];
  assert.equal(meaningKey('Sun.'), meaningKey('sun'));
  assert.equal(meaningKey('Hello!'), meaningKey('hello'));
  assert.notEqual(meaningKey('Excuse me. (sorry to bother you)'), meaningKey('Excuse me. (may I ask…)'));
  for (let seed = 1; seed < 300; seed++) for (const target of pool) for (const choices of [2, 3, 4]) {
    const question = buildQuestion({ pool, targetKey: target.key, choices, random: seeded(seed), meaningKey: byMeaning });
    const meanings = question.options.map(key => byMeaning(pool.find(item => item.key === key)));
    assert.equal(new Set(meanings).size, meanings.length, `seed ${seed}: ${meanings}`);
    assert.equal(question.mode, 'picture');
  }
});

test('without meaningKey the shared question rules are unchanged (same options for the same random)', () => {
  const pool = [1, 2, 3, 4, 5, 6].map(i => word(i, { english: 'same' }));
  for (let seed = 1; seed < 50; seed++) {
    const a = buildQuestion({ pool, targetKey: 'k2', choices: 4, random: seeded(seed) });
    assert.equal(a.options.length, 4);
    assert(a.options.includes('k2'));
  }
});

test('a pool with too few different meanings still plays; the duplicate card keeps its picture', () => {
  const pool = [word(1, { english: 'koala' }), word(2, { english: 'koala' })];
  const question = buildQuestion({ pool, targetKey: 'k1', choices: 2, random: seeded(2), meaningKey: byMeaning });
  assert.equal(question.options.length, 2);
  const items = question.options.map(key => pool.find(item => item.key === key));
  const ambiguous = ambiguousMeanings(items);
  assert.equal(ambiguous.size, 2);
  for (const item of items) assert.equal(cardContent(item, { questionMode: 'picture', display: DISPLAY.ENGLISH, ambiguous }), 'picture');
});

test('the game passes the English-meaning safeguard into every question', () => {
  assert.match(read('tools/great-wall/app.mjs'), /createWallGame\(\{ pool, level, brokenImages, meaningKey: item => meaningKey\(item\.english\) \}\)/);
  const pool = [word(1, { english: 'sun' }), word(2, { english: 'sun' }), word(3, { english: 'moon' }), word(4, { english: 'star' })];
  for (let seed = 1; seed < 60; seed++) {
    const game = createWallGame({ pool, level: 'medium', random: seeded(seed), meaningKey: byMeaning });
    const meanings = game.state.question.options.map(key => pool.find(item => item.key === key).english);
    assert.equal(new Set(meanings).size, 3);
  }
});

test('long English meanings get a smaller, wrapping type size inside the same card', () => {
  assert.equal(meaningSize('cat'), 'short');
  assert.equal(meaningSize('Chinese New Year'), 'medium');
  assert.equal(meaningSize('playing Australian rules football'), 'long');
  const css = read('tools/great-wall/styles.css');
  assert.match(css, /\.choice \.meaning\{max-width:100%;[^}]*text-align:center;[^}]*overflow-wrap:break-word/);
  assert.match(css, /\.display-toggle\{[^}]*min-height:48px;min-width:120px;[^}]*border:0;[^}]*background:none;box-shadow:none;color:var\(--deep\);[^}]*font-weight:400/);
  assert.doesNotMatch(css, /\.display-toggle:active/);
  assert.match(css, /button:focus-visible[^{]*\{outline:4px solid #e09b16/);
  // Chinese-character cards size to their text: both texts keep their space so switching never resizes a card.
  assert.match(css, /\.choices:not\(\.mode-picture\) \.choice\{display:grid;place-items:center\}\.choices:not\(\.mode-picture\) \.choice>\*\{grid-area:1\/1\}\.choice \.off\{visibility:hidden\}/);
  assert.match(read('tools/great-wall/app.mjs'), /node\.classList\.toggle\('off', textCards && kind !== own\);/);
  // Pictures are never cropped or stretched.
  assert.match(css, /\.choice img\{[^}]*object-fit:contain/);
});

test('no Pinyin is shown; Chinese characters appear only as the original display of picture-less questions', () => {
  const app = read('tools/great-wall/app.mjs');
  const render = app.slice(app.indexOf('function renderChoices()'), app.indexOf('function applyDisplay()'));
  assert.doesNotMatch(render, /pinyin/i);
  assert.match(render, /if \(question\.mode !== 'picture'\) \{\n      const word = document\.createElement\('span'\); word\.className = 'hanzi'/);
});

test('v0.2.1: no instruction text under Listen in any display', () => {
  const html = read('tools/great-wall/index.html'), app = read('tools/great-wall/app.mjs');
  assert.doesNotMatch(html, /id="prompt"/);
  const question = html.slice(html.indexOf('<div id="question-area">'), html.indexOf('<div id="place-area"'));
  assert.doesNotMatch(question, /<p\b/, 'nothing but Listen, the cards and the toggle');
  assert.doesNotMatch(app, /\$\('prompt'\)|matching (picture|meaning|word|answer)|Tap Listen to hear your first word/);
});

test('v0.2.1: a wrong answer shows no message and never marks, fades or disables a card', () => {
  const app = read('tools/great-wall/app.mjs'), css = read('tools/great-wall/styles.css');
  assert.doesNotMatch(app, /Not quite|'incorrect'\)|classList\.add\('tried'\)|tried/);
  assert.doesNotMatch(css, /\.tried/);
  const handler = app.slice(app.indexOf("} else if (outcome === 'incorrect' || outcome === 'repeat') {"), app.indexOf('let lastInput'));
  for (const forbidden of ['feedback(', 'renderChoices', '.disabled', 'game.place', 'player.', 'later(']) assert(!handler.includes(forbidden), forbidden);
  assert.match(app, /button\.disabled = !heardOnce;/);
  assert.match(app, /button\.disabled = false; \}\); \}/, 'enableChoices enables every card');
});

test('v0.2.1 version metadata', () => {
  const html = read('tools/great-wall/index.html');
  assert.match(html, /<span class="phase-badge">v0\.2\.1 · Solo<\/span>/);
  assert.match(html, /<span>Great Wall v0\.2\.1 · Dec 2026<\/span>/);
  assert.match(read('tools/great-wall/app.mjs'), /^\/\/ Build the Great Wall v0\.2\.1 /);
  assert.match(read('tools/great-wall/README.md'), /^# Build the Great Wall 听词筑长城 — v0\.2\.1 \(Solo\)/);
});
