/**
 * Pure-JS exporters for WAV (16-bit PCM), Standard MIDI (SMF Type 0),
 * RTTTL text, and Arduino/ESP32 tone() C++ sketches.
 */

const MIDI_PROGRAM_BY_STYLE = {
  nokia: 80, // Lead 1 (square)
  retro: 80, // Lead 1 (square)
  phone: 79, // Ocarina / pure sine-like
  classic: 11, // Vibraphone / FM bell
  musicbox: 10, // Music Box
};

/**
 * Sanitize a song title into a safe download filename.
 */
export function sanitizeFilename(name, ext) {
  const base = String(name || 'ringtone')
    .trim()
    .replace(/[^a-z0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '');
  const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
  return `${base || 'ringtone'}${cleanExt}`;
}

/**
 * Encode mono Float32 PCM samples [-1..1] into a 16-bit PCM WAV Uint8Array.
 */
export function encodeWav(samples, sampleRate = 44100) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataByteLength = samples.length * numChannels * bytesPerSample;
  const totalByteLength = 44 + dataByteLength;

  const buffer = new ArrayBuffer(totalByteLength);
  const view = new DataView(buffer);
  let pos = 0;

  const writeUint16 = (val) => {
    view.setUint16(pos, val, true);
    pos += 2;
  };
  const writeUint32 = (val) => {
    view.setUint32(pos, val, true);
    pos += 4;
  };

  // RIFF header
  writeUint32(0x46464952); // "RIFF"
  writeUint32(totalByteLength - 8);
  writeUint32(0x45564157); // "WAVE"

  // fmt chunk
  writeUint32(0x20746d66); // "fmt "
  writeUint32(16); // PCM chunk size
  writeUint16(1); // AudioFormat = PCM
  writeUint16(numChannels);
  writeUint32(sampleRate);
  writeUint32(sampleRate * numChannels * bytesPerSample); // ByteRate
  writeUint16(numChannels * bytesPerSample); // BlockAlign
  writeUint16(bitsPerSample);

  // data chunk
  writeUint32(0x61746164); // "data"
  writeUint32(dataByteLength);

  for (let i = 0; i < samples.length; i++, pos += 2) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    view.setInt16(pos, int16, true);
  }

  return new Uint8Array(buffer);
}

/**
 * Convert a Web Audio AudioBuffer (mono or multi-channel downmixed to mono) to WAV Uint8Array.
 */
export function audioBufferToWav(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;
  const mono = new Float32Array(length);

  if (numChannels === 1) {
    mono.set(audioBuffer.getChannelData(0));
  } else {
    for (let ch = 0; ch < numChannels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] += data[i] / numChannels;
      }
    }
  }

  return encodeWav(mono, audioBuffer.sampleRate);
}

/**
 * Encode an unsigned integer as MIDI Variable-Length Quantity (VLQ).
 */
function encodeVLQ(value) {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

/**
 * Encode a parsed RTTTL song into a Standard MIDI File (SMF Format 0) Uint8Array.
 */
export function encodeMidi(song, style = 'classic') {
  const ticksPerQuarter = 480;
  const trackBytes = [];

  // Track Name meta event (FF 03 len text)
  const asciiName = String(song.name || 'Ringtone')
    .replace(/[^\x20-\x7e]/g, '')
    .slice(0, 64);
  const nameBytes = Array.from(asciiName, (c) => c.charCodeAt(0));
  trackBytes.push(0x00, 0xff, 0x03, ...encodeVLQ(nameBytes.length), ...nameBytes);

  // Set Tempo meta event (FF 51 03 tt tt tt) — microseconds per quarter note
  const usPerQuarter = Math.round(60000000 / song.bpm);
  trackBytes.push(
    0x00,
    0xff,
    0x51,
    0x03,
    (usPerQuarter >> 16) & 0xff,
    (usPerQuarter >> 8) & 0xff,
    usPerQuarter & 0xff
  );

  // Program Change on channel 0
  const program = MIDI_PROGRAM_BY_STYLE[style] ?? 80;
  trackBytes.push(0x00, 0xc0, program & 0x7f);

  // Notes & pauses
  let pendingDelta = 0;
  for (const event of song.notes) {
    const totalTicks = Math.max(1, Math.round(event.duration * 4 * ticksPerQuarter));
    if (event.type === 'pause') {
      pendingDelta += totalTicks;
    } else {
      const midiNote = Math.max(0, Math.min(127, event.midi));
      const gateTicks = Math.max(1, Math.round(totalTicks * 0.9));
      const gapTicks = totalTicks - gateTicks;

      // Note On
      trackBytes.push(...encodeVLQ(pendingDelta), 0x90, midiNote, 100);
      // Note Off
      trackBytes.push(...encodeVLQ(gateTicks), 0x80, midiNote, 0);

      pendingDelta = gapTicks;
    }
  }

  // End of Track meta event (FF 2F 00)
  trackBytes.push(...encodeVLQ(pendingDelta), 0xff, 0x2f, 0x00);

  // Assemble SMF header + MTrk chunk
  const header = [
    0x4d, 0x54, 0x68, 0x64, // "MThd"
    0x00, 0x00, 0x00, 0x06, // header length = 6
    0x00, 0x00, // format 0
    0x00, 0x01, // 1 track
    (ticksPerQuarter >> 8) & 0xff,
    ticksPerQuarter & 0xff,
  ];

  const trackLen = trackBytes.length;
  const trackHeader = [
    0x4d, 0x54, 0x72, 0x6b, // "MTrk"
    (trackLen >>> 24) & 0xff,
    (trackLen >>> 16) & 0xff,
    (trackLen >>> 8) & 0xff,
    trackLen & 0xff,
  ];

  return new Uint8Array([...header, ...trackHeader, ...trackBytes]);
}

/**
 * Generate a copy-ready Arduino / ESP32 sketch using tone() for passive piezo buzzers.
 */
export function generateArduinoSketch(song, pin = 8) {
  const freqs = song.notes.map((n) => (n.type === 'pause' ? 0 : Math.round(n.frequency)));
  const durationsMs = song.notes.map((n) => Math.max(10, Math.round(n.durationSeconds * 1000)));
  const safeName = String(song.name || 'Ringtone').replace(/[\r\n*/]+/g, ' ');

  return `// ${safeName} — Generated by RingtoneIt (${song.bpm} BPM)
// Connect a passive piezo buzzer to pin ${pin} and GND.

const int BUZZER_PIN = ${pin};
const int NOTE_COUNT = ${freqs.length};

const int MELODY_FREQ[NOTE_COUNT] = {
  ${freqs.join(', ')}
};

const int MELODY_MS[NOTE_COUNT] = {
  ${durationsMs.join(', ')}
};

void playRingtone() {
  for (int i = 0; i < NOTE_COUNT; i++) {
    int freq = MELODY_FREQ[i];
    int dur = MELODY_MS[i];
    if (freq > 0) {
      tone(BUZZER_PIN, freq, (int)(dur * 0.9));
    }
    delay(dur);
    noTone(BUZZER_PIN);
  }
}

void setup() {
  pinMode(BUZZER_PIN, OUTPUT);
  playRingtone();
}

void loop() {
  // Call playRingtone() whenever you want to replay.
}
`;
}
