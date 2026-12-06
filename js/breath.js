// 吹气检测：麦克风里的「气声」是宽频噪声，频谱平坦、低频能量重；说话、音乐则有清晰的谐波。
// 用响度（相对自适应的底噪）乘以频谱平坦度，得到 0–1 的风力。
export class Breath {
  constructor() {
    this.active = false;
    this.level = 0;
  }

  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.stream = stream;
    const src = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.3;
    src.connect(this.analyser);
    this.time = new Float32Array(this.analyser.fftSize);
    this.freq = new Float32Array(this.analyser.frequencyBinCount);
    this.floor = 0.01;
    this.active = true;
  }

  stop() {
    this.active = false;
    this.level = 0;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.ctx = this.stream = null;
  }

  // 每帧调用，返回此刻的风力 0–1
  read() {
    if (!this.active) return 0;
    const { analyser, time, freq } = this;
    analyser.getFloatTimeDomainData(time);
    let sum = 0;
    for (const v of time) sum += v * v;
    const rms = Math.sqrt(sum / time.length);
    // 底噪：安静时快速跟随，有声时极慢上浮
    this.floor += (rms - this.floor) * (rms < this.floor ? 0.2 : 0.002);
    analyser.getFloatFrequencyData(freq);
    const hz = this.ctx.sampleRate / analyser.fftSize;
    const lo = Math.floor(80 / hz);
    const hi = Math.floor(4000 / hz);
    let logSum = 0;
    let linSum = 0;
    let low = 0;
    for (let i = lo; i < hi; i++) {
      const p = 10 ** (freq[i] / 10) + 1e-12;
      logSum += Math.log(p);
      linSum += p;
      if (i * hz < 500) low += p;
    }
    const n = hi - lo;
    const flatness = Math.exp(logSum / n) / (linSum / n); // 0 = 纯音，1 = 白噪声
    const lowShare = low / linSum;
    const loud = Math.max(0, Math.min(1, (rms - this.floor * 2.5) / 0.12));
    // 平坦度是门槛（谐波丰富的人声、音乐几乎为 0），低频占比只做加成
    const breathy = Math.max(0, Math.min(1, (flatness - 0.1) / 0.25)) * (0.7 + 0.3 * Math.min(1, lowShare * 1.5));
    const g = loud * breathy;
    this.level += (g - this.level) * (g > this.level ? 0.5 : 0.15);
    return this.level;
  }
}
