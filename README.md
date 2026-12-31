# RingtoneIt — Nostalgic RTTTL Ringtone Composer

**Live App:** https://christlc.github.io/ringtoneit/

A modern, zero-build-step web studio for composing, previewing, exporting, and sharing nostalgic **RTTTL (Ringing Tone Text Transfer Language)** ringtones.

## Features

- **Spec-Compliant RTTTL Editor**: Real-time validation, inline error token jump, live duration & note counts, and support for dotted notes before or after octave (`4c.5` and `4c5.`), pauses (`p`), and European `h` notation.
- **Interactive Virtual 3310 Handset**: Side-by-side monochrome backlit LCD phone (tabbed on mobile) showing live RTTTL notes with inverted active-note highlighting, working Nokia 3310 T9 composer keypad (`1–7` notes, `8/9` length, `0` pause, `*` octave, `#` sharp, `C` clear, `▲/▼` presets), auto-backlight, ring-vibrate animation, and 4 Xpress-on faceplate colors.
- **Interactive Mini Piano & "Surprise Me" Generator**: Overlapping piano keyboard with QWERTY typing, cursor-aware insertion, clickable note ribbon, unified Undo/Redo, and 1-click pentatonic/chiptune melody generator.
- **Live Controls & Visualizer**: Real-time BPM slider, ±1 octave transpose, loop mode, master volume, HiDPI FFT visualizer, and synchronized active-note ribbon.
- **5 Nostalgic Synth Voices**: **Nokia Piezo**, **Retro 8-Bit**, **Phone**, **Classic FM**, and **Music Box** — used identically for both live preview and offline WAV rendering.
- **Multi-Format Export**:
  - **WAV Audio (`.wav`)** — 16-bit PCM rendered via `Tone.Offline()` matching the active synth voice.
  - **Standard MIDI (`.mid`)** — Pure-JS SMF Format 0 export.
  - **RTTTL Text (`.rtttl`)** — Raw melody file.
  - **Arduino / ESP32 Sketch** — Copy-ready `tone()` C++ code for passive piezo buzzers.
- **Desktop-to-Phone Sharing**: Shareable URLs preserving both tune and sound style (`?ringtone=...&style=...`), native Web Share API support, and an instant scannable **SVG QR Code**.
- **Saved Library & Offline PWA**: Auto-saves drafts and lets you bookmark custom ringtones in `localStorage`, supports `.rtttl`/`.txt` drag-and-drop import, Light/Dark themes, and offline PWA caching.

## Project Structure

```text
├── index.html                   # App entry point
├── manifest.webmanifest         # PWA manifest
├── sw.js                        # Offline service worker
├── styles/
│   └── main.css                 # Self-contained responsive light/dark CSS
├── src/
│   ├── app.js                   # UI controller & keyboard shortcuts
│   ├── audio.js                 # Tone.js playback & Tone.Offline WAV engine
│   ├── exporters.js             # WAV, Standard MIDI, and Arduino exporters
│   ├── generator.js             # Generative pentatonic/chiptune melody composer
│   ├── parser.js                # RTTTL parser, validator, header, transpose & 3310 modifiers
│   ├── phone.js                 # Virtual 3310 handset LCD & T9 keypad controller
│   ├── presets.js               # Categorized public-domain & retro presets
│   ├── qr.js                    # Zero-dependency ISO/IEC 18004 SVG QR generator
│   ├── storage.js               # localStorage draft, library, and theme persistence
│   └── visualizer.js            # HiDPI FFT canvas visualizer
├── tests/
│   └── run-tests.mjs            # Zero-dependency Node unit test suite
└── .github/workflows/
    ├── deploy-pages.yml         # Test + GitHub Pages deploy (push to main/master)
    └── test.yml                 # Automated unit tests on pull requests
```

## Local Development & Testing

Because RingtoneIt uses native ES modules with zero build step, serve it with any static HTTP server:

```bash
python3 -m http.server 8000
# Open http://localhost:8000
```

Run the automated unit test suite (Node.js 16+):

```bash
node tests/run-tests.mjs
```

## RTTTL Format

An RTTTL string has three colon-separated sections:

```text
Title:Defaults:Notes
```

Example:

```text
GranVals:d=8,o=5,b=180:e6,d6,4f#,4g#,c#6,b,4d,4e,b,a,4c#,4e,2a
```
