import {
  parseRTTTL,
  updateRTTTLHeader,
  transposeRTTTL,
  formatNoteToken,
  modifyLastNote,
  RTTTLParseError,
} from './parser.js';
import { PRESET_CATEGORIES, PRESET_MAP } from './presets.js';
import { generateRandomRingtone } from './generator.js';
import { AudioEngine, SYNTH_STYLES, VALID_STYLE_IDS } from './audio.js';
import { AudioVisualizer } from './visualizer.js';
import { VirtualPhoneController } from './phone.js';
import {
  audioBufferToWav,
  encodeMidi,
  generateArduinoSketch,
  sanitizeFilename,
} from './exporters.js';
import {
  loadDraft,
  saveDraft,
  listSavedRingtones,
  saveRingtoneToLibrary,
  deleteRingtoneFromLibrary,
  loadTheme,
  saveTheme,
} from './storage.js';
import { generateQRSvg } from './qr.js';

const PRESET_LIST = PRESET_CATEGORIES.flatMap((g) => g.items);

// --- DOM References ---
const el = {
  workspaceLayout: document.getElementById('workspace-layout'),
  tabStudioBtn: document.getElementById('tab-studio-btn'),
  tabPhoneBtn: document.getElementById('tab-phone-btn'),

  presetsDropdown: document.getElementById('presets-dropdown'),
  surpriseMood: document.getElementById('surprise-mood'),
  surpriseBtn: document.getElementById('surprise-btn'),
  saveLibraryBtn: document.getElementById('save-library-btn'),
  rtttlInput: document.getElementById('rtttl-input'),
  undoBtn: document.getElementById('undo-btn'),
  redoBtn: document.getElementById('redo-btn'),
  songMeta: document.getElementById('song-meta'),
  errorBanner: document.getElementById('error-banner'),
  errorText: document.getElementById('error-text'),
  jumpErrorBtn: document.getElementById('jump-error-btn'),

  bpmSlider: document.getElementById('bpm-slider'),
  bpmValue: document.getElementById('bpm-value'),
  octDownBtn: document.getElementById('oct-down-btn'),
  octUpBtn: document.getElementById('oct-up-btn'),
  loopBtn: document.getElementById('loop-btn'),
  volumeSlider: document.getElementById('volume-slider'),

  togglePianoBtn: document.getElementById('toggle-piano-btn'),
  pianoSection: document.getElementById('piano-section'),
  pianoKeys: document.getElementById('piano-keys'),
  dotToggleBtn: document.getElementById('dot-toggle-btn'),
  insertPauseBtn: document.getElementById('insert-pause-btn'),
  backspaceNoteBtn: document.getElementById('backspace-note-btn'),

  voicesGrid: document.getElementById('voices-grid'),
  visualizerCanvas: document.getElementById('visualizer-canvas'),
  noteRibbon: document.getElementById('note-ribbon'),

  playStopBtn: document.getElementById('play-stop-btn'),
  playStopLabel: document.getElementById('play-stop-label'),
  shareBtn: document.getElementById('share-btn'),
  exportBtn: document.getElementById('export-btn'),
  status: document.getElementById('status'),

  helpBtn: document.getElementById('help-btn'),
  libraryBtn: document.getElementById('library-btn'),
  libraryCount: document.getElementById('library-count'),
  themeBtn: document.getElementById('theme-btn'),
  themeIcon: document.getElementById('theme-icon'),
  themeLabel: document.getElementById('theme-label'),
  themeColorMeta: document.querySelector('meta[name="theme-color"]'),

  dropOverlay: document.getElementById('drop-overlay'),

  helpModal: document.getElementById('help-modal'),
  shareModal: document.getElementById('share-modal'),
  exportModal: document.getElementById('export-modal'),
  libraryModal: document.getElementById('library-modal'),

  qrFrame: document.getElementById('qr-frame'),
  qrCaption: document.getElementById('qr-caption'),
  shareUrlInput: document.getElementById('share-url-input'),
  copyShareUrlBtn: document.getElementById('copy-share-url-btn'),
  nativeShareBtn: document.getElementById('native-share-btn'),

  exportVoiceName: document.getElementById('export-voice-name'),
  downloadWavBtn: document.getElementById('download-wav-btn'),
  downloadMidiBtn: document.getElementById('download-midi-btn'),
  downloadRtttlBtn: document.getElementById('download-rtttl-btn'),
  arduinoCode: document.getElementById('arduino-code'),
  copyArduinoBtn: document.getElementById('copy-arduino-btn'),

  libraryList: document.getElementById('library-list'),
};

// --- Application State ---
const audio = new AudioEngine();
const visualizer = new AudioVisualizer(el.visualizerCanvas);

const THEMES = [
  { id: 'light', icon: '☀️', label: 'Light', color: '#14b8a6' },
  { id: 'dark', icon: '🌙', label: 'Dark', color: '#0b1120' },
];

const state = {
  selectedStyle: 'nokia',
  loop: false,
  parsedSong: null,
  lastError: null,
  pianoDuration: 4,
  pianoDotted: false,
  pianoOctave: 5,
  activeNoteIndex: -1,
  selectedNoteIndex: -1,
  statusTimer: null,
  lastCursorPos: null,
};

// Undo / Redo history stack
const history = {
  stack: [],
  index: -1,
  maxSize: 60,
  debounceTimer: null,
};

