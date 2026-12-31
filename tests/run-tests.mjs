import assert from 'node:assert/strict';
import {
  parseRTTTL,
  updateRTTTLHeader,
  transposeRTTTL,
  formatNoteToken,
  modifyLastNote,
  RTTTLParseError,
} from '../src/parser.js';
import { PRESET_CATEGORIES, PRESET_MAP } from '../src/presets.js';
import { generateRandomRingtone } from '../src/generator.js';
import {
  encodeWav,
  encodeMidi,
  generateArduinoSketch,
  sanitizeFilename,
} from '../src/exporters.js';
import { generateQRMatrix, generateQRSvg } from '../src/qr.js';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.stack || err.message}`);
  }
}

console.log('\n[Parser Tests]');

test('parses all curated presets cleanly with positive durations', () => {
  const all = PRESET_CATEGORIES.flatMap((c) => c.items);
  assert.ok(all.length >= 12, 'expected at least 12 presets');
  for (const preset of all) {
    const song = parseRTTTL(preset.rtttl);
    assert.ok(song.notes.length > 0, `preset ${preset.id} should have notes`);
    assert.ok(song.totalDurationSeconds > 0, `preset ${preset.id} should have positive duration`);
    for (const note of song.notes) {
      assert.equal(
        preset.rtttl.slice(note.start, note.end),
        note.raw,
        `token span mismatch in ${preset.id}`
      );
    }
  }
});

test('uses spec defaults when Defaults section is empty', () => {
  const song = parseRTTTL('EmptyDefaults::c,d,e');
  assert.equal(song.name, 'EmptyDefaults');
  assert.deepEqual(song.defaults, { d: 4, o: 6, b: 63 });
  assert.equal(song.notes[0].pitch, 'C6');
  assert.equal(song.notes[0].durationValue, 4);
});

test('supports dotted notes before and after octave plus dotted pauses', () => {
  const song = parseRTTTL('Dots:d=4,o=5,b=120:4c.5,4c5.,8p.,e.');
  assert.equal(song.notes.length, 4);
  assert.equal(song.notes[0].pitch, 'C5');
  assert.equal(song.notes[0].dotted, true);
  assert.equal(song.notes[1].pitch, 'C5');
  assert.equal(song.notes[1].dotted, true);
  assert.equal(song.notes[1].duration, 0.375);
  assert.equal(song.notes[2].type, 'pause');
  assert.equal(song.notes[2].dotted, true);
  assert.equal(song.notes[3].pitch, 'E5');
  assert.equal(song.notes[3].dotted, true);
});

test('maps European h note to B', () => {
  const song = parseRTTTL('Euro:d=4,o=5,b=120:h,8h6');
  assert.equal(song.notes[0].pitch, 'B5');
  assert.equal(song.notes[1].pitch, 'B6');
});

test('rejects invalid note letter r, double dots, and invalid durations/defaults', () => {
  assert.throws(() => parseRTTTL('Bad:d=4,o=5,b=120:r'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=4,o=5,b=120:4c.5.'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=4,o=5,b=120:4c..5'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=0,o=5,b=120:c'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=4,o=5,b=0:c'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=4,o=5,b=-120:c'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=4,o=9,b=120:c'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=4,o=5,b=abc:c'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:x=1:c'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=4,o=5,b=120:0c'), RTTTLParseError);
  assert.throws(() => parseRTTTL('Bad:d=4,o=5,b=120:p#'), RTTTLParseError);
  assert.throws(() => parseRTTTL('MissingColons'), RTTTLParseError);
});

test('reports exact error character span for invalid note token', () => {
  const bad = 'Test:d=4,o=5,b=120:c,d,4x5,e';
  try {
    parseRTTTL(bad);
    assert.fail('Expected parseRTTTL to throw');
  } catch (err) {
    assert.ok(err instanceof RTTTLParseError);
    assert.equal(err.token, '4x5');
    assert.equal(bad.slice(err.start, err.end), '4x5');
  }
});

test('handles percent signs in titles safely', () => {
  const song = parseRTTTL('100%Retro:d=4,o=5,b=120:c,e,g');
  assert.equal(song.name, '100%Retro');
  assert.equal(song.notes.length, 3);
});

test('updates RTTTL header and transposes octaves cleanly', () => {
  const orig = PRESET_MAP.simpleScale.rtttl;
  const faster = updateRTTTLHeader(orig, { b: 180 });
  const parsedFast = parseRTTTL(faster);
  assert.equal(parsedFast.bpm, 180);
  assert.equal(parsedFast.notes.length, 8);

  const up = transposeRTTTL(orig, 1);
  const parsedUp = parseRTTTL(up);
  assert.equal(parsedUp.defaults.o, 6);
  assert.equal(parsedUp.notes[0].pitch, 'C6');
  assert.equal(parsedUp.notes[7].pitch, 'C7');
});

test('formats note tokens compactly relative to defaults', () => {
  const defaults = { d: 4, o: 5 };
  assert.equal(formatNoteToken({ pitch: 'c', duration: 4, dotted: false, octave: 5, defaults }), 'c');
  assert.equal(formatNoteToken({ pitch: 'c#', duration: 8, dotted: true, octave: 6, defaults }), '8c#6.');
  assert.equal(formatNoteToken({ pitch: 'p', duration: 8, dotted: false, octave: 5, defaults }), '8p');
});

test('modifyLastNote handles authentic 3310 keypad actions (shorter, longer, octave, sharp)', () => {
  let r = 'Phone:d=4,o=5,b=120:c,d';

  let res = modifyLastNote(r, 'shorter');
  assert.equal(res.changed, true);
  assert.equal(res.rtttl, 'Phone:d=4,o=5,b=120:c,8d');

  res = modifyLastNote(res.rtttl, 'longer');
  assert.equal(res.changed, true);
  assert.equal(res.rtttl, 'Phone:d=4,o=5,b=120:c,d');

  res = modifyLastNote(res.rtttl, 'sharp');
  assert.equal(res.changed, true);
  assert.equal(res.rtttl, 'Phone:d=4,o=5,b=120:c,d#');

  res = modifyLastNote(res.rtttl, 'sharp');
  assert.equal(res.changed, true);
  assert.equal(res.rtttl, 'Phone:d=4,o=5,b=120:c,d');

  res = modifyLastNote(res.rtttl, 'octave');
  assert.equal(res.changed, true);
  assert.equal(res.rtttl, 'Phone:d=4,o=5,b=120:c,d6');

  // Non-sharpable E remains unchanged
  const eRes = modifyLastNote('Phone:d=4,o=5,b=120:e', 'sharp');
  assert.equal(eRes.changed, false);
});

console.log('\n[Exporter Tests]');

test('encodeWav produces valid 16-bit mono PCM WAV with clamping', () => {
  const samples = new Float32Array([-1.5, -0.5, 0, 0.5, 1.5]);
  const wav = encodeWav(samples, 44100);
  assert.equal(wav.byteLength, 44 + samples.length * 2);

  const view = new DataView(wav.buffer);
  const ascii = (offset, len) => String.fromCharCode(...wav.slice(offset, offset + len));
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(ascii(36, 4), 'data');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // Mono
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16); // 16-bit
  assert.equal(view.getInt16(44, true), -32768); // Clamped -1.5
  assert.equal(view.getInt16(44 + 4 * 2, true), 32767); // Clamped +1.5
});

test('encodeMidi produces valid SMF Format 0 binary with tempo and End-of-Track', () => {
  const song = parseRTTTL(PRESET_MAP.granVals.rtttl);
  const midi = encodeMidi(song, 'nokia');
  const ascii = (offset, len) => String.fromCharCode(...midi.slice(offset, offset + len));
  const view = new DataView(midi.buffer);

  assert.equal(ascii(0, 4), 'MThd');
  assert.equal(view.getUint32(4, false), 6);
  assert.equal(view.getUint16(8, false), 0); // Format 0
  assert.equal(view.getUint16(10, false), 1); // 1 track
  assert.equal(view.getUint16(12, false), 480); // 480 TPQ
  assert.equal(ascii(14, 4), 'MTrk');
  const trackLen = view.getUint32(18, false);
  assert.equal(midi.byteLength, 22 + trackLen);

  // Ends with FF 2F 00
  assert.deepEqual(Array.from(midi.slice(-3)), [0xff, 0x2f, 0x00]);
});

test('generateArduinoSketch produces runnable C++ melody arrays', () => {
  const song = parseRTTTL('Beep:d=4,o=5,b=120:a4,p,a5');
  const sketch = generateArduinoSketch(song, 8);
  assert.ok(sketch.includes('const int BUZZER_PIN = 8;'));
  assert.ok(sketch.includes('const int NOTE_COUNT = 3;'));
  assert.ok(sketch.includes('440, 0, 880'));
  assert.ok(sketch.includes('tone(BUZZER_PIN'));
});

test('sanitizeFilename strips invalid filename characters', () => {
  assert.equal(sanitizeFilename('100% My/Song:Test!', 'wav'), '100_My_Song_Test.wav');
  assert.equal(sanitizeFilename('   ', '.mid'), 'ringtone.mid');
});

console.log('\n[QR Code Tests]');

test('generateQRMatrix builds valid finder patterns and dark module across short and long URLs', () => {
  const urls = [
    'https://example.com/?ringtone=Test:d=4,o=5,b=120:c,d,e',
    `https://christlc.github.io/ringtoneit/?ringtone=${encodeURIComponent(PRESET_MAP.twinkle.rtttl)}&style=nokia`,
  ];

  for (const url of urls) {
    const { version, size, modules } = generateQRMatrix(url);
    assert.equal(size, version * 4 + 17);
    assert.equal(modules.length, size);
    // Check top-left, top-right, bottom-left finder centers (3,3), (3, size-4), (size-4, 3)
    assert.equal(modules[3][3], 1);
    assert.equal(modules[3][size - 4], 1);
    assert.equal(modules[size - 4][3], 1);
    // Check white inner ring of top-left finder
    assert.equal(modules[1][1], 0);
    // Check dark module at (size - 8, 8)
    assert.equal(modules[size - 8][8], 1);

    const svg = generateQRSvg(url);
    assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'));
    assert.ok(svg.includes(`viewBox="0 0 ${size + 8} ${size + 8}"`));
  }
});

