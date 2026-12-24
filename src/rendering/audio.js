/**
 * 程序合成音效（Web Audio API），不加载任何外部音频资源。
 * 浏览器需要一次用户手势后才能播放；静音开关会立即生效。
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.lastPlayed = new Map();
    this.volume = 0.5;
  }

  get supported() {
    return typeof window !== 'undefined' && Boolean(window.AudioContext || window.webkitAudioContext);
  }

  /** 在用户手势中调用，创建/恢复 AudioContext。 */
  unlock() {
    if (this.ctx && this.ctx.state === 'running') return true;
    if (typeof window === 'undefined') return false;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      if (!this.ctx) {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        this.master.connect(this.ctx.destination);
        const length = Math.floor(this.ctx.sampleRate * 1.0);
        const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
        this.noiseBuffer = buffer;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.muted) this.unlock();
    if (this.ctx && this.master) {
      const target = this.muted ? 0 : this.volume;
      this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
    return this.muted;
  }

  _canPlay() {
    return !this.muted && this.ctx && this.ctx.state === 'running';
  }

  _throttle(key, minGap) {
    const now = this.ctx.currentTime;
    const last = this.lastPlayed.get(key);
    if (last != null && now - last < minGap) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  _tone({ freq, endFreq = freq, type = 'sine', dur = 0.14, gain = 0.1, delay = 0, attack = 0.006 }) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(env);
    env.connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  _noise({ dur = 0.1, gain = 0.06, type = 'bandpass', freq = 1400, q = 0.9, delay = 0 }) {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    src.start(now, Math.random() * 0.5, dur + 0.03);
  }

  _fang() {
    this._tone({ freq: 180, endFreq: 54, type: 'sine', dur: 0.22, gain: 0.24 });
    this._tone({ freq: 100, endFreq: 46, type: 'square', dur: 0.15, gain: 0.055 });
    this._noise({ dur: 0.11, gain: 0.12, type: 'lowpass', freq: 1100, q: 0.7 });
    this._tone({ freq: 1320, endFreq: 880, type: 'triangle', dur: 0.06, gain: 0.05, delay: 0.015 });
  }

  _drain(tick = 1) {
    const base = 470 - Math.min(3, Math.max(0, tick - 1)) * 48;
    this._tone({ freq: base, endFreq: 155, type: 'sine', dur: 0.16, gain: 0.085 });
    this._noise({ dur: 0.06, gain: 0.035, type: 'bandpass', freq: 760, q: 1.2 });
  }

  _heal() {
    this._tone({ freq: 560, endFreq: 790, type: 'triangle', dur: 0.16, gain: 0.04, delay: 0.03 });
  }

  _cast(event) {
    this._noise({ dur: 0.16, gain: 0.05, type: 'highpass', freq: 1900, q: 0.7 });
    const cards = Array.isArray(event.cards) ? event.cards : [];
    cards.forEach((card, i) => {
      const base = 250 + (Number(card.rank) || 1) * 21;
      const detune = 0.96 + Math.random() * 0.08;
      const delay = 0.035 + i * 0.045;
      this._tone({ freq: base * detune, type: 'triangle', dur: 0.11, gain: 0.045, delay });
      this._tone({ freq: base * 1.5 * detune, type: 'sine', dur: 0.08, gain: 0.026, delay: delay + 0.012 });
      if (card.high) {
        this._tone({ freq: base * 2 * detune, type: 'sine', dur: 0.09, gain: 0.03, delay: delay + 0.025 });
      }
    });
  }

  _cardHit(rank = 1, high = false) {
    const base = 390 + Math.min(13, Math.max(1, rank)) * 25 + (high ? 110 : 0);
    this._tone({ freq: base, endFreq: base * 1.45, type: 'sine', dur: 0.12, gain: 0.11 });
    this._tone({ freq: base * 2.02, endFreq: base * 2.2, type: 'triangle', dur: 0.07, gain: 0.035 });
    this._noise({ dur: 0.055, gain: 0.055, type: 'bandpass', freq: 2400, q: 1.3 });
  }

  _hitBlip(kind) {
    const tones = {
      lance: [540, 210, 'triangle'],
      shieldBash: [230, 110, 'square'],
      blade: [780, 480, 'triangle'],
      bomb: [140, 48, 'sawtooth'],
      poison: [330, 250, 'sine'],
      poisonTick: [285, 225, 'sine'],
      frost: [860, 1220, 'sine'],
      lightning: [1350, 240, 'square'],
      boomerang: [650, 880, 'triangle'],
      turret: [470, 290, 'square'],
      phantom: [930, 170, 'sawtooth'],
      cannon: [150, 42, 'sawtooth'],
      web: [310, 170, 'triangle'],
      magnetAttract: [420, 640, 'sine'],
      magnetRepel: [640, 350, 'sine'],
      swarm: [530, 460, 'triangle'],
      basic: [340, 195, 'square'],
      counterBasic: [300, 175, 'square'],
      counterStrike: [190, 66, 'sawtooth']
    };
    const [freq, endFreq, type] = tones[kind] ?? [420, 260, 'triangle'];
    this._tone({ freq, endFreq, type, dur: 0.1, gain: 0.065 });
    if (kind === 'bomb' || kind === 'cannon' || kind === 'counterStrike') {
      this._noise({ dur: 0.12, gain: 0.06, type: 'lowpass', freq: 700, q: 0.7 });
    } else {
      this._noise({ dur: 0.045, gain: 0.028, type: 'bandpass', freq: 1900, q: 1.1 });
    }
  }

  _genericCast() {
    this._tone({ freq: 300, endFreq: 440, type: 'triangle', dur: 0.09, gain: 0.035 });
    this._noise({ dur: 0.07, gain: 0.022, type: 'highpass', freq: 1700, q: 0.7 });
  }

  _bounce() {
    if (!this._throttle('bounce', 0.045)) return;
    this._tone({ freq: 880, endFreq: 620, type: 'triangle', dur: 0.045, gain: 0.028 });
  }

  _death() {
    this._tone({ freq: 190, endFreq: 42, type: 'sawtooth', dur: 0.55, gain: 0.11 });
    this._noise({ dur: 0.32, gain: 0.085, type: 'lowpass', freq: 620, q: 0.6 });
    this._tone({ freq: 330, endFreq: 110, type: 'triangle', dur: 0.4, gain: 0.055, delay: 0.03 });
  }

  _end(result) {
    const notes = result?.isDraw || result?.timedOut
      ? [392.0, 493.88, 587.33]
      : [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      this._tone({ freq, type: 'triangle', dur: 0.75, gain: 0.045, delay: i * 0.07, attack: 0.03 });
      this._tone({ freq: freq / 2, type: 'sine', dur: 0.8, gain: 0.038, delay: i * 0.07, attack: 0.03 });
    });
    this._noise({ dur: 0.5, gain: 0.022, type: 'highpass', freq: 2600, q: 0.5 });
  }

  _start() {
    this._tone({ freq: 392, type: 'sine', dur: 0.16, gain: 0.045 });
    this._tone({ freq: 587.33, type: 'sine', dur: 0.2, gain: 0.04, delay: 0.09 });
  }

  playEvent(event) {
    if (!this._canPlay()) return;
    try {
      switch (event.type) {
        case 'battleStart':
          this._start();
          break;
        case 'hit':
          if (event.kind === 'fang') this._fang();
          else if (event.kind === 'drain') {
            if (this._throttle('drain', 0.03)) this._drain(event.tick);
          } else if (event.kind === 'card') {
            if (this._throttle('cardHit', 0.018)) this._cardHit(event.rank, event.high);
          } else if (this._throttle(`hit-${event.kind}`, 0.04)) this._hitBlip(event.kind);
          break;
        case 'heal':
          if (this._throttle('heal', 0.05)) this._heal();
          break;
        case 'cast':
          if (Array.isArray(event.cards)) this._cast(event);
          else if (this._throttle('cast', 0.05)) this._genericCast();
          break;
        case 'basicShot':
          if (this._throttle('basicShot', 0.035)) {
            this._tone({ freq: 520, endFreq: 760, type: 'triangle', dur: 0.055, gain: 0.028 });
          }
          break;
        case 'explosion':
          this._tone({ freq: 120, endFreq: 38, type: 'sawtooth', dur: 0.34, gain: 0.13 });
          this._noise({ dur: 0.26, gain: 0.11, type: 'lowpass', freq: 640, q: 0.7 });
          break;
        case 'lightning':
          this._noise({ dur: 0.16, gain: 0.085, type: 'highpass', freq: 2200, q: 0.6 });
          this._tone({ freq: 1500, endFreq: 240, type: 'square', dur: 0.16, gain: 0.055 });
          break;
        case 'projectileBlock':
          if (this._throttle('block', 0.05)) {
            this._tone({ freq: 1180, endFreq: 760, type: 'triangle', dur: 0.08, gain: 0.05 });
          }
          break;
        case 'counterReady':
          this._tone({ freq: 440, endFreq: 740, type: 'triangle', dur: 0.14, gain: 0.05 });
          this._tone({ freq: 880, type: 'sine', dur: 0.1, gain: 0.03, delay: 0.05 });
          break;
        case 'basicExplosion':
          if (this._throttle('basicExplosion', 0.08)) {
            this._tone({ freq: 180, endFreq: 70, type: 'triangle', dur: 0.09, gain: 0.045 });
            this._noise({ dur: 0.06, gain: 0.035, type: 'lowpass', freq: 900, q: 0.8 });
          }
          break;
        case 'lightningBlink':
          this._noise({ dur: 0.14, gain: 0.07, type: 'highpass', freq: 2400, q: 0.6 });
          this._tone({ freq: 1400, endFreq: 320, type: 'square', dur: 0.12, gain: 0.045 });
          break;
        case 'counterBlink':
          if (this._throttle('counterBlink', 0.05)) {
            this._tone({ freq: 700, endFreq: 320, type: 'triangle', dur: 0.1, gain: 0.045 });
            this._noise({ dur: 0.06, gain: 0.03, type: 'bandpass', freq: 1500, q: 1 });
          }
          break;
        case 'trapTrigger':
          if (this._throttle('trapTrigger', 0.05)) {
            this._tone({ freq: 320, endFreq: 190, type: 'square', dur: 0.1, gain: 0.035 });
          }
          break;
        case 'bombStick':
          if (this._throttle('bombStick', 0.05)) {
            this._tone({ freq: 340, endFreq: 240, type: 'sine', dur: 0.06, gain: 0.035 });
          }
          break;
        case 'projectileBounce':
          this._bounce();
          break;
        case 'summonDeath':
          if (this._throttle('summonDeath', 0.035)) {
            this._tone({ freq: 560, endFreq: 170, type: 'triangle', dur: 0.09, gain: 0.045 });
            this._noise({ dur: 0.05, gain: 0.025, type: 'bandpass', freq: 1800, q: 1.1 });
          }
          break;
        case 'death':
          this._death();
          break;
        case 'battleEnd':
          this._end(event);
          break;
        default:
          break;
      }
    } catch {
      // 音频失败不应影响游戏运行。
    }
  }
}