// Realistic 1-octave keyboard layout with QWERTY bindings
const WHITE_KEYS = [
  { pitch: 'c', label: 'C', kbd: 'A' },
  { pitch: 'd', label: 'D', kbd: 'S' },
  { pitch: 'e', label: 'E', kbd: 'D' },
  { pitch: 'f', label: 'F', kbd: 'F' },
  { pitch: 'g', label: 'G', kbd: 'G' },
  { pitch: 'a', label: 'A', kbd: 'H' },
  { pitch: 'b', label: 'B', kbd: 'J' },
];

const BLACK_KEYS = [
  { pitch: 'c#', label: 'C#', kbd: 'W', boundaryIndex: 1 },
  { pitch: 'd#', label: 'D#', kbd: 'E', boundaryIndex: 2 },
  { pitch: 'f#', label: 'F#', kbd: 'T', boundaryIndex: 4 },
  { pitch: 'g#', label: 'G#', kbd: 'Y', boundaryIndex: 5 },
  { pitch: 'a#', label: 'A#', kbd: 'U', boundaryIndex: 6 },
];

const QWERTY_TO_PITCH = Object.fromEntries(
  [...WHITE_KEYS, ...BLACK_KEYS].map((k) => [k.kbd.toLowerCase(), k.pitch])
);

// --- Virtual Phone Controller ---
const phone = new VirtualPhoneController({
  onPlayStop: () => handlePlayStopClick(),
  onClear: () => handleBackspaceNote(),
  onCyclePreset: (delta) => handleCyclePreset(delta),
  onNoteKey: (pitch) => handlePhoneNoteKey(pitch),
  onActionKey: (action) => handlePhoneActionKey(action),
  onLcdNoteClick: (note) => handleNoteChipClick(note),
  onLcdNoteDoubleClick: (note) => startPlayback(state.selectedStyle, { startNoteIndex: note.index }),
});

// --- Status Helper ---
function showStatus(message, type = 'info') {
  if (state.statusTimer) {
    clearTimeout(state.statusTimer);
    state.statusTimer = null;
  }
  el.status.textContent = message;
  el.status.className = 'status-bar';
  if (type && type !== 'info') {
    el.status.classList.add(type);
  }
  if (message && type !== 'error') {
    state.statusTimer = setTimeout(() => {
      if (el.status.textContent === message) {
        el.status.textContent = '';
        el.status.className = 'status-bar';
      }
    }, 4000);
  }
}

// --- Mobile View Switcher (Studio | Virtual Phone) ---
function setMobileView(view) {
  const isPhone = view === 'phone';
  el.workspaceLayout.dataset.mobileView = isPhone ? 'phone' : 'studio';
  el.tabStudioBtn.classList.toggle('active', !isPhone);
  el.tabStudioBtn.setAttribute('aria-pressed', String(!isPhone));
  el.tabPhoneBtn.classList.toggle('active', isPhone);
  el.tabPhoneBtn.setAttribute('aria-pressed', String(isPhone));
  if (isPhone) {
    phone.wakeBacklight();
  }
}

// --- Undo / Redo Management ---
function syncUndoRedoButtons() {
  el.undoBtn.disabled = history.index <= 0;
  el.redoBtn.disabled = history.index >= history.stack.length - 1;
}

function recordHistory(rtttlValue, { immediate = true } = {}) {
  const push = () => {
    if (history.stack[history.index] === rtttlValue) return;
    history.stack = history.stack.slice(0, history.index + 1);
    history.stack.push(rtttlValue);
    if (history.stack.length > history.maxSize) {
      history.stack.shift();
    }
    history.index = history.stack.length - 1;
    syncUndoRedoButtons();
  };

  if (history.debounceTimer) {
    clearTimeout(history.debounceTimer);
    history.debounceTimer = null;
  }

  if (immediate) {
    push();
  } else {
    history.debounceTimer = setTimeout(push, 300);
  }
}

function applyHistoryEntry(newIndex) {
  if (newIndex < 0 || newIndex >= history.stack.length) return;
  if (history.debounceTimer) {
    clearTimeout(history.debounceTimer);
    history.debounceTimer = null;
  }
  history.index = newIndex;
  el.rtttlInput.value = history.stack[newIndex];
  const match = PRESET_LIST.find((p) => p.rtttl === el.rtttlInput.value.trim());
  el.presetsDropdown.value = match ? match.id : '';
  parseAndSyncEditor();
  syncUndoRedoButtons();
}

function handleUndo() {
  if (history.index <= 0) return;
  applyHistoryEntry(history.index - 1);
  showStatus('Undid last change.');
}

function handleRedo() {
  if (history.index >= history.stack.length - 1) return;
  applyHistoryEntry(history.index + 1);
  showStatus('Redid change.');
}

// --- Clean 2-Way Theme Management (Light / Dark) ---
function applyTheme(themeId) {
  const meta = THEMES.find((t) => t.id === themeId) || THEMES[0];
  document.documentElement.dataset.theme = meta.id;
  el.themeIcon.textContent = meta.icon;
  el.themeLabel.textContent = meta.label;
  if (el.themeColorMeta) {
    el.themeColorMeta.setAttribute('content', meta.color);
  }
  if (typeof visualizer.refreshTheme === 'function') {
    visualizer.refreshTheme();
  }
}

function initTheme() {
  const stored = loadTheme();
  if (stored) {
    applyTheme(stored);
  } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    applyTheme('dark');
  } else {
    applyTheme('light');
  }
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  saveTheme(next);
}

// --- Preset & Voice UI Builders ---
function buildPresetDropdown() {
  for (const group of PRESET_CATEGORIES) {
    const optgroup = document.createElement('optgroup');
    optgroup.label = group.category;
    for (const item of group.items) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      optgroup.appendChild(opt);
    }
    el.presetsDropdown.appendChild(optgroup);
  }
}

