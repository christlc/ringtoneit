/**
 * Tone.js audio engine supporting 5 nostalgic ringtone voices, musical-tick scheduling
 * (for smooth live BPM & loop changes while playing), starting from any note index,
 * master limiter/volume, single-note piano preview, and exact Tone.Offline WAV rendering.
 */

export const SYNTH_STYLES = [
  {
    id: 'nokia',
    label: 'Nokia Piezo',
    description: 'Classic 90s handset piezo buzzer',
    releaseTail: 0.25,
  },
  {
    id: 'retro',
    label: 'Retro 8-Bit',
    description: 'Punchy square-wave chiptune',
    releaseTail: 0.35,
  },
  {
    id: 'phone',
    label: 'Phone',
    description: 'Smooth sine handset tone',
    releaseTail: 0.35,
  },
  {
    id: 'classic',
    label: 'Classic FM',
    description: 'Polyphonic bell-like FM tone',
    releaseTail: 0.6,
  },
  {
    id: 'musicbox',
    label: 'Music Box',
    description: 'Plucky triangle chime',
    releaseTail: 0.7,
  },
];

export const VALID_STYLE_IDS = new Set(SYNTH_STYLES.map((s) => s.id));

function getTone() {
  if (typeof window === 'undefined' || !window.Tone) {
    throw new Error('Tone.js failed to load. Please check your connection and reload.');
  }
  return window.Tone;
}

function getTransport(Tone) {
  return typeof Tone.getTransport === 'function' ? Tone.getTransport() : Tone.Transport;
}

function getDraw(Tone) {
  return typeof Tone.getDraw === 'function' ? Tone.getDraw() : Tone.Draw;
}

/**
 * Shared synth factory used for both live playback and Tone.Offline() WAV rendering.
 */
function createVoice(Tone, styleId, destination) {
  const nodes = [];
  let synth;

  switch (styleId) {
    case 'nokia': {
      const filter = new Tone.Filter({
        type: 'bandpass',
        frequency: 2200,
        Q: 2.0,
      });
      const boost = new Tone.Gain(1.35);
      synth = new Tone.Synth({
        oscillator: { type: 'pulse', width: 0.22 },
        envelope: { attack: 0.002, decay: 0.04, sustain: 0.85, release: 0.04 },
      });
      synth.connect(filter);
      filter.connect(boost);
      boost.connect(destination);
      nodes.push(synth, filter, boost);
      break;
    }

    case 'retro': {
      const gain = new Tone.Gain(0.75);
      synth = new Tone.Synth({
        oscillator: { type: 'square' },
        envelope: { attack: 0.005, decay: 0.08, sustain: 0.35, release: 0.2 },
      });
      synth.connect(gain);
      gain.connect(destination);
      nodes.push(synth, gain);
      break;
    }

    case 'phone': {
      synth = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.008, decay: 0.15, sustain: 0.3, release: 0.25 },
      });
      synth.connect(destination);
      nodes.push(synth);
      break;
    }

    case 'musicbox': {
      const filter = new Tone.Filter({
        type: 'highshelf',
        frequency: 2600,
        gain: 4,
      });
      synth = new Tone.Synth({
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.003, decay: 0.35, sustain: 0.06, release: 0.55 },
      });
      synth.connect(filter);
      filter.connect(destination);
      nodes.push(synth, filter);
      break;
    }

    case 'classic':
    default: {
      const gain = new Tone.Gain(0.85);
      synth = new Tone.FMSynth({
        harmonicity: 3,
        modulationIndex: 10,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.01, decay: 0.1, sustain: 0.5, release: 0.45 },
        modulation: { type: 'square' },
        modulationEnvelope: { attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.45 },
      });
      synth.connect(gain);
      gain.connect(destination);
      nodes.push(synth, gain);
      break;
    }
  }

  return { synth, nodes };
}

export class AudioEngine {
  constructor() {
    this.initialized = false;
    this.limiter = null;
    this.masterVolume = null;
    this.analyser = null;
    this.voices = new Map();
    this.isPlaying = false;
    this.currentStyle = null;
    this.volumeLevel = 0.8; // 0..1
    this.loop = false;
    this.activeSessionId = 0;
  }

  async ensureReady() {
    const Tone = getTone();
    await Tone.start();

    if (this.initialized) return Tone;

    this.limiter = new Tone.Limiter(-1).toDestination();
    this.analyser = new Tone.Analyser('fft', 32);
    this.masterVolume = new Tone.Volume(this._gainToDb(this.volumeLevel));

    this.masterVolume.connect(this.analyser);
    this.analyser.connect(this.limiter);

    for (const style of SYNTH_STYLES) {
      this.voices.set(style.id, createVoice(Tone, style.id, this.masterVolume));
    }

    this.initialized = true;
    return Tone;
  }

  _gainToDb(level) {
    const clamped = Math.max(0, Math.min(1, Number(level)));
    if (clamped <= 0.001) return -Infinity;
    return 20 * Math.log10(clamped);
  }

  setVolume(level) {
    this.volumeLevel = Math.max(0, Math.min(1, Number(level)));
    if (this.masterVolume) {
      this.masterVolume.volume.value = this._gainToDb(this.volumeLevel);
    }
  }

