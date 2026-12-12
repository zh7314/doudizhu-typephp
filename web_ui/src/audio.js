// 轻量 WebAudio 合成音效（无外部素材）
export class Sfx {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.noiseBuf = null;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  get now() {
    return this.ctx.currentTime;
  }

  tone(freq, dur, { type = 'sine', gain = 0.04, slide = null, delay = 0 } = {}) {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = this.now + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur = 0.18, { gain = 0.05, freq = 1800, delay = 0 } = {}) {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    if (!this.noiseBuf) {
      const len = Math.floor(ctx.sampleRate * 0.6);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    const t0 = this.now + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, t0);
    filter.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  select() {
    this.tone(1180, 0.05, { type: 'triangle', gain: 0.025 });
  }

  play() {
    this.noise(0.16, { gain: 0.05, freq: 2400 });
    this.tone(320, 0.07, { type: 'sine', gain: 0.02, slide: 180 });
  }

  pass() {
    this.tone(260, 0.1, { type: 'sine', gain: 0.02, slide: 210 });
  }

  bid() {
    this.tone(523, 0.12, { type: 'triangle', gain: 0.035 });
    this.tone(784, 0.16, { type: 'triangle', gain: 0.03, delay: 0.09 });
  }

  bigPlay() {
    this.noise(0.3, { gain: 0.06, freq: 1200 });
    this.tone(180, 0.3, { type: 'sawtooth', gain: 0.025, slide: 120 });
  }

  bomb() {
    this.noise(0.5, { gain: 0.12, freq: 500 });
    this.tone(120, 0.5, { type: 'sine', gain: 0.12, slide: 38 });
    this.tone(72, 0.45, { type: 'square', gain: 0.05, slide: 34 });
  }

  error() {
    this.tone(210, 0.12, { type: 'square', gain: 0.025, slide: 170 });
  }

  win() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, i) => this.tone(f, 0.35, {
      type: 'triangle', gain: 0.05, delay: i * 0.11,
    }));
  }

  lose() {
    [392, 330, 262].forEach((f, i) => this.tone(f, 0.4, {
      type: 'sine', gain: 0.045, delay: i * 0.14,
    }));
  }
}