function loadPreset(preset) {
  stopPlayback();
  el.presetsDropdown.value = preset.id;
  el.rtttlInput.value = preset.rtttl;
  state.lastCursorPos = preset.rtttl.length;
  if (VALID_STYLE_IDS.has(preset.style)) {
    state.selectedStyle = preset.style;
  }
  recordHistory(preset.rtttl, { immediate: true });
  parseAndSyncEditor();
  syncVoiceButtonsUI();
  showStatus(`Loaded preset: ${preset.label}`);
}

function handleCyclePreset(delta) {
  const currentId = el.presetsDropdown.value;
  const idx = PRESET_LIST.findIndex((p) => p.id === currentId);
  const nextIdx =
    idx === -1
      ? delta > 0
        ? 0
        : PRESET_LIST.length - 1
      : (idx + delta + PRESET_LIST.length) % PRESET_LIST.length;
  loadPreset(PRESET_LIST[nextIdx]);
}

function buildVoiceButtons() {
  el.voicesGrid.innerHTML = '';
  for (const style of SYNTH_STYLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'voice-btn';
    btn.dataset.style = style.id;
    btn.title = style.description;
    btn.innerHTML = `<span>${style.label}</span><span class="voice-sub">${
      style.id === 'nokia'
        ? 'Piezo'
        : style.id === 'retro'
          ? 'Square'
          : style.id === 'phone'
            ? 'Sine'
            : style.id === 'classic'
              ? 'FM Bell'
              : 'Chime'
    }</span>`;
    btn.addEventListener('click', () => handleVoiceClick(style.id));
    el.voicesGrid.appendChild(btn);
  }
  syncVoiceButtonsUI();
}

function buildMiniPiano() {
  el.pianoKeys.innerHTML = '';

  for (const key of WHITE_KEYS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'piano-key white';
    btn.dataset.pitch = key.pitch;
    btn.innerHTML = `<span>${key.label}</span><span class="key-hint">${key.kbd}</span>`;
    btn.addEventListener('click', () => handlePianoKeyClick(key.pitch));
    el.pianoKeys.appendChild(btn);
  }

  for (const key of BLACK_KEYS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'piano-key black';
    btn.dataset.pitch = key.pitch;
    btn.style.left = `calc(${(key.boundaryIndex / 7) * 100}%)`;
    btn.innerHTML = `<span>${key.label}</span><span class="key-hint">${key.kbd}</span>`;
    btn.addEventListener('click', () => handlePianoKeyClick(key.pitch));
    el.pianoKeys.appendChild(btn);
  }
}

function flashPianoKey(pitch) {
  const keyEl = el.pianoKeys.querySelector(`.piano-key[data-pitch="${pitch}"]`);
  if (!keyEl) return;
  keyEl.classList.add('pressed');
  setTimeout(() => keyEl.classList.remove('pressed'), 140);
}

// --- UI Sync Helpers ---
function syncVoiceButtonsUI() {
  const buttons = el.voicesGrid.querySelectorAll('.voice-btn');
  for (const btn of buttons) {
    const id = btn.dataset.style;
    const isSelected = id === state.selectedStyle;
    const isPlayingThis = audio.isPlaying && audio.currentStyle === id;
    btn.classList.toggle('selected', isSelected && !isPlayingThis);
    btn.classList.toggle('playing', isPlayingThis);
    btn.setAttribute('aria-pressed', String(isSelected));
  }

  el.playStopLabel.textContent = audio.isPlaying ? '■ Stop' : '▶ Play';
  const voiceMeta = SYNTH_STYLES.find((s) => s.id === state.selectedStyle) || SYNTH_STYLES[0];
  el.exportVoiceName.textContent = voiceMeta.label;
  phone.setPlaying(audio.isPlaying, state.parsedSong?.name || '');
}

function renderNoteRibbon(song) {
  el.noteRibbon.innerHTML = '';
  state.selectedNoteIndex = -1;
  if (!song || song.notes.length === 0) return;

  const frag = document.createDocumentFragment();
  for (const note of song.notes) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `note-chip${note.type === 'pause' ? ' pause' : ''}`;
    chip.dataset.noteIdx = String(note.index);
    chip.textContent = note.raw;
    chip.title =
      note.type === 'pause'
        ? `Pause (${note.raw}) — click to select, double-click to play from here`
        : `${note.pitch} (${note.raw}) — click to preview & select, double-click to play from here`;

    chip.addEventListener('click', () => handleNoteChipClick(note));
    chip.addEventListener('dblclick', () => {
      startPlayback(state.selectedStyle, { startNoteIndex: note.index });
    });

    frag.appendChild(chip);
  }
  el.noteRibbon.appendChild(frag);
}

function selectNoteChip(noteIndex) {
  if (state.selectedNoteIndex !== -1) {
    const prev = el.noteRibbon.querySelector(
      `.note-chip[data-note-idx="${state.selectedNoteIndex}"]`
    );
    if (prev) prev.classList.remove('selected');
  }
  state.selectedNoteIndex = noteIndex;
  if (noteIndex !== -1) {
    const cur = el.noteRibbon.querySelector(`.note-chip[data-note-idx="${noteIndex}"]`);
    if (cur) cur.classList.add('selected');
  }
}

