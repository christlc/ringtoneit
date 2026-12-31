/**
 * Spec-compliant RTTTL (Ringing Tone Text Transfer Language) parser,
 * validator, formatter, and transposition utilities.
 */

export const VALID_DURATIONS = new Set([1, 2, 4, 8, 16, 32]);
export const MIN_OCTAVE = 1;
export const MAX_OCTAVE = 8;
export const MIN_BPM = 25;
export const MAX_BPM = 900;

export const DEFAULT_DURATION = 4;
export const DEFAULT_OCTAVE = 6;
export const DEFAULT_BPM = 63;

const SEMITONE_MAP = {
  C: 0,
  'C#': 1,
  D: 2,
  'D#': 3,
  E: 4,
  F: 5,
  'F#': 6,
  G: 7,
  'G#': 8,
  A: 9,
  'A#': 10,
  B: 11,
};

export class RTTTLParseError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'RTTTLParseError';
    this.token = details.token ?? null;
    this.tokenIndex = details.tokenIndex ?? null;
    this.start = details.start ?? null;
    this.end = details.end ?? null;
  }
}

/**
 * Convert note name (e.g. "C#") and octave (e.g. 5) to MIDI note number and frequency in Hz.
 */
export function pitchToMidi(noteName, octave) {
  const semitone = SEMITONE_MAP[noteName];
  if (semitone === undefined) {
    throw new RTTTLParseError(`Unknown pitch "${noteName}".`);
  }
  return (octave + 1) * 12 + semitone;
}

export function midiToFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Parse an RTTTL string into structured song metadata and note events.
 * Preserves character offsets (start/end) for UI highlighting and inline errors.
 */