  /**
   * Update transport BPM smoothly in real time while a song is playing.
   */
  setLiveBpm(bpm) {
    if (!this.initialized || !this.isPlaying) return;
    const val = Number(bpm);
    if (!Number.isFinite(val) || val < 25 || val > 900) return;
    const Tone = getTone();
    const transport = getTransport(Tone);
    transport.bpm.value = val;
  }

  /**
   * Update loop mode (takes effect immediately even while playing).
   */
  setLoop(enabled) {
    this.loop = Boolean(enabled);
    if (this.initialized && this.isPlaying) {
      const Tone = getTone();
      const transport = getTransport(Tone);
      transport.loop = this.loop;
    }
  }

  getAnalyser() {
    return this.analyser;
  }

  /**
   * Immediately stop playback, cancel scheduled events, and release all voices.
   */
  stop() {
    this.activeSessionId += 1;
    this.isPlaying = false;
    this.currentStyle = null;

    if (!this.initialized) return;
    const Tone = getTone();
    const transport = getTransport(Tone);
    transport.stop();
    transport.cancel(0);
    transport.loop = false;

    for (const { synth } of this.voices.values()) {
      try {
        synth.triggerRelease();
      } catch {
        // Ignore if voice is idle
      }
    }
  }

  /**
   * Play a single pitch for the interactive mini-piano or note-chip preview.
   */
  async playSingleNote(pitch, styleId = 'nokia', durationSec = 0.25) {
    const Tone = await this.ensureReady();
    const voice = this.voices.get(styleId) || this.voices.get('nokia');
    voice.synth.triggerAttackRelease(pitch, durationSec, Tone.now());
  }

  /**
   * Play a parsed RTTTL song using musical tick positions so BPM & Loop can be
   * adjusted live mid-playback, and playback can start from any noteIndex.
   */
  async playSong(
    song,
    styleId,
    { loop = this.loop, startNoteIndex = 0, onNote = null, onEnd = null } = {}
  ) {
    const Tone = await this.ensureReady();
    this.stop();

    const sessionId = ++this.activeSessionId;
    const voice = this.voices.get(styleId) || this.voices.get('classic');
    const transport = getTransport(Tone);
    const draw = getDraw(Tone);
    const ppq = transport.PPQ || 192;

    this.loop = Boolean(loop);
    transport.bpm.value = song.bpm;

    let currentTicks = 0;
    let startOffsetTicks = 0;

    for (const note of song.notes) {
      if (note.index === startNoteIndex) {
        startOffsetTicks = currentTicks;
      }

      const noteTicks = Math.max(1, Math.round(note.duration * 4 * ppq));
      const eventTickPos = currentTicks;
      const noteIdx = note.index;

      transport.schedule((time) => {
        if (sessionId !== this.activeSessionId) return;
        if (note.type === 'note') {
          const liveBpm = Math.max(25, transport.bpm.value || song.bpm);
          const liveDurSec = note.duration * 4 * (60 / liveBpm);
          voice.synth.triggerAttackRelease(note.pitch, Math.max(0.02, liveDurSec * 0.9), time);
        }
        if (onNote) {
          draw.schedule(() => {
            if (sessionId === this.activeSessionId) {
              onNote(noteIdx);
            }
          }, time);
        }
      }, `${eventTickPos}i`);

      currentTicks += noteTicks;
    }

    const tailTicks = Math.max(1, Math.round(0.35 * ppq));
    const endTicks = currentTicks + tailTicks;

    // Configure loop bounds even if loop starts off, so toggling loop ON mid-playback works seamlessly
    transport.loopStart = '0i';
    transport.loopEnd = `${endTicks}i`;
    transport.loop = this.loop;

    // Schedule end check at the end of the sequence: only stops when loop is currently OFF
    transport.schedule((time) => {
      if (sessionId !== this.activeSessionId) return;
      if (this.loop) return;
      draw.schedule(() => {
        if (sessionId !== this.activeSessionId || this.loop) return;
        this.stop();
        if (onEnd) onEnd();
      }, time);
    }, `${endTicks - 1}i`);

    this.isPlaying = true;
    this.currentStyle = styleId;
    transport.ticks = startOffsetTicks;
    transport.start('+0.02');
  }

  /**
   * Render a parsed RTTTL song offline to a Web Audio AudioBuffer using Tone.Offline(),
   * faithfully matching the chosen synth style and including a release tail.
   */
  async renderOffline(song, styleId = 'classic') {
    const Tone = getTone();
    const styleMeta = SYNTH_STYLES.find((s) => s.id === styleId) || SYNTH_STYLES[0];
    const totalDuration = song.totalDurationSeconds;
    if (totalDuration <= 0) {
      throw new Error('Cannot render a ringtone with zero duration.');
    }

    const renderDuration = totalDuration + styleMeta.releaseTail;
    const toneBuffer = await Tone.Offline(({ transport }) => {
      const offlineLimiter = new Tone.Limiter(-1).toDestination();
      const { synth } = createVoice(Tone, styleId, offlineLimiter);

      let currentTime = 0;
      for (const note of song.notes) {
        const durSec = note.durationSeconds;
        if (note.type === 'note') {
          const startTime = currentTime;
          transport.schedule((time) => {
            synth.triggerAttackRelease(note.pitch, Math.max(0.02, durSec * 0.9), time);
          }, startTime);
        }
        currentTime += durSec;
      }

      transport.start(0);
    }, renderDuration);

    return toneBuffer.get();
  }
}
