/**
 * Interactive Virtual Nokia 3310 Handset controller.
 * Keeps the monochrome LCD synced with parsed RTTTL state, active playback notes,
 * auto-backlight, ring-vibrate animation, faceplate colors, and authentic 3310 keypad actions.
 */

import { loadFaceplate, saveFaceplate } from './storage.js';

export class VirtualPhoneController {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.handset = document.getElementById('virtual-handset');
    this.lcd = document.getElementById('phone-lcd');
    this.lcdTitle = document.getElementById('lcd-title');
    this.lcdMeta = document.getElementById('lcd-meta');
    this.lcdNotes = document.getElementById('lcd-notes');
    this.lcdSoftkeyPlay = document.getElementById('lcd-softkey-play');
    this.naviLabel = document.getElementById('phone-navi-label');

    this.clearBtn = document.getElementById('phone-clear-btn');
    this.naviBtn = document.getElementById('phone-navi-btn');
    this.prevBtn = document.getElementById('phone-prev-btn');
    this.nextBtn = document.getElementById('phone-next-btn');
    this.vibrateBtn = document.getElementById('phone-vibrate-btn');

    this.isPlaying = false;
    this.vibrateEnabled = true;
    this.activeNoteIndex = -1;
    this.backlightTimer = null;

    this._initFaceplate();
    this._wireButtons();
    this.wakeBacklight();
  }

  _initFaceplate() {
    const saved = loadFaceplate();
    this.setFaceplate(saved, { persist: false });

    document.querySelectorAll('.faceplate-dot').forEach((dot) => {
      dot.addEventListener('click', () => {
        this.setFaceplate(dot.dataset.color, { persist: true });
        this.wakeBacklight();
      });
    });
  }

  setFaceplate(colorId, { persist = true } = {}) {
    this.handset.dataset.faceplate = colorId;
    document.querySelectorAll('.faceplate-dot').forEach((dot) => {
      const isMatch = dot.dataset.color === colorId;
      dot.classList.toggle('active', isMatch);
      dot.setAttribute('aria-pressed', String(isMatch));
    });
    if (persist) {
      saveFaceplate(colorId);
    }
  }

  _wireButtons() {
    this.naviBtn.addEventListener('click', () => {
      this.wakeBacklight();
      this.callbacks.onPlayStop?.();
    });

    this.clearBtn.addEventListener('click', () => {
      this.wakeBacklight();
      this.callbacks.onClear?.();
    });

    this.prevBtn.addEventListener('click', () => {
      this.wakeBacklight();
      this.callbacks.onCyclePreset?.(-1);
    });

    this.nextBtn.addEventListener('click', () => {
      this.wakeBacklight();
      this.callbacks.onCyclePreset?.(1);
    });

    this.vibrateBtn.addEventListener('click', () => {
      this.vibrateEnabled = !this.vibrateEnabled;
      this.vibrateBtn.classList.toggle('active', this.vibrateEnabled);
      this.vibrateBtn.setAttribute('aria-pressed', String(this.vibrateEnabled));
      this._syncRingingClass();
    });

    document.querySelectorAll('[data-phone-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.wakeBacklight();
        this.callbacks.onNoteKey?.(btn.dataset.phoneNote);
      });
    });

    document.querySelectorAll('[data-phone-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.wakeBacklight();
        this.callbacks.onActionKey?.(btn.dataset.phoneAction);
      });
    });
  }

  wakeBacklight() {
    this.lcd.classList.add('backlit');
    if (this.backlightTimer) {
      clearTimeout(this.backlightTimer);
      this.backlightTimer = null;
    }
    if (!this.isPlaying) {
      this.backlightTimer = setTimeout(() => {
        if (!this.isPlaying) {
          this.lcd.classList.remove('backlit');
        }
      }, 8000);
    }
  }

  _syncRingingClass() {
    this.handset.classList.toggle('ringing', this.isPlaying && this.vibrateEnabled);
  }

  setPlaying(playing, songName = '') {
    this.isPlaying = Boolean(playing);
    this.lcdSoftkeyPlay.textContent = this.isPlaying ? 'Stop' : 'Play';
    this.lcdSoftkeyPlay.classList.toggle('playing', this.isPlaying);
    this.naviLabel.textContent = this.isPlaying ? 'Stop' : 'Play';

    if (songName) {
      this.lcdTitle.textContent = `${this.isPlaying ? '♫' : '♪'} ${songName}`;
    }

    this._syncRingingClass();
    if (this.isPlaying) {
      if (this.backlightTimer) {
        clearTimeout(this.backlightTimer);
        this.backlightTimer = null;
      }
      this.lcd.classList.add('backlit');
    } else {
      this.highlightNote(-1);
      this.wakeBacklight();
    }
  }

  renderSong(song, error = null) {
    this.activeNoteIndex = -1;

    if (error || !song) {
      this.lcdTitle.textContent = '! RTTTL ERR';
      this.lcdMeta.innerHTML = '<span>Check syntax</span><span>ERR</span>';
      this.lcdNotes.innerHTML = '';
      const errBox = document.createElement('div');
      errBox.className = 'lcd-error';
      errBox.textContent = error?.token
        ? `BAD TOKEN: ${error.token}`
        : error?.message || 'INVALID RTTTL';
      this.lcdNotes.appendChild(errBox);
      return;
    }

    this.lcdTitle.textContent = `${this.isPlaying ? '♫' : '♪'} ${song.name}`;
    this.lcdMeta.innerHTML = `<span>d=${song.defaults.d} o=${song.defaults.o} b=${song.bpm}</span><span>${song.notes.length}n</span>`;

    this.lcdNotes.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (const note of song.notes) {
      const span = document.createElement('span');
      span.className = 'lcd-note';
      span.dataset.lcdIdx = String(note.index);
      span.textContent = note.raw;
      span.addEventListener('click', () => {
        this.wakeBacklight();
        this.callbacks.onLcdNoteClick?.(note);
      });
      span.addEventListener('dblclick', () => {
        this.wakeBacklight();
        this.callbacks.onLcdNoteDoubleClick?.(note);
      });
      frag.appendChild(span);
    }

    const cursor = document.createElement('span');
    cursor.className = 'lcd-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    frag.appendChild(cursor);

    this.lcdNotes.appendChild(frag);
    this.wakeBacklight();
  }

  highlightNote(noteIndex) {
    if (this.activeNoteIndex !== -1) {
      const prev = this.lcdNotes.querySelector(`.lcd-note[data-lcd-idx="${this.activeNoteIndex}"]`);
      if (prev) prev.classList.remove('active');
    }
    this.activeNoteIndex = noteIndex;
    if (noteIndex !== -1) {
      const cur = this.lcdNotes.querySelector(`.lcd-note[data-lcd-idx="${noteIndex}"]`);
      if (cur) {
        cur.classList.add('active');
        // Keep the highlighted note visible inside the LCD without scrolling the page
        const top = cur.offsetTop - this.lcdNotes.offsetTop;
        const bottom = top + cur.offsetHeight;
        if (top < this.lcdNotes.scrollTop) {
          this.lcdNotes.scrollTop = Math.max(0, top - 4);
        } else if (bottom > this.lcdNotes.scrollTop + this.lcdNotes.clientHeight) {
          this.lcdNotes.scrollTop = bottom - this.lcdNotes.clientHeight + 4;
        }
      }
    }
  }
}