async function handleNoteChipClick(note) {
  selectNoteChip(note.index);
  el.rtttlInput.focus();
  el.rtttlInput.setSelectionRange(note.start, note.end);
  state.lastCursorPos = note.end;

  if (audio.isPlaying) {
    await startPlayback(state.selectedStyle, { startNoteIndex: note.index });
    return;
  }

  if (note.type === 'note') {
    try {
      await audio.playSingleNote(note.pitch, state.selectedStyle, Math.min(0.35, note.durationSeconds));
    } catch {
      // Ignore if audio context not unlocked yet
    }
    showStatus(`Selected "${note.raw}" (${note.pitch}) — double-click to play from here.`);
  } else {
    showStatus(`Selected pause "${note.raw}" — double-click to play from here.`);
  }
}

function highlightActiveNote(noteIndex) {
  if (state.activeNoteIndex !== -1) {
    const prev = el.noteRibbon.querySelector(`.note-chip[data-note-idx="${state.activeNoteIndex}"]`);
    if (prev) prev.classList.remove('active');
  }
  state.activeNoteIndex = noteIndex;
  if (noteIndex !== -1) {
    const cur = el.noteRibbon.querySelector(`.note-chip[data-note-idx="${noteIndex}"]`);
    if (cur) {
      cur.classList.add('active');
      cur.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }
  phone.highlightNote(noteIndex);
}

function parseAndSyncEditor({ persistDraft = true } = {}) {
  const raw = el.rtttlInput.value;
  if (persistDraft) {
    saveDraft(raw, state.selectedStyle);
  }

  try {
    const song = parseRTTTL(raw);
    state.parsedSong = song;
    state.lastError = null;

    el.rtttlInput.classList.remove('has-error');
    el.errorBanner.hidden = true;
    el.jumpErrorBtn.hidden = true;

    const noteCount = song.notes.length;
    const durStr = song.totalDurationSeconds.toFixed(1);
    el.songMeta.textContent = `${noteCount} ${noteCount === 1 ? 'note' : 'notes'} · ${durStr}s · ${song.bpm} BPM`;

    const clampedBpm = Math.max(40, Math.min(300, song.bpm));
    el.bpmSlider.value = String(clampedBpm);
    el.bpmValue.textContent = String(song.bpm);

    renderNoteRibbon(song);
    phone.renderSong(song, null);
    return song;
  } catch (err) {
    state.parsedSong = null;
    state.lastError = err;

    el.rtttlInput.classList.add('has-error');
    el.errorText.textContent = err.message;
    el.errorBanner.hidden = false;
    el.jumpErrorBtn.hidden = !(err instanceof RTTTLParseError && err.start !== null);
    el.songMeta.textContent = 'Syntax error';
    el.noteRibbon.innerHTML = '';
    phone.renderSong(null, err);
    return null;
  }
}

// --- Playback Control ---
function stopPlayback() {
  audio.stop();
  visualizer.stop();
  highlightActiveNote(-1);
  syncVoiceButtonsUI();
}

async function startPlayback(styleId = state.selectedStyle, { startNoteIndex = 0 } = {}) {
  const song = parseAndSyncEditor({ persistDraft: true });
  if (!song) {
    stopPlayback();
    showStatus('Fix the RTTTL syntax error before playing.', 'error');
    return;
  }
  if (song.notes.length === 0) {
    stopPlayback();
    showStatus('No notes to play.', 'warn');
    return;
  }

  state.selectedStyle = styleId;
  saveDraft(el.rtttlInput.value, state.selectedStyle);

  try {
    await audio.playSong(song, styleId, {
      loop: state.loop,
      startNoteIndex,
      onNote: (idx) => highlightActiveNote(idx),
      onEnd: () => {
        visualizer.stop();
        highlightActiveNote(-1);
        syncVoiceButtonsUI();
        showStatus('');
      },
    });
    visualizer.start(audio.getAnalyser());
    syncVoiceButtonsUI();
    const styleMeta = SYNTH_STYLES.find((s) => s.id === styleId);
    showStatus(`Playing "${song.name}" (${styleMeta?.label || styleId})…`);
  } catch (err) {
    console.error('Playback error:', err);
    stopPlayback();
    showStatus(err.message || 'Unable to start audio playback.', 'error');
  }
}

async function handleVoiceClick(styleId) {
  if (audio.isPlaying && audio.currentStyle === styleId) {
    stopPlayback();
    showStatus('');
    return;
  }
  state.selectedStyle = styleId;
  await startPlayback(styleId);
}

async function handlePlayStopClick() {
  if (audio.isPlaying) {
    stopPlayback();
    showStatus('');
  } else {
    await startPlayback(state.selectedStyle);
  }
}

// --- Surprise Me Generative Melody ---
async function handleSurpriseMe() {
  stopPlayback();
  const mood = el.surpriseMood ? el.surpriseMood.value : 'any';
  const generated = generateRandomRingtone(mood);
  el.rtttlInput.value = generated.rtttl;
  state.lastCursorPos = generated.rtttl.length;
  el.presetsDropdown.value = '';
  if (VALID_STYLE_IDS.has(generated.style)) {
    state.selectedStyle = generated.style;
  }
  recordHistory(generated.rtttl, { immediate: true });
  parseAndSyncEditor();
  syncVoiceButtonsUI();
  showStatus(`Generated "${generated.title}" (${generated.moodLabel} · Key of ${generated.key})!`, 'success');
  await startPlayback(state.selectedStyle);
}

// --- Virtual 3310 Keypad Handlers ---
async function handlePhoneNoteKey(pitch) {
  const songDefaults = state.parsedSong?.defaults || {
    d: state.pianoDuration,
    o: state.pianoOctave,
  };
  const octave = songDefaults.o;
  const token = formatNoteToken({
    pitch,
    duration: songDefaults.d,
    dotted: false,
    octave,
    defaults: songDefaults,
  });

  // Phone composer appends cleanly to the end of the melody
  state.lastCursorPos = el.rtttlInput.value.length;
  insertTokenAtCursor(token);

  try {
    await audio.playSingleNote(`${pitch.toUpperCase()}${octave}`, state.selectedStyle, 0.22);
  } catch {
    // Ignore preview error if blocked
  }
}

async function handlePhoneActionKey(action) {
  if (action === 'pause') {
    state.lastCursorPos = el.rtttlInput.value.length;
    handleInsertPause();
    return;
  }

  if (!state.parsedSong || state.parsedSong.notes.length === 0) {
    showStatus('Add a note first (keys 1–7) before modifying it.', 'warn');
    return;
  }

  const res = modifyLastNote(el.rtttlInput.value, action);
  if (!res.changed) {
    if (action === 'sharp') {
      showStatus('Only C, D, F, G, and A can be sharp.');
    }
    return;
  }

  el.rtttlInput.value = res.rtttl;
  state.lastCursorPos = res.rtttl.length;
  el.presetsDropdown.value = '';
  recordHistory(res.rtttl, { immediate: true });
  parseAndSyncEditor();

  if (res.note && res.note.type === 'note') {
    try {
      await audio.playSingleNote(
        res.note.pitch,
        state.selectedStyle,
        Math.min(0.4, Math.max(0.12, res.note.durationSeconds))
      );
    } catch {
      // Ignore audio preview error
    }
  }
}

// --- Cursor-Aware Mini Piano Note Insertion ---
function ensureValidHeaderForAppend() {
  const current = el.rtttlInput.value.trim();
  if (!current || current.split(':').length !== 3) {
    el.rtttlInput.value = `MyTune:d=${state.pianoDuration},o=${state.pianoOctave},b=120:`;
    state.lastCursorPos = el.rtttlInput.value.length;
  }
}

function insertTokenAtCursor(token) {
  ensureValidHeaderForAppend();
  const val = el.rtttlInput.value;
  const lastColon = val.lastIndexOf(':');
  const notesStart = lastColon + 1;

  const rawPos =
    state.lastCursorPos !== null && state.lastCursorPos >= notesStart && state.lastCursorPos <= val.length
      ? state.lastCursorPos
      : val.length;

  let insertPos = rawPos;
  if (insertPos < val.length) {
    const chBefore = val[insertPos - 1];
    const chAt = val[insertPos];
    if (chBefore && chBefore !== ',' && chBefore !== ':' && chAt && chAt !== ',') {
      const nextComma = val.indexOf(',', insertPos);
      insertPos = nextComma === -1 ? val.length : nextComma;
    }
  }

  const before = val.slice(0, insertPos).trimEnd();
  const after = val.slice(insertPos).trimStart();

  const needsLeadingComma =
    before.length > notesStart && !before.endsWith(',') && !before.endsWith(':');
  const needsTrailingComma = after.length > 0 && !after.startsWith(',');

  const inserted = `${needsLeadingComma ? ',' : ''}${token}${needsTrailingComma ? ',' : ''}`;
  const updated = `${before}${inserted}${after}`;
  const newCaret = before.length + (needsLeadingComma ? 1 : 0) + token.length;

  el.rtttlInput.value = updated;
  state.lastCursorPos = newCaret;
  el.presetsDropdown.value = '';
  recordHistory(updated, { immediate: true });
  parseAndSyncEditor();
}

async function handlePianoKeyClick(pitch) {
  flashPianoKey(pitch);
  const songDefaults = state.parsedSong?.defaults || {
    d: state.pianoDuration,
    o: state.pianoOctave,
  };
  const token = formatNoteToken({
    pitch,
    duration: state.pianoDuration,
    dotted: state.pianoDotted,
    octave: state.pianoOctave,
    defaults: songDefaults,
  });
  insertTokenAtCursor(token);

  try {
    await audio.playSingleNote(`${pitch.toUpperCase()}${state.pianoOctave}`, state.selectedStyle, 0.22);
  } catch {
    // Ignore preview error if audio context blocked
  }
}

function handleInsertPause() {
  const songDefaults = state.parsedSong?.defaults || {
    d: state.pianoDuration,
    o: state.pianoOctave,
  };
  const token = formatNoteToken({
    pitch: 'p',
    duration: state.pianoDuration,
    dotted: state.pianoDotted,
    octave: state.pianoOctave,
    defaults: songDefaults,
  });
  insertTokenAtCursor(token);
}

function handleBackspaceNote() {
  const val = el.rtttlInput.value.trimEnd();
  const lastColon = val.lastIndexOf(':');
  if (lastColon === -1) return;
  const header = val.slice(0, lastColon + 1);
  const notes = val
    .slice(lastColon + 1)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (notes.length === 0) return;
  notes.pop();
  const updated = `${header}${notes.join(',')}`;
  el.rtttlInput.value = updated;
  state.lastCursorPos = updated.length;
  el.presetsDropdown.value = '';
  recordHistory(updated, { immediate: true });
  parseAndSyncEditor();
}

// --- Clipboard & Download Helpers ---
async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    document.body.removeChild(a);
  }, 150);
}

