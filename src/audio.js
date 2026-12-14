// Pure Web Audio API Sound Synthesizer for Big Bass HNL
// Zero external audio dependencies — works seamlessly when embedded on 3rd-party sites

export class SoundEngine {
  constructor(audioSources = {}) {
    this.ctx = null;
    this.muted = false;
    this.masterGain = null;
    this._noiseBuffer = null;
    this._ajmoooSrc = audioSources.ajmooo || null;
    this._ajmoooBuffer = null;
    this._ajmoooLoading = false;
    this._ajmoooAudioEl = null;
  }

  setSources(audioSources = {}) {
    if (audioSources.ajmooo && audioSources.ajmooo !== this._ajmoooSrc) {
      this._ajmoooSrc = audioSources.ajmooo;
      this._ajmoooBuffer = null;
      this._ajmoooLoading = false;
      this._ajmoooAudioEl = null;
    }
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.38;
      this.masterGain.connect(this.ctx.destination);
      this._createNoiseBuffer();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this._preloadAjmooo();
  }

  _preloadAjmooo() {
    if (!this._ajmoooSrc || this._ajmoooBuffer || this._ajmoooLoading) return;
    this._ajmoooLoading = true;

    // Prepare HTMLAudio fallback immediately
    if (typeof Audio !== 'undefined' && !this._ajmoooAudioEl) {
      try {
        const el = new Audio(this._ajmoooSrc);
        el.preload = 'auto';
        this._ajmoooAudioEl = el;
      } catch {}
    }

    // Decode into Web Audio AudioBuffer for zero-latency playback routed through masterGain
    if (this.ctx && typeof fetch === 'function') {
      fetch(this._ajmoooSrc)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('HTTP ' + res.status))))
        .then((arr) => this.ctx.decodeAudioData(arr))
        .then((buf) => {
          this._ajmoooBuffer = buf;
        })
        .catch(() => {
          this._ajmoooLoading = false;
        });
    } else {
      this._ajmoooLoading = false;
    }
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.38, this.ctx.currentTime, 0.02);
    }
    if (this._ajmoooAudioEl) {
      this._ajmoooAudioEl.muted = this.muted;
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.5;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buffer;
  }

  _ready() {
    if (this.muted) return false;
    if (!this.ctx) this.unlock();
    return !!(this.ctx && this.masterGain && this.ctx.state === 'running');
  }

  _tone(freq, { type = 'sine', start = 0, duration = 0.14, gain = 0.25, slideTo = null, attack = 0.008 } = {}) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime + start;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _noise({ start = 0, duration = 0.2, gain = 0.18, filterFreq = 900, filterType = 'bandpass', q = 1.2 } = {}) {
    if (!this._ready() || !this._noiseBuffer) return;
    const now = this.ctx.currentTime + start;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  playButtonClick() {
    this._tone(680, { type: 'triangle', duration: 0.045, gain: 0.15, slideTo: 420 });
  }

  playSpinStart() {
    this._tone(240, { type: 'triangle', duration: 0.12, gain: 0.22, slideTo: 520 });
    this._noise({ duration: 0.11, gain: 0.1, filterFreq: 1400, filterType: 'bandpass' });
  }

  playReelTick() {
    this._tone(320 + Math.random() * 80, { type: 'sine', duration: 0.025, gain: 0.04, slideTo: 180 });
  }

  playReelStop(colIndex) {
    const base = 115 + colIndex * 14;
    this._tone(base, { type: 'sine', duration: 0.11, gain: 0.32, slideTo: 55 });
    this._tone(base * 2.1, { type: 'triangle', duration: 0.055, gain: 0.1, slideTo: base });
  }

  playScatterLand(count) {
    // Rising triumphant Dalmatian bell + horn chord for 1st, 2nd, 3rd+ Marko Livaja Scatter!
    const root = [440, 554.37, 659.25, 783.99, 880][Math.min(4, Math.max(0, count - 1))];
    this._tone(root, { type: 'sawtooth', duration: 0.28, gain: 0.16 });
    this._tone(root * 1.5, { type: 'triangle', start: 0.04, duration: 0.34, gain: 0.22 });
    this._tone(root * 2, { type: 'sine', start: 0.08, duration: 0.4, gain: 0.18 });
  }

  playWildLand() {
    // Heroic Captain #10 brass sparkle
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone(f, { type: 'triangle', start: idx * 0.045, duration: 0.28, gain: 0.2 });
    });
  }

  playAnticipationPulse(step = 0) {
    const freq = 260 + step * 35;
    this._tone(freq, { type: 'sine', duration: 0.12, gain: 0.15, slideTo: freq * 1.25 });
    this._tone(90, { type: 'sine', duration: 0.1, gain: 0.22, slideTo: 58 });
  }

  playLineWin(mult) {
    if (mult >= 15) {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
      notes.forEach((f, i) => {
        this._tone(f, { type: 'triangle', start: i * 0.06, duration: 0.34, gain: 0.24 });
      });
    } else if (mult >= 3) {
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((f, i) => {
        this._tone(f, { type: 'triangle', start: i * 0.055, duration: 0.25, gain: 0.2 });
      });
    } else {
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((f, i) => {
        this._tone(f, { type: 'sine', start: i * 0.05, duration: 0.18, gain: 0.16 });
      });
    }
  }

  playCastHook() {
    // Crisp fishing rod whip + light water plop
    this._noise({ duration: 0.09, gain: 0.11, filterFreq: 2100, filterType: 'bandpass', q: 1.8 });
    this._tone(480, { type: 'sine', duration: 0.08, gain: 0.12, slideTo: 860 });
  }

  playFishCollect(index = 0, isBig = false) {
    // Ascending major pentatonic melody so multi-fish catches sound joyful & rhythmic!
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];
    const pitch = pentatonic[Math.min(pentatonic.length - 1, index)];
    // Water splash burst
    this._noise({ duration: 0.14, gain: isBig ? 0.2 : 0.12, filterFreq: 1700, filterType: 'bandpass', q: 1.0 });
    // Hooked chime + harmonic sparkle
    this._tone(pitch, { type: 'triangle', duration: isBig ? 0.3 : 0.18, gain: 0.24, slideTo: pitch * 1.12 });
    this._tone(pitch * 1.5, { type: 'sine', start: 0.04, duration: isBig ? 0.34 : 0.2, gain: 0.18 });
    if (isBig) {
      this._tone(pitch * 2, { type: 'triangle', start: 0.09, duration: 0.42, gain: 0.22 });
    }
  }

  playCatchSlam(index = 0, isBig = false) {
    // Satisfying coin-register catch impact when fish lands in Livaja's hands
    const pentatonic = [659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0];
    const f = pentatonic[Math.min(pentatonic.length - 1, index)];
    this._tone(160, { type: 'sine', duration: 0.09, gain: isBig ? 0.3 : 0.18, slideTo: 70 });
    this._tone(f, { type: 'sine', start: 0.01, duration: 0.16, gain: 0.22 });
    this._tone(f * 1.5, { type: 'triangle', start: 0.04, duration: 0.22, gain: 0.16 });
  }

  playHookPull() {
    // Fishing reel zip + upward water splash
    for (let i = 0; i < 6; i++) {
      this._tone(420 + i * 70, { type: 'square', start: i * 0.04, duration: 0.035, gain: 0.08 });
    }
    this._noise({ start: 0.18, duration: 0.35, gain: 0.22, filterFreq: 1100, filterType: 'bandpass', q: 0.9 });
  }

  playBazooka() {
    // Whistle + deep boom + sparkling fish scatter
    this._tone(900, { type: 'sine', duration: 0.22, gain: 0.15, slideTo: 240 });
    this._tone(110, { type: 'sawtooth', start: 0.2, duration: 0.45, gain: 0.34, slideTo: 35 });
    this._noise({ start: 0.2, duration: 0.48, gain: 0.32, filterFreq: 420, filterType: 'lowpass' });
  }

  playFlare() {
    // Torcida stadium flare whoosh & crackle
    this._noise({ duration: 0.55, gain: 0.24, filterFreq: 1600, filterType: 'bandpass', q: 1.5 });
    this._tone(340, { type: 'sawtooth', duration: 0.32, gain: 0.14, slideTo: 720 });
  }

  playNudge() {
    this._tone(180, { type: 'triangle', duration: 0.16, gain: 0.25, slideTo: 120 });
    this._tone(360, { type: 'sine', start: 0.06, duration: 0.16, gain: 0.16, slideTo: 240 });
  }

  // Plays the iconic "AJMOOOOO!" shout cleanly when Free Games are hit!
  playFreeSpinsHit() {
    if (this.muted) return;
    this.unlock();

    // 1. Prefer decoded Web Audio buffer (zero latency, clean gain control)
    if (this._ajmoooBuffer && this.ctx && this.masterGain && this.ctx.state === 'running') {
      const src = this.ctx.createBufferSource();
      src.buffer = this._ajmoooBuffer;
      const g = this.ctx.createGain();
      g.gain.value = 1.95; // Punchy clear voice level over masterGain (0.38 * 1.95 ≈ 0.74)
      src.connect(g);
      g.connect(this.masterGain);
      src.start(0);
      return;
    }

    // 2. HTMLAudioElement fallback (e.g. if buffer is still decoding on first hit)
    if (this._ajmoooSrc && typeof Audio !== 'undefined') {
      try {
        const el = this._ajmoooAudioEl || new Audio(this._ajmoooSrc);
        el.currentTime = 0;
        el.volume = 0.85;
        el.muted = this.muted;
        const p = el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => this.playFreeSpinsTrigger());
        }
        return;
      } catch {}
    }

    // 3. Fallback synth fanfare if no voice asset is configured
    this.playFreeSpinsTrigger();
  }

  playFreeSpinsTrigger() {
    // Celebratory HNL stadium fanfare!
    const melody = [
      [523.25, 0.00, 0.14],
      [659.25, 0.12, 0.14],
      [783.99, 0.24, 0.14],
      [1046.5, 0.36, 0.38],
      [783.99, 0.56, 0.12],
      [1046.5, 0.68, 0.52],
    ];
    for (const [f, s, d] of melody) {
      this._tone(f, { type: 'sawtooth', start: s, duration: d, gain: 0.16 });
      this._tone(f * 0.5, { type: 'triangle', start: s, duration: d, gain: 0.18 });
    }
  }

  playRetrigger() {
    const notes = [587.33, 739.99, 880, 1174.66, 1479.98];
    notes.forEach((f, idx) => {
      this._tone(f, { type: 'sawtooth', start: idx * 0.075, duration: 0.35, gain: 0.18 });
      this._tone(f * 1.5, { type: 'triangle', start: idx * 0.075 + 0.02, duration: 0.3, gain: 0.14 });
    });
  }

  playCoinTick(progress = 0.5) {
    const freq = 900 + progress * 750;
    this._tone(freq, { type: 'sine', duration: 0.04, gain: 0.11, slideTo: freq * 1.2 });
  }
}