export function parseRTTTL(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new RTTTLParseError('RTTTL input is empty.');
  }

  const firstColon = input.indexOf(':');
  const secondColon = firstColon !== -1 ? input.indexOf(':', firstColon + 1) : -1;
  const thirdColon = secondColon !== -1 ? input.indexOf(':', secondColon + 1) : -1;

  if (firstColon === -1 || secondColon === -1 || thirdColon !== -1) {
    throw new RTTTLParseError(
      'Invalid format: RTTTL must have 3 colon-separated sections (Title:Defaults:Notes).'
    );
  }

  const rawTitle = input.slice(0, firstColon);
  const rawDefaults = input.slice(firstColon + 1, secondColon);
  const rawNotes = input.slice(secondColon + 1);
  const notesBaseOffset = secondColon + 1;

  const name = rawTitle.trim() || 'ringtone';

  let defaultDuration = DEFAULT_DURATION;
  let defaultOctave = DEFAULT_OCTAVE;
  let bpm = DEFAULT_BPM;

  if (rawDefaults.trim()) {
    const settings = rawDefaults.split(',');
    for (const rawSetting of settings) {
      const setting = rawSetting.trim();
      if (!setting) continue;
      const eqIdx = setting.indexOf('=');
      if (eqIdx === -1) {
        throw new RTTTLParseError(`Invalid default setting "${setting}" (expected key=value).`, {
          token: setting,
        });
      }
      const key = setting.slice(0, eqIdx).trim().toLowerCase();
      const rawVal = setting.slice(eqIdx + 1).trim();
      if (!/^-?\d+$/.test(rawVal)) {
        throw new RTTTLParseError(`Invalid numeric value in "${setting}".`, { token: setting });
      }
      const val = parseInt(rawVal, 10);

      if (key === 'd') {
        if (!VALID_DURATIONS.has(val)) {
          throw new RTTTLParseError(
            `Invalid default duration "${setting}" (allowed: 1, 2, 4, 8, 16, 32).`,
            { token: setting }
          );
        }
        defaultDuration = val;
      } else if (key === 'o') {
        if (val < MIN_OCTAVE || val > MAX_OCTAVE) {
          throw new RTTTLParseError(
            `Invalid default octave "${setting}" (allowed: ${MIN_OCTAVE}–${MAX_OCTAVE}).`,
            { token: setting }
          );
        }
        defaultOctave = val;
      } else if (key === 'b') {
        if (val < MIN_BPM || val > MAX_BPM) {
          throw new RTTTLParseError(
            `Invalid tempo "${setting}" (allowed: ${MIN_BPM}–${MAX_BPM} BPM).`,
            { token: setting }
          );
        }
        bpm = val;
      } else {
        throw new RTTTLParseError(`Unknown default key "${key}" in "${setting}" (use d, o, or b).`, {
          token: setting,
        });
      }
    }
  }

  const parsedNotes = [];
  const secondsPerWholeNote = (60 / bpm) * 4;
  let currentTime = 0;

  let cursor = 0;
  let tokenIndex = 0;
  while (cursor <= rawNotes.length) {
    let commaIdx = rawNotes.indexOf(',', cursor);
    if (commaIdx === -1) commaIdx = rawNotes.length;

    const segment = rawNotes.slice(cursor, commaIdx);
    const leadingSpaces = segment.length - segment.trimStart().length;
    const trimmed = segment.trim();

    if (trimmed) {
      const tokenStart = notesBaseOffset + cursor + leadingSpaces;
      const tokenEnd = tokenStart + trimmed.length;
      const lower = trimmed.toLowerCase();

      // Supports dot either before or after octave (e.g. 4c.5 or 4c5.), European 'h' -> 'b', and rest 'p'
      const match = lower.match(/^(\d+)?([a-ghp])(#?)(\.?)(\d+)?(\.?)$/);
      if (!match) {
        throw new RTTTLParseError(`Invalid note format "${trimmed}".`, {
          token: trimmed,
          tokenIndex,
          start: tokenStart,
          end: tokenEnd,
        });
      }

      const [, durStr, rawPitch, sharpStr, dotBeforeOctave, octStr, dotAfterOctave] = match;

      if (dotBeforeOctave && dotAfterOctave) {
        throw new RTTTLParseError(`Invalid double dot in note "${trimmed}".`, {
          token: trimmed,
          tokenIndex,
          start: tokenStart,
          end: tokenEnd,
        });
      }

      let duration = defaultDuration;
      if (durStr !== undefined) {
        duration = parseInt(durStr, 10);
        if (!VALID_DURATIONS.has(duration)) {
          throw new RTTTLParseError(
            `Invalid duration "${durStr}" in note "${trimmed}" (allowed: 1, 2, 4, 8, 16, 32).`,
            { token: trimmed, tokenIndex, start: tokenStart, end: tokenEnd }
          );
        }
      }

      const isSharp = sharpStr === '#';
      const isDotted = Boolean(dotBeforeOctave || dotAfterOctave);
      const durationFraction = (1 / duration) * (isDotted ? 1.5 : 1);
      const durationSeconds = durationFraction * secondsPerWholeNote;

      if (rawPitch === 'p') {
        if (isSharp) {
          throw new RTTTLParseError(`Pause cannot have a sharp in "${trimmed}".`, {
            token: trimmed,
            tokenIndex,
            start: tokenStart,
            end: tokenEnd,
          });
        }
        parsedNotes.push({
          index: tokenIndex,
          type: 'pause',
          raw: trimmed,
          durationValue: duration,
          dotted: isDotted,
          duration: durationFraction,
          durationSeconds,
          startTime: currentTime,
          start: tokenStart,
          end: tokenEnd,
        });
      } else {
        const normalizedLetter = rawPitch === 'h' ? 'b' : rawPitch;
        if (isSharp && (normalizedLetter === 'e' || normalizedLetter === 'b')) {
          // Allow E# / B#? Standard RTTTL does not use E#/B#, warn or normalize. We normalize to F/C+1 cleanly.
        }
        let octave = defaultOctave;
        if (octStr !== undefined) {
          octave = parseInt(octStr, 10);
          if (octave < MIN_OCTAVE || octave > MAX_OCTAVE) {
            throw new RTTTLParseError(
              `Invalid octave "${octStr}" in note "${trimmed}" (allowed: ${MIN_OCTAVE}–${MAX_OCTAVE}).`,
              { token: trimmed, tokenIndex, start: tokenStart, end: tokenEnd }
            );
          }
        }

        let noteName = normalizedLetter.toUpperCase() + (isSharp ? '#' : '');
        let resolvedOctave = octave;
        if (noteName === 'E#') {
          noteName = 'F';
        } else if (noteName === 'B#') {
          noteName = 'C';
          resolvedOctave = Math.min(MAX_OCTAVE, octave + 1);
        }

        const midi = pitchToMidi(noteName, resolvedOctave);
        const frequency = midiToFrequency(midi);

        parsedNotes.push({
          index: tokenIndex,
          type: 'note',
          raw: trimmed,
          pitch: `${noteName}${resolvedOctave}`,
          noteName,
          octave: resolvedOctave,
          midi,
          frequency,
          durationValue: duration,
          dotted: isDotted,
          duration: durationFraction,
          durationSeconds,
          startTime: currentTime,
          start: tokenStart,
          end: tokenEnd,
        });
      }

      currentTime += durationSeconds;
      tokenIndex += 1;
    }

    cursor = commaIdx + 1;
  }

  return {
    name,
    defaults: {
      d: defaultDuration,
      o: defaultOctave,
      b: bpm,
    },
    bpm,
    notes: parsedNotes,
    totalDurationSeconds: currentTime,
  };
}

/**
 * Update Title or Defaults (d, o, b) inside an RTTTL string while preserving notes.
 */
export function updateRTTTLHeader(rtttl, updates = {}) {
  const firstColon = rtttl.indexOf(':');
  const secondColon = firstColon !== -1 ? rtttl.indexOf(':', firstColon + 1) : -1;
  if (firstColon === -1 || secondColon === -1) {
    return rtttl;
  }

  const parsed = parseRTTTL(rtttl);
  const title = updates.title !== undefined ? updates.title.replace(/:/g, '').trim() || 'ringtone' : parsed.name;
  const d = updates.d !== undefined ? updates.d : parsed.defaults.d;
  const o = updates.o !== undefined ? updates.o : parsed.defaults.o;
  const b = updates.b !== undefined ? updates.b : parsed.defaults.b;

  const notesPart = rtttl.slice(secondColon + 1);
  return `${title}:d=${d},o=${o},b=${b}:${notesPart}`;
}

/**
 * Transpose an entire RTTTL tune by octaveDelta (e.g. +1 or -1), clamping safely to 4..7 (or 1..8).
 */
export function transposeRTTTL(rtttl, octaveDelta) {
  if (!octaveDelta) return rtttl;
  const parsed = parseRTTTL(rtttl);

  // Determine if any note would go out of bounds [MIN_OCTAVE, MAX_OCTAVE]
  const targetDefaultOctave = Math.max(
    MIN_OCTAVE,
    Math.min(MAX_OCTAVE, parsed.defaults.o + octaveDelta)
  );

  const rebuiltNotes = parsed.notes.map((n) => {
    const durPart = n.durationValue === parsed.defaults.d ? '' : String(n.durationValue);
    const dotPart = n.dotted ? '.' : '';
    if (n.type === 'pause') {
      return `${durPart}p${dotPart}`;
    }
    const newOctave = Math.max(MIN_OCTAVE, Math.min(MAX_OCTAVE, n.octave + octaveDelta));
    const octPart = newOctave === targetDefaultOctave ? '' : String(newOctave);
    return `${durPart}${n.noteName.toLowerCase()}${octPart}${dotPart}`;
  });

  return `${parsed.name}:d=${parsed.defaults.d},o=${targetDefaultOctave},b=${parsed.defaults.b}:${rebuiltNotes.join(',')}`;
}

/**
 * Format a single RTTTL note token cleanly relative to current song defaults.
 */
export function formatNoteToken({
  pitch,
  duration = DEFAULT_DURATION,
  dotted = false,
  octave = DEFAULT_OCTAVE,
  defaults = { d: DEFAULT_DURATION, o: DEFAULT_OCTAVE },
}) {
  const durPart = duration === defaults.d ? '' : String(duration);
  const dotPart = dotted ? '.' : '';
  const lowerPitch = pitch.toLowerCase();
  if (lowerPitch === 'p') {
    return `${durPart}p${dotPart}`;
  }
  const octPart = octave === defaults.o ? '' : String(octave);
  return `${durPart}${lowerPitch}${octPart}${dotPart}`;
}

const DURATION_STEPS = [1, 2, 4, 8, 16, 32];
const SHARPABLE_BASES = new Set(['C', 'D', 'F', 'G', 'A']);

/**
 * Modify the last note in an RTTTL string using authentic Nokia 3310 Composer actions:
 * - 'shorter': halve duration (1 -> 2 -> 4 -> 8 -> 16 -> 32)
 * - 'longer': double duration (32 -> 16 -> 8 -> 4 -> 2 -> 1)
 * - 'octave': cycle octave (4 -> 5 -> 6 -> 7 -> 4)
 * - 'sharp': toggle # on C, D, F, G, A
 */
export function modifyLastNote(rtttl, action) {
  const parsed = parseRTTTL(rtttl);
  if (parsed.notes.length === 0) {
    return { rtttl, changed: false, note: null };
  }

  const last = parsed.notes[parsed.notes.length - 1];
  let newDuration = last.durationValue;
  let newOctave = last.octave ?? parsed.defaults.o;
  let newPitch = last.type === 'pause' ? 'p' : last.noteName;
  let changed = false;

  if (action === 'shorter') {
    const idx = DURATION_STEPS.indexOf(last.durationValue);
    if (idx !== -1 && idx < DURATION_STEPS.length - 1) {
      newDuration = DURATION_STEPS[idx + 1];
      changed = true;
    }
  } else if (action === 'longer') {
    const idx = DURATION_STEPS.indexOf(last.durationValue);
    if (idx > 0) {
      newDuration = DURATION_STEPS[idx - 1];
      changed = true;
    }
  } else if (action === 'octave' && last.type === 'note') {
    // Classic 3310 cycles octaves 4 -> 5 -> 6 -> 7 -> 4
    newOctave = last.octave >= 7 || last.octave < 4 ? 4 : last.octave + 1;
    changed = newOctave !== last.octave;
  } else if (action === 'sharp' && last.type === 'note') {
    const base = last.noteName[0];
    if (SHARPABLE_BASES.has(base)) {
      newPitch = last.noteName.endsWith('#') ? base : `${base}#`;
      changed = true;
    }
  }

  if (!changed) {
    return { rtttl, changed: false, note: last };
  }

  const replacement = formatNoteToken({
    pitch: newPitch,
    duration: newDuration,
    dotted: last.dotted,
    octave: newOctave,
    defaults: parsed.defaults,
  });

  const updatedRtttl = rtttl.slice(0, last.start) + replacement + rtttl.slice(last.end);
  const reparsed = parseRTTTL(updatedRtttl);
  return {
    rtttl: updatedRtttl,
    changed: true,
    note: reparsed.notes[reparsed.notes.length - 1],
  };
}