// --- Share Modal ---
function buildShareUrl(rtttl, style) {
  const params = new URLSearchParams();
  params.set('ringtone', rtttl);
  params.set('style', style);

  if (window.location.protocol === 'file:') {
    return `${window.location.href.split('?')[0]}?${params.toString()}`;
  }
  return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
}

function openShareModal() {
  const song = parseAndSyncEditor();
  if (!song) {
    showStatus('Cannot share an invalid ringtone.', 'error');
    return;
  }
  const shareUrl = buildShareUrl(el.rtttlInput.value.trim(), state.selectedStyle);
  el.shareUrlInput.value = shareUrl;
  el.nativeShareBtn.hidden = typeof navigator.share !== 'function';

  try {
    el.qrFrame.innerHTML = generateQRSvg(shareUrl);
    el.qrCaption.textContent =
      window.location.protocol === 'file:'
        ? 'Tip: Host on GitHub Pages so your phone can open this QR link.'
        : 'Scan on your phone to open, preview, and download!';
  } catch (err) {
    el.qrFrame.innerHTML =
      '<p style="font-size:0.78rem; color:#64748b; text-align:center; padding:0.5rem;">Tune is too long for a QR code — copy the link below instead.</p>';
    el.qrCaption.textContent = err.message;
  }

  openModal(el.shareModal);
}

