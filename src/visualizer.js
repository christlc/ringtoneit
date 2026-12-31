/**
 * HiDPI-aware FFT frequency bar visualizer with -Infinity/NaN clamping
 * and automatic idle animation shutdown to avoid wasted CPU cycles.
 */

export class AudioVisualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.analyser = null;
    this.isPlaying = false;
    this.rafId = null;
    this.values = [];
    this.smoothing = 0.22;
    this.decay = 0.9;
    this.width = 0;
    this.height = 0;

    this._resize = this._resize.bind(this);
    this._tick = this._tick.bind(this);

    this._resize();
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(this._resize);
      this._ro.observe(this.canvas);
    } else {
      window.addEventListener('resize', this._resize);
    }
    this._drawIdleBaseline();
  }

  refreshTheme() {
    if (!this.rafId) {
      this._drawIdleBaseline();
    }
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));

    if (this.width !== w || this.height !== h || this.canvas.width !== Math.round(w * dpr)) {
      this.width = w;
      this.height = h;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!this.rafId) {
        this._drawIdleBaseline();
      }
    }
  }

  start(analyser) {
    this.analyser = analyser;
    this.isPlaying = true;
    if (!this.rafId) {
      this.rafId = requestAnimationFrame(this._tick);
    }
  }

  stop() {
    this.isPlaying = false;
  }

  _drawIdleBaseline() {
    const { ctx, width, height } = this;
    ctx.clearRect(0, 0, width, height);
    const count = 32;
    const gap = 3;
    const barW = Math.max(2, (width - gap * (count + 1)) / count);
    const isDark = document.documentElement.dataset.theme === 'dark';

    ctx.fillStyle = isDark ? 'rgba(94, 234, 212, 0.16)' : 'rgba(20, 184, 166, 0.18)';
    for (let i = 0; i < count; i++) {
      const x = gap + i * (barW + gap);
      const barH = 4;
      this._roundRect(x, height - barH - 4, barW, barH, 2);
    }
  }

  _roundRect(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    ctx.fill();
  }

  _tick() {
    const { ctx, width, height } = this;
    ctx.clearRect(0, 0, width, height);

    let fftValues = null;
    if (this.analyser) {
      fftValues = this.analyser.getValue();
    }

    const count = fftValues ? fftValues.length : 32;
    if (this.values.length !== count) {
      this.values = new Array(count).fill(0);
    }

    let maxVal = 0;

    for (let i = 0; i < count; i++) {
      if (this.isPlaying && fftValues) {
        const db = fftValues[i];
        const target = Number.isFinite(db) ? Math.max(0, Math.min(1, (db + 96) / 76)) : 0;
        const prev = Number.isFinite(this.values[i]) ? this.values[i] : 0;
        this.values[i] = prev + (target - prev) * this.smoothing;
      } else {
        this.values[i] = (Number.isFinite(this.values[i]) ? this.values[i] : 0) * this.decay;
        if (this.values[i] < 0.005) {
          this.values[i] = 0;
        }
      }
      if (this.values[i] > maxVal) maxVal = this.values[i];
    }

    const gap = 3;
    const barW = Math.max(2, (width - gap * (count + 1)) / count);
    const padY = 4;
    const usableH = Math.max(8, height - padY * 2);

    const grad = ctx.createLinearGradient(0, height, 0, 0);
    grad.addColorStop(0, '#0D9488');
    grad.addColorStop(0.6, '#14B8A6');
    grad.addColorStop(1, '#5EEAD4');
    ctx.fillStyle = grad;

    for (let i = 0; i < count; i++) {
      const x = gap + i * (barW + gap);
      const barH = Math.max(4, this.values[i] * usableH);
      this._roundRect(x, height - barH - padY, barW, barH, 2.5);
    }

    if (!this.isPlaying && maxVal === 0) {
      this.rafId = null;
      this._drawIdleBaseline();
      return;
    }

    this.rafId = requestAnimationFrame(this._tick);
  }
}
