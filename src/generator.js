/**
 * Musical algorithmic retro ringtone composer ("Surprise Me").
 * Uses key transposition, chord-progression tone gravity, dotted & syncopated rhythms,
 * broken-chord arpeggios, and A-A'-B-Coda motif variation across 4 distinct moods.
 */

const CHROMATIC = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];

// Semitone intervals from key root
const SCALE_INTERVALS = {
  major: [0, 2, 4, 5, 7, 9, 11],
  majorPent: [0, 2, 4, 7, 9],
  minorPent: [0, 3, 5, 7, 10],
  naturalMinor: [0, 2, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

// Keys that sound bright and clean on monophonic piezo/FM synths
const KEYS = [
  { name: 'C', root: 0 },
  { name: 'D', root: 2 },
  { name: 'E', root: 4 },
  { name: 'F', root: 5 },
  { name: 'G', root: 7 },
  { name: 'A', root: 9 },
  { name: 'Bb', root: 10 },
];

export const GENERATOR_MOODS = [
  { id: 'any', label: 'Any Mood' },
  { id: 'classic', label: 'Classic' },
  { id: 'chiptune', label: '8-Bit' },
  { id: 'chime', label: 'Chime' },
  { id: 'alert', label: 'Alert' },
];

const MOOD_PROFILES = {
  classic: {
    label: 'Classic',
    scales: ['major', 'majorPent'],
    styles: ['nokia', 'classic', 'phone'],
    bpmRange: [120, 165],
    progressions: [
      [0, 4, 5, 3], // I - V - vi - IV
      [0, 3, 4, 0], // I - IV - V - I
      [0, 2, 3, 4], // I - iii - IV - V
    ],
    rhythmMotifs: [
      [
        { dur: 4, dot: true },
        { dur: 8 },
        { dur: 4 },
        { dur: 4 },
      ],
      [
        { dur: 8 },
        { dur: 8 },
        { dur: 4, dot: true },
        { dur: 8 },
        { dur: 4 },
      ],
      [
        { dur: 8 },
        { dur: 8 },
        { dur: 8 },
        { dur: 8 },
        { dur: 4 },
        { dur: 4 },
      ],
      [
        { dur: 4 },
        { dur: 8, dot: true },
        { dur: 16 },
        { dur: 4 },
        { dur: 4 },
      ],
    ],
    adjectives: ['Helsinki', 'Golden', 'Sunny', 'Velvet', 'Nostalgic', 'Classic'],
    nouns: ['Waltz', 'Ring', 'Melody', 'Theme', 'Bounce', 'Tune'],
  },

  chiptune: {
    label: '8-Bit',
    scales: ['minorPent', 'naturalMinor', 'mixolydian'],
    styles: ['retro', 'nokia'],
    bpmRange: [145, 190],
    progressions: [
      [0, 5, 6, 4], // i - VI - VII - v
      [0, 3, 4, 0], // i - iv - v - i
      [0, 2, 4, 6], // arpeggiated climb
    ],
    rhythmMotifs: [
      [
        { dur: 16 },
        { dur: 16 },
        { dur: 8 },
        { dur: 8 },
        { dur: 16 },
        { dur: 16 },
        { dur: 4 },
      ],
      [
        { dur: 8 },
        { dur: 16 },
        { dur: 16 },
        { dur: 8 },
        { dur: 8 },
        { dur: 8 },
        { dur: 8 },
      ],
      [
        { dur: 8, dot: true },
        { dur: 16 },
        { dur: 8 },
        { dur: 8 },
        { dur: 4 },
      ],
    ],
    adjectives: ['Pixel', 'Turbo', 'Neon', 'Hyper', 'Cyber', 'Arcade'],
    nouns: ['Dash', 'Boss', 'Quest', 'Pulse', 'Warp', 'Bit'],
  },

  chime: {
    label: 'Chime',
    scales: ['majorPent', 'major'],
    styles: ['musicbox', 'classic'],
    bpmRange: [95, 135],
    progressions: [
      [0, 3, 4, 0],
      [0, 2, 4, 0],
      [0, 4, 2, 0],
    ],
    rhythmMotifs: [
      [
        { dur: 8 },
        { dur: 8 },
        { dur: 8 },
        { dur: 4, dot: true },
      ],
      [
        { dur: 4 },
        { dur: 8 },
        { dur: 8 },
        { dur: 2 },
      ],
      [
        { dur: 8 },
        { dur: 8 },
        { dur: 4 },
        { dur: 8 },
        { dur: 8 },
        { dur: 4 },
      ],
    ],
    adjectives: ['Crystal', 'Silver', 'Morning', 'Starlight', 'Breezy', 'Mint'],
    nouns: ['Chime', 'Box', 'Bell', 'Lullaby', 'Dew', 'Spark'],
  },

  alert: {
    label: 'Alert',
    scales: ['majorPent', 'major'],
    styles: ['nokia', 'phone', 'retro'],
    bpmRange: [150, 200],
    progressions: [[0, 4]],
    rhythmMotifs: [
      [
        { dur: 16 },
        { dur: 16 },
        { dur: 16 },
        { dur: 16 },
        { dur: 8 },
      ],
      [
        { dur: 16 },
        { dur: 16 },
        { dur: 8 },
        { dur: 16 },
        { dur: 16 },
        { dur: 4 },
      ],
    ],
    adjectives: ['Pocket', 'Quick', 'Pager', 'Instant', 'Signal', 'Crisp'],
    nouns: ['Ping', 'Beep', 'Alert', 'Tone', 'Call', 'Buzz'],
  },
};

function pick(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

function randInt(min, max, rng) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/**
 * Build a 2-octave scale pitch ladder starting at (keyRoot, baseOctave).
 */
function buildPitchLadder(keyRoot, intervals, baseOctave) {
  const ladder = [];
  for (let octOffset = 0; octOffset < 2; octOffset++) {
    for (const semitone of intervals) {
      const total = keyRoot + semitone + octOffset * 12;
      const note = CHROMATIC[total % 12];
      const octave = Math.min(7, baseOctave + Math.floor(total / 12));
      ladder.push({ note, octave });
    }
  }
  // Add top tonic for clean high resolutions
  const topTotal = keyRoot + 24;
  ladder.push({
    note: CHROMATIC[topTotal % 12],
    octave: Math.min(7, baseOctave + Math.floor(topTotal / 12)),
  });
  return ladder;
}

/**
 * Generate a single melodic phrase anchored to a chord root degree inside the scale ladder.
 */
function composePhrase(rhythm, ladder, scaleLen, chordDegree, { useArpeggio = false, resolveToTonic = false, rng }) {
  const chordTones = [
    chordDegree % scaleLen,
    (chordDegree + 2) % scaleLen,
    (chordDegree + 4) % scaleLen,
  ];
  const maxIdx = Math.min(ladder.length - 1, scaleLen + 4);

  let idx = chordTones[0];
  const phrase = [];

  for (let i = 0; i < rhythm.length; i++) {
    const slot = rhythm[i];
    const isLast = i === rhythm.length - 1;

    if (resolveToTonic && isLast) {
      // End cleanly on tonic (root or upper octave root)
      const tonicIdx = idx >= scaleLen - 1 && scaleLen < ladder.length ? scaleLen : 0;
      phrase.push({
        type: 'note',
        dur: Math.min(4, slot.dur),
        dot: Boolean(slot.dot),
        ...ladder[tonicIdx],
        degreeIdx: tonicIdx,
      });
      continue;
    }

    if (useArpeggio) {
      // Classic broken triad climb/bounce: 1 - 3 - 5 - 8 - 5 - 3
      const arpPattern = [0, 2, 4, scaleLen, 4, 2, 0];
      const baseDeg = chordDegree % scaleLen;
      const target = Math.max(0, Math.min(maxIdx, baseDeg + arpPattern[i % arpPattern.length]));
      idx = target;
    } else if (i === 0) {
      // Anchor beat 1 on a chord tone in the primary octave
      idx = Math.min(maxIdx, pick(chordTones, rng));
    } else if (isLast && rng() < 0.22) {
      phrase.push({ type: 'pause', dur: slot.dur, dot: false });
      continue;
    } else {
      // Melodic contour: mostly stepwise motion with occasional musical 3rd/4th leaps
      const step = pick([-2, -1, -1, 0, 1, 1, 2, 3], rng);
      idx = Math.max(0, Math.min(maxIdx, idx + step));
    }

    phrase.push({
      type: 'note',
      dur: slot.dur,
      dot: Boolean(slot.dot),
      ...ladder[idx],
      degreeIdx: idx,
    });
  }

  return phrase;
}

/**
 * Create a varied repetition of an existing phrase (shift by +/-1 or 2 degrees, tweak ending).
 */
function varyPhrase(phrase, ladder, shiftDegrees, { resolveToTonic = false, scaleLen }) {
  const maxIdx = ladder.length - 1;
  return phrase.map((ev, i) => {
    const isLast = i === phrase.length - 1;
    if (resolveToTonic && isLast) {
      const refIdx = ev.degreeIdx ?? 0;
      const tonicIdx = refIdx >= scaleLen - 1 && scaleLen <= maxIdx ? scaleLen : 0;
      return {
        type: 'note',
        dur: Math.min(4, ev.dur),
        dot: ev.dot,
        ...ladder[tonicIdx],
        degreeIdx: tonicIdx,
      };
    }
    if (ev.type === 'pause') return { ...ev };
    const nextIdx = Math.max(0, Math.min(maxIdx, ev.degreeIdx + shiftDegrees));
    return {
      type: 'note',
      dur: ev.dur,
      dot: ev.dot,
      ...ladder[nextIdx],
      degreeIdx: nextIdx,
    };
  });
}

/**
 * Generate a crisp, short retro alert/notification chime (2-bar call + echo).
 */
function composeAlertEvents(ladder, scaleLen, rng) {
  const patternType = randInt(0, 2, rng);
  if (patternType === 0) {
    // Rising triad chime + pause + bright octave sparkle
    const degs = [0, 2, 4, Math.min(scaleLen, ladder.length - 1)];
    const call = degs.map((d, i) => ({
      type: 'note',
      dur: i === degs.length - 1 ? 4 : 16,
      dot: false,
      ...ladder[d],
    }));
    return [...call, { type: 'pause', dur: 8, dot: false }, ...call];
  }
  if (patternType === 1) {
    // Classic 90s dual-tone alternating trill burst
    const a = ladder[Math.min(4, ladder.length - 1)];
    const b = ladder[Math.min(2, ladder.length - 1)];
    const burst = [a, b, a, b, a, b].map((p) => ({ type: 'note', dur: 16, dot: false, ...p }));
    return [...burst, { type: 'pause', dur: 4, dot: false }, ...burst];
  }
  // Syncopated 3-beep pager motif ascending to tonic
  const root = ladder[0];
  const fifth = ladder[Math.min(4, ladder.length - 1)];
  const high = ladder[Math.min(scaleLen, ladder.length - 1)];
  return [
    { type: 'note', dur: 16, dot: false, ...root },
    { type: 'pause', dur: 16, dot: false },
    { type: 'note', dur: 16, dot: false, ...fifth },
    { type: 'pause', dur: 16, dot: false },
    { type: 'note', dur: 8, dot: false, ...high },
    { type: 'pause', dur: 4, dot: false },
    { type: 'note', dur: 16, dot: false, ...root },
    { type: 'pause', dur: 16, dot: false },
    { type: 'note', dur: 16, dot: false, ...fifth },
    { type: 'pause', dur: 16, dot: false },
    { type: 'note', dur: 4, dot: false, ...high },
  ];
}

/**
 * Generate a musical, valid RTTTL ringtone and matching synth style.
 * Supports mood: 'any' | 'classic' | 'chiptune' | 'chime' | 'alert'.
 * Accepts an optional deterministic rng function (() => 0..1) for testing.
 */
export function generateRandomRingtone(moodOrRng = 'any', maybeRng = Math.random) {
  let requestedMood = 'any';
  let rng = maybeRng;
  if (typeof moodOrRng === 'function') {
    rng = moodOrRng;
  } else if (typeof moodOrRng === 'string') {
    requestedMood = moodOrRng;
  }

  const moodKeys = Object.keys(MOOD_PROFILES);
  const moodId = MOOD_PROFILES[requestedMood] ? requestedMood : pick(moodKeys, rng);
  const profile = MOOD_PROFILES[moodId];

  const scaleKey = pick(profile.scales, rng);
  const intervals = SCALE_INTERVALS[scaleKey];
  const key = pick(KEYS, rng);
  const style = pick(profile.styles, rng);
  const bpm = Math.round(randInt(profile.bpmRange[0], profile.bpmRange[1], rng) / 5) * 5;
  const baseOctave = moodId === 'alert' && key.root <= 4 ? 6 : 5;
  const defaultDuration = 8;
  const title = `${pick(profile.adjectives, rng)}${pick(profile.nouns, rng)}`;

  const ladder = buildPitchLadder(key.root, intervals, baseOctave);
  const scaleLen = intervals.length;

  let events;
  if (moodId === 'alert') {
    events = composeAlertEvents(ladder, scaleLen, rng);
  } else {
    const progression = pick(profile.progressions, rng);
    const motifA = pick(profile.rhythmMotifs, rng);
    const motifB = pick(profile.rhythmMotifs, rng);
    const arpeggiateA = moodId === 'chiptune' ? rng() < 0.55 : moodId === 'chime' ? rng() < 0.65 : rng() < 0.2;

    // A - A' - B - Coda (4-phrase memorable structure with hook repetition!)
    const phraseA = composePhrase(motifA, ladder, scaleLen, progression[0], {
      useArpeggio: arpeggiateA,
      resolveToTonic: false,
      rng,
    });

    const shift = pick([1, 2, -1], rng);
    const phraseAPrime = varyPhrase(phraseA, ladder, shift, {
      resolveToTonic: false,
      scaleLen,
    });

    const phraseB = composePhrase(motifB, ladder, scaleLen, progression[2] ?? progression[1], {
      useArpeggio: !arpeggiateA && moodId === 'chiptune' && rng() < 0.5,
      resolveToTonic: false,
      rng,
    });

    const phraseCoda = varyPhrase(phraseA, ladder, 0, {
      resolveToTonic: true,
      scaleLen,
    });

    events = [...phraseA, ...phraseAPrime, ...phraseB, ...phraseCoda];
  }

  const tokens = events.map((ev) => {
    const durStr = ev.dur === defaultDuration ? '' : String(ev.dur);
    const dotStr = ev.dot ? '.' : '';
    if (ev.type === 'pause') return `${durStr}p${dotStr}`;
    const octStr = ev.octave === baseOctave ? '' : String(ev.octave);
    return `${durStr}${ev.note}${octStr}${dotStr}`;
  });

  const rtttl = `${title}:d=${defaultDuration},o=${baseOctave},b=${bpm}:${tokens.join(',')}`;
  return {
    title,
    mood: moodId,
    moodLabel: profile.label,
    key: key.name,
    scale: `${key.name} ${profile.label}`,
    style,
    rtttl,
  };
}