// --- Export Modal ---
function openExportModal() {
  const song = parseAndSyncEditor();
  if (!song || song.notes.length === 0) {
    showStatus('Fix the RTTTL syntax or add notes before exporting.', 'error');
    return;
  }
  const voiceMeta = SYNTH_STYLES.find((s) => s.id === state.selectedStyle) || SYNTH_STYLES[0];
  el.exportVoiceName.textContent = voiceMeta.label;
  el.arduinoCode.textContent = generateArduinoSketch(song);
  openModal(el.exportModal);
}

async function handleDownloadWav() {
  const song = parseAndSyncEditor();
  if (!song || song.notes.length === 0) return;

  el.downloadWavBtn.disabled = true;
  showStatus('Rendering WAV audio…');
  try {
    const audioBuffer = await audio.renderOffline(song, state.selectedStyle);
    const wavBytes = audioBufferToWav(audioBuffer);
    const blob = new Blob([wavBytes], { type: 'audio/wav' });
    triggerBlobDownload(blob, sanitizeFilename(song.name, 'wav'));
    showStatus('WAV downloaded!', 'success');
  } catch (err) {
    console.error('WAV export failed:', err);
    showStatus(`WAV export failed: ${err.message}`, 'error');
  } finally {
    el.downloadWavBtn.disabled = false;
  }
}

function handleDownloadMidi() {
  const song = parseAndSyncEditor();
  if (!song || song.notes.length === 0) return;
  const midiBytes = encodeMidi(song, state.selectedStyle);
  const blob = new Blob([midiBytes], { type: 'audio/midi' });
  triggerBlobDownload(blob, sanitizeFilename(song.name, 'mid'));
  showStatus('MIDI downloaded!', 'success');
}

function handleDownloadRtttl() {
  const song = parseAndSyncEditor();
  if (!song) return;
  const blob = new Blob([`${el.rtttlInput.value.trim()}\n`], {
    type: 'text/plain;charset=utf-8',
  });
  triggerBlobDownload(blob, sanitizeFilename(song.name, 'rtttl'));
  showStatus('RTTTL file downloaded!', 'success');
}

// --- Saved Library Modal ---
function syncLibraryBadge() {
  const items = listSavedRingtones();
  el.libraryCount.textContent = String(items.length);
  el.libraryCount.hidden = items.length === 0;
}

function renderLibraryModal() {
  const items = listSavedRingtones();
  el.libraryList.innerHTML = '';

  if (items.length === 0) {
    el.libraryList.innerHTML =
      '<div class="empty-state">No saved ringtones yet. Click <strong>Save</strong> next to the preset menu to store your creations locally.</div>';
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'library-item';

    const info = document.createElement('div');
    info.className = 'library-item-info';

    const title = document.createElement('div');
    title.className = 'library-item-title';
    title.textContent = item.name;

    const meta = document.createElement('div');
    meta.className = 'library-item-meta';
    meta.textContent = item.rtttl;

    info.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'library-item-actions';

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'mini-btn';
    loadBtn.textContent = 'Load';
    loadBtn.addEventListener('click', () => {
      stopPlayback();
      el.rtttlInput.value = item.rtttl;
      state.lastCursorPos = item.rtttl.length;
      el.presetsDropdown.value = '';
      if (VALID_STYLE_IDS.has(item.style)) {
        state.selectedStyle = item.style;
      }
      recordHistory(item.rtttl, { immediate: true });
      parseAndSyncEditor();
      syncVoiceButtonsUI();
      closeModal(el.libraryModal);
      showStatus(`Loaded "${item.name}".`, 'success');
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-btn';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => {
      deleteRingtoneFromLibrary(item.id);
      syncLibraryBadge();
      renderLibraryModal();
      showStatus(`Deleted "${item.name}".`);
    });

    actions.append(loadBtn, delBtn);
    row.append(info, actions);
    el.libraryList.appendChild(row);
  }
}

function handleSaveToLibrary() {
  const song = parseAndSyncEditor();
  if (!song) {
    showStatus('Fix the RTTTL syntax before saving.', 'error');
    return;
  }
  const entry = saveRingtoneToLibrary({
    name: song.name,
    rtttl: el.rtttlInput.value.trim(),
    style: state.selectedStyle,
  });
  syncLibraryBadge();
  showStatus(`Saved "${entry.name}" to My Ringtones!`, 'success');
}