console.log('\n[Generator Tests]');

test('generateRandomRingtone produces valid musical RTTTL across all moods and keys', () => {
  let seed = 42;
  const seededRng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const moods = ['any', 'classic', 'chiptune', 'chime', 'alert'];
  const keysSeen = new Set();
  const stylesSeen = new Set();
  let dottedFound = false;

  for (const mood of moods) {
    for (let i = 0; i < 15; i++) {
      const gen = generateRandomRingtone(mood, seededRng);
      assert.ok(gen.title.length > 0);
      assert.ok(gen.key.length > 0);
      if (mood !== 'any') {
        assert.equal(gen.mood, mood);
      }
      keysSeen.add(gen.key);
      stylesSeen.add(gen.style);

      const parsed = parseRTTTL(gen.rtttl);
      assert.ok(parsed.notes.length >= 8, `expected at least 8 notes in ${gen.rtttl}`);
      assert.ok(parsed.totalDurationSeconds > 1, 'expected positive audible duration');
      if (parsed.notes.some((n) => n.dotted)) dottedFound = true;
    }
  }

  assert.ok(keysSeen.size >= 5, 'expected multiple musical keys');
  assert.ok(stylesSeen.size >= 4, 'expected variety of synth styles');
  assert.equal(dottedFound, true, 'expected dotted rhythms in generated melodies');
});

console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
