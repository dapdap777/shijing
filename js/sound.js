// 声景：古筝般的拨弦 + 环境音（雨、水、风、鸟、钟），全部由 Web Audio 实时合成，无任何音频文件。
import { mulberry32 } from './rng.js';

const SCALES = {
  gong: [0, 2, 4, 7, 9, 12, 14, 16], // 宫调式：明亮
  yu: [0, 3, 5, 7, 10, 12, 15, 17], //   羽调式：清冷、哀婉
};

export class Ambience {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.scene = null;
    this.timers = [];
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // 合成混响
    this.reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 3.2;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    this.reverb.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.55;
    this.reverb.connect(this.wet).connect(this.master);

    // 噪声源
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const noise = () => {
      const s = ctx.createBufferSource();
      s.buffer = nb;
      s.loop = true;
      s.start();
      return s;
    };
    const lfo = (freq, depth, target) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = freq;
      g.gain.value = depth;
      o.connect(g).connect(target);
      o.start();
    };

    // 持续音垫
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 700;
    lfo(0.05, 300, padFilter.frequency);
    padFilter.connect(this.padGain).connect(this.master);
    this.padGain.connect(this.reverb);
    this.padOscs = [1, 1.5, 2, 3].map((m, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'triangle' : 'sine';
      o.frequency.value = 110 * m;
      o.detune.value = (i - 1.5) * 4;
      const g = ctx.createGain();
      g.gain.value = [0.5, 0.25, 0.2, 0.08][i];
      o.connect(g).connect(padFilter);
      o.start();
      return { o, m };
    });

    // 雨
    this.rain = ctx.createGain();
    this.rain.gain.value = 0;
    const rh = ctx.createBiquadFilter();
    rh.type = 'highpass';
    rh.frequency.value = 900;
    const rl = ctx.createBiquadFilter();
    rl.type = 'lowpass';
    rl.frequency.value = 7000;
    noise().connect(rh).connect(rl).connect(this.rain).connect(this.master);

    // 水
    this.water = ctx.createGain();
    this.water.gain.value = 0;
    const wl = ctx.createBiquadFilter();
    wl.type = 'lowpass';
    wl.frequency.value = 420;
    const wmod = ctx.createGain();
    wmod.gain.value = 0.6;
    lfo(0.13, 0.4, wmod.gain);
    noise().connect(wl).connect(wmod).connect(this.water).connect(this.master);

    // 风
    this.windG = ctx.createGain();
    this.windG.gain.value = 0;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.value = 520;
    lfo(0.07, 320, bp.frequency);
    const wm = ctx.createGain();
    wm.gain.value = 0.7;
    lfo(0.11, 0.3, wm.gain);
    noise().connect(bp).connect(wm).connect(this.windG).connect(this.master);
  }

  async enable() {
    this.init();
    await this.ctx.resume();
    this.enabled = true;
    this.master.gain.setTargetAtTime(0.9, this.ctx.currentTime, 0.8);
    this.apply();
  }

  disable() {
    this.enabled = false;
    this.clearTimers();
    if (this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
  }

  setScene(parsed) {
    this.scene = parsed;
    if (this.enabled) this.apply();
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  every(fn, min, max) {
    const tick = () => {
      if (!this.enabled) return;
      fn();
      this.timers.push(setTimeout(tick, (min + Math.random() * (max - min)) * 1000));
    };
    this.timers.push(setTimeout(tick, (min * 0.3 + Math.random() * min) * 1000));
  }

  apply() {
    const p = this.scene;
    if (!p || !this.ctx) return;
    const { tags, mood } = p;
    const now = this.ctx.currentTime;
    const rng = mulberry32(p.seed);
    // 调性随诗而定
    const roots = [130.81, 146.83, 164.81, 174.61, 196.0];
    this.root = roots[Math.floor(rng() * roots.length)] / (mood === 'sad' ? 1.12 : 1);
    this.scale = mood === 'sad' || p.time === 'night' || p.season === 'autumn' ? SCALES.yu : SCALES.gong;
    this.padOscs.forEach(({ o, m }) => o.frequency.setTargetAtTime((this.root / 2) * m, now, 1.5));
    this.padGain.gain.setTargetAtTime(0.05, now, 2);
    this.rain.gain.setTargetAtTime(tags.rain ? 0.11 : 0, now, 1.2);
    this.water.gain.setTargetAtTime(tags.water ? (tags.waterfall ? 0.2 : 0.09) : 0, now, 1.2);
    this.windBase = tags.wind ? 0.12 : tags.snow ? 0.06 : 0.02;
    this.windG.gain.setTargetAtTime(this.windBase, now, 1.2);

    this.clearTimers();
    const slow = mood === 'sad' ? 1.6 : 1;
    this.every(() => this.phrase(), 1.6 * slow, 4.2 * slow);
    if (tags.bird || tags.goose) this.every(() => this.chirp(), 2.5, 7);
    if (tags.bell) this.every(() => this.bell(), 9, 16);
  }

  phrase() {
    const n = Math.random() < 0.35 ? 2 + Math.floor(Math.random() * 3) : 1;
    let deg = Math.floor(Math.random() * this.scale.length);
    for (let i = 0; i < n; i++) {
      const semis = this.scale[Math.max(0, Math.min(this.scale.length - 1, deg))];
      this.pluck(this.root * Math.pow(2, semis / 12), this.ctx.currentTime + i * (0.18 + Math.random() * 0.2));
      deg += Math.random() < 0.5 ? -1 : 1;
    }
  }

  // 拨弦：带滑音的三角波 + 泛音，模拟古筝的"按、滑"
  pluck(freq, when) {
    const { ctx } = this;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.16, when + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 2.8);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq * 8, when);
    f.frequency.exponentialRampToValueAtTime(freq * 1.5, when + 1.2);
    [1, 2, 3].forEach((h, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(freq * h * 1.025, when);
      o.frequency.exponentialRampToValueAtTime(freq * h, when + 0.07);
      if (Math.random() < 0.18 && i === 0) {
        o.frequency.setValueAtTime(freq, when + 0.5);
        o.frequency.linearRampToValueAtTime(freq * 1.12, when + 0.8);
      }
      const og = ctx.createGain();
      og.gain.value = [1, 0.3, 0.12][i];
      o.connect(og).connect(f);
      o.start(when);
      o.stop(when + 3);
    });
    f.connect(g);
    g.connect(this.master);
    g.connect(this.reverb);
  }

  // 点画面时的回应：水面是一滴水声 + 一个高音，落墨是一个低沉的拨弦
  touch(kind) {
    if (!this.enabled || !this.ctx) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    if (kind === 'water') {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(900, t);
      o.frequency.exponentialRampToValueAtTime(260, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g).connect(this.master);
      g.connect(this.reverb);
      o.start(t);
      o.stop(t + 0.3);
      const deg = this.scale[3 + Math.floor(Math.random() * 4)];
      this.pluck(this.root * 2 * Math.pow(2, deg / 12), t + 0.06);
    } else if (kind === 'seal') {
      // 钤印：石章落在纸上的一声闷响
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(60, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.2);
    } else {
      this.pluck(this.root / 2 * Math.pow(2, this.scale[Math.floor(Math.random() * 3)] / 12), t);
    }
  }

  // 吹气时风声随之涨落（带宽也随风力打开，更像呼啸）
  gust(g) {
    if (!this.enabled || !this.ctx || Math.abs(g - (this.lastGust || 0)) < 0.02) return;
    this.lastGust = g;
    this.windG.gain.setTargetAtTime((this.windBase || 0.02) + g * 0.4, this.ctx.currentTime, g > 0.1 ? 0.08 : 0.5);
  }

  // 录制时把声景一并接入视频
  stream() {
    this.init();
    if (!this.dest) {
      this.dest = this.ctx.createMediaStreamDestination();
      this.master.connect(this.dest);
    }
    return this.dest.stream;
  }

  chirp() {
    const { ctx } = this;
    const reps = 2 + Math.floor(Math.random() * 3);
    const base = 2200 + Math.random() * 1600;
    for (let i = 0; i < reps; i++) {
      const t = ctx.currentTime + i * 0.11;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * 1.45, t + 0.06);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.025, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o.connect(g).connect(this.master);
      g.connect(this.reverb);
      o.start(t);
      o.stop(t + 0.1);
    }
  }

  // 寺钟：非谐和泛音，长余韵
  bell() {
    const { ctx } = this;
    const t = ctx.currentTime;
    const f0 = 98;
    [1, 2.76, 5.4, 8.93].forEach((m, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f0 * m;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime([0.12, 0.06, 0.03, 0.015][i], t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 7 - i * 1.2);
      o.connect(g).connect(this.master);
      g.connect(this.reverb);
      o.start(t);
      o.stop(t + 7);
    });
  }
}