// --- Modal Management ---
let activeModal = null;

function openModal(modalEl) {
  if (activeModal && activeModal !== modalEl) {
    activeModal.hidden = true;
  }
  modalEl.hidden = false;
  activeModal = modalEl;
  const closeBtn = modalEl.querySelector('.modal-close');
  if (closeBtn) closeBtn.focus();
}

function closeModal(modalEl) {
  if (!modalEl) return;
  modalEl.hidden = true;
  if (activeModal === modalEl) {
    activeModal = null;
  }
}

// --- Drag & Drop File Import ---
function setupDragAndDrop() {
  let dragDepth = 0;

  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      dragDepth += 1;
      el.dropOverlay.hidden = false;
    }
  });

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
  });

  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) el.dropOverlay.hidden = true;
  });

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    el.dropOverlay.hidden = true;

    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (file.size > 100 * 1024) {
      showStatus('File is too large for an RTTTL text ringtone.', 'error');
      return;
    }

    try {
      const text = (await file.text()).trim();
      stopPlayback();
      el.rtttlInput.value = text;
      state.lastCursorPos = text.length;
      el.presetsDropdown.value = '';
      recordHistory(text, { immediate: true });
      const song = parseAndSyncEditor();
      if (song) {
        showStatus(`Imported "${song.name}" from ${file.name}!`, 'success');
      }
    } catch {
      showStatus('Could not read dropped file.', 'error');
    }
  });
}

// --- Initial Load (URL -> Draft -> Default Preset) ---
function loadInitialRingtone() {
  const params = new URLSearchParams(window.location.search);
  const urlRingtone = params.get('ringtone');
  const urlStyle = params.get('style');

  if (urlStyle && VALID_STYLE_IDS.has(urlStyle)) {
    state.selectedStyle = urlStyle;
  }

  if (urlRingtone) {
    el.rtttlInput.value = urlRingtone;
    el.presetsDropdown.value = '';
    recordHistory(urlRingtone, { immediate: true });
    const song = parseAndSyncEditor({ persistDraft: false });
    if (song) {
      showStatus(`Loaded "${song.name}" from shared link!`, 'success');
    }
    syncVoiceButtonsUI();
    return;
  }

  const draft = loadDraft();
  if (draft && draft.rtttl && draft.rtttl.trim()) {
    el.rtttlInput.value = draft.rtttl;
    if (draft.style && VALID_STYLE_IDS.has(draft.style)) {
      state.selectedStyle = draft.style;
    }
    const matchingPreset = PRESET_LIST.find((p) => p.rtttl === draft.rtttl.trim());
    el.presetsDropdown.value = matchingPreset ? matchingPreset.id : '';
    recordHistory(draft.rtttl, { immediate: true });
    parseAndSyncEditor({ persistDraft: false });
    syncVoiceButtonsUI();
    return;
  }

  const defaultPreset = PRESET_MAP.granVals;
  el.presetsDropdown.value = defaultPreset.id;
  el.rtttlInput.value = defaultPreset.rtttl;
  state.selectedStyle = defaultPreset.style;
  recordHistory(defaultPreset.rtttl, { immediate: true });
  parseAndSyncEditor({ persistDraft: false });
  syncVoiceButtonsUI();
}

// --- Event Wiring ---
function wireEvents() {
  el.tabStudioBtn.addEventListener('click', () => setMobileView('studio'));
  el.tabPhoneBtn.addEventListener('click', () => setMobileView('phone'));

  el.presetsDropdown.addEventListener('change', (e) => {
    const preset = PRESET_MAP[e.target.value];
    if (!preset) return;
    loadPreset(preset);
  });

  el.surpriseBtn.addEventListener('click', handleSurpriseMe);

  const trackCaret = () => {
    state.lastCursorPos = el.rtttlInput.selectionEnd;
  };
  el.rtttlInput.addEventListener('click', trackCaret);
  el.rtttlInput.addEventListener('keyup', trackCaret);
  el.rtttlInput.addEventListener('select', trackCaret);

  el.rtttlInput.addEventListener('input', () => {
    trackCaret();
    const trimmed = el.rtttlInput.value.trim();
    const match = PRESET_LIST.find((p) => p.rtttl === trimmed);
    el.presetsDropdown.value = match ? match.id : '';
    recordHistory(el.rtttlInput.value, { immediate: false });
    parseAndSyncEditor();
  });

  el.undoBtn.addEventListener('click', handleUndo);
  el.redoBtn.addEventListener('click', handleRedo);

  el.jumpErrorBtn.addEventListener('click', () => {
    if (state.lastError instanceof RTTTLParseError && state.lastError.start !== null) {
      el.rtttlInput.focus();
      el.rtttlInput.setSelectionRange(state.lastError.start, state.lastError.end);
      state.lastCursorPos = state.lastError.end;
    }
  });

  // Live BPM updates both RTTTL header AND active playing transport smoothly
  el.bpmSlider.addEventListener('input', (e) => {
    const newBpm = parseInt(e.target.value, 10);
    el.bpmValue.textContent = String(newBpm);
    audio.setLiveBpm(newBpm);
    if (!state.parsedSong) return;
    const updated = updateRTTTLHeader(el.rtttlInput.value, { b: newBpm });
    el.rtttlInput.value = updated;
    el.presetsDropdown.value = '';
    recordHistory(updated, { immediate: false });
    parseAndSyncEditor();
  });

  el.octDownBtn.addEventListener('click', () => {
    if (!state.parsedSong) return;
    const updated = transposeRTTTL(el.rtttlInput.value, -1);
    el.rtttlInput.value = updated;
    el.presetsDropdown.value = '';
    recordHistory(updated, { immediate: true });
    parseAndSyncEditor();
    showStatus('Transposed down 1 octave.');
  });

  el.octUpBtn.addEventListener('click', () => {
    if (!state.parsedSong) return;
    const updated = transposeRTTTL(el.rtttlInput.value, 1);
    el.rtttlInput.value = updated;
    el.presetsDropdown.value = '';
    recordHistory(updated, { immediate: true });
    parseAndSyncEditor();
    showStatus('Transposed up 1 octave.');
  });

  // Live Loop toggle updates active playing transport immediately
  el.loopBtn.addEventListener('click', () => {
    state.loop = !state.loop;
    audio.setLoop(state.loop);
    el.loopBtn.classList.toggle('active', state.loop);
    el.loopBtn.setAttribute('aria-pressed', String(state.loop));
    showStatus(state.loop ? 'Loop enabled.' : 'Loop disabled.');
  });

  el.volumeSlider.addEventListener('input', (e) => {
    audio.setVolume(parseFloat(e.target.value));
  });

  el.togglePianoBtn.addEventListener('click', () => {
    const willOpen = el.pianoSection.hidden;
    el.pianoSection.hidden = !willOpen;
    el.togglePianoBtn.classList.toggle('active', willOpen);
    el.togglePianoBtn.setAttribute('aria-expanded', String(willOpen));
  });

  document.querySelectorAll('.dur-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.pianoDuration = parseInt(chip.dataset.dur, 10);
      document.querySelectorAll('.dur-chip').forEach((c) => c.classList.toggle('active', c === chip));
    });
  });

  document.querySelectorAll('.oct-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.pianoOctave = parseInt(chip.dataset.oct, 10);
      document.querySelectorAll('.oct-chip').forEach((c) => c.classList.toggle('active', c === chip));
    });
  });

  el.dotToggleBtn.addEventListener('click', () => {
    state.pianoDotted = !state.pianoDotted;
    el.dotToggleBtn.classList.toggle('active', state.pianoDotted);
    el.dotToggleBtn.setAttribute('aria-pressed', String(state.pianoDotted));
  });

  el.insertPauseBtn.addEventListener('click', handleInsertPause);
  el.backspaceNoteBtn.addEventListener('click', handleBackspaceNote);

  el.playStopBtn.addEventListener('click', handlePlayStopClick);
  el.shareBtn.addEventListener('click', openShareModal);
  el.exportBtn.addEventListener('click', openExportModal);
  el.saveLibraryBtn.addEventListener('click', handleSaveToLibrary);

  el.helpBtn.addEventListener('click', () => openModal(el.helpModal));
  el.libraryBtn.addEventListener('click', () => {
    renderLibraryModal();
    openModal(el.libraryModal);
  });

  el.themeBtn.addEventListener('click', toggleTheme);

  el.copyShareUrlBtn.addEventListener('click', async () => {
    const ok = await copyText(el.shareUrlInput.value);
    showStatus(ok ? 'Share link copied to clipboard!' : 'Could not copy link.', ok ? 'success' : 'error');
  });

  el.nativeShareBtn.addEventListener('click', async () => {
    if (typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: `RingtoneIt — ${state.parsedSong?.name || 'Ringtone'}`,
        text: 'Listen to this retro RTTTL ringtone!',
        url: el.shareUrlInput.value,
      });
    } catch {
      // User dismissed share sheet
    }
  });

  el.downloadWavBtn.addEventListener('click', handleDownloadWav);
  el.downloadMidiBtn.addEventListener('click', handleDownloadMidi);
  el.downloadRtttlBtn.addEventListener('click', handleDownloadRtttl);

  el.copyArduinoBtn.addEventListener('click', async () => {
    const ok = await copyText(el.arduinoCode.textContent);
    showStatus(ok ? 'Arduino sketch copied!' : 'Could not copy sketch.', ok ? 'success' : 'error');
  });

  // Modal close buttons & backdrop clicks
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal(document.getElementById(btn.dataset.closeModal));
    });
  });

  [el.helpModal, el.shareModal, el.exportModal, el.libraryModal].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal);
    });
  });

  // Global keyboard shortcuts (Esc, Undo/Redo, Space Play/Stop, QWERTY Mini Piano)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeModal) {
      closeModal(activeModal);
      return;
    }

    if ((e.metaKey || e.ctrlKey) && !e.altKey && !activeModal) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
    }

    if (activeModal) return;

    const tag = document.activeElement?.tagName;
    const inTextControl = tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT';

    if (e.code === 'Space' && !inTextControl && tag !== 'BUTTON') {
      e.preventDefault();
      handlePlayStopClick();
      return;
    }

    if (!el.pianoSection.hidden && !inTextControl && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) {
      const lower = e.key.toLowerCase();
      if (QWERTY_TO_PITCH[lower]) {
        e.preventDefault();
        handlePianoKeyClick(QWERTY_TO_PITCH[lower]);
        return;
      }
      if (lower === 'p') {
        e.preventDefault();
        handleInsertPause();
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspaceNote();
      }
    }
  });
}

// --- Service Worker Registration (PWA) ---
function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-fatal in dev environments
    });
  }
}

// --- Bootstrap ---
initTheme();
buildPresetDropdown();
buildVoiceButtons();
buildMiniPiano();
syncLibraryBadge();
wireEvents();
setupDragAndDrop();
loadInitialRingtone();
registerServiceWorker();
