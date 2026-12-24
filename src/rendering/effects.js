import { RNG } from '../core/rng.js';
import { formatAmount } from '../ui/format.js';

const HIT_STYLES = {
  lance: { colors: ['#fff1b8', '#ffd166', '#ffffff'], count: 12, ring: '#ffd166', spread: 1.0 },
  shieldBash: { colors: ['#d8f5ff', '#6fd6ff', '#ffffff'], count: 10, ring: '#6fd6ff', spread: 0.85 },
  blade: { colors: ['#ffe0ef', '#ff8fc7', '#ffffff'], count: 9, ring: '#ff8fc7', spread: 0.8 },
  bomb: { colors: ['#ffe0b8', '#ff9f43', '#ff5b3d', '#ffffff'], count: 18, ring: '#ff9f43', spread: 1.5 },
  poison: { colors: ['#e2ffc2', '#7ee05a', '#d9ffc0'], count: 10, ring: '#7ee05a', spread: 0.95 },
  poisonTick: { colors: ['#b6ff9c', '#5fbf4a'], count: 5, ring: '#7ee05a', spread: 0.55 },
  frost: { colors: ['#effdff', '#7fe4ff', '#5ccdf2', '#ffffff'], count: 10, ring: '#7fe4ff', spread: 0.95 },
  freeze: { colors: ['#ffffff', '#b9f4ff', '#5ccdf2'], count: 16, ring: '#b9f4ff', spread: 1.2 },
  lightning: { colors: ['#fff8c9', '#ffe066', '#8fdcff', '#ffffff'], count: 18, ring: '#ffe066', spread: 1.4 },
  boomerang: { colors: ['#fff5d1', '#ffd166', '#2e9e97', '#ffffff'], count: 9, ring: '#ffd166', spread: 0.85 },
  turret: { colors: ['#fff0cf', '#ffb347', '#ffffff'], count: 7, ring: '#ffb347', spread: 0.7 },
  phantom: { colors: ['#ecdeff', '#b28dff', '#ffffff'], count: 14, ring: '#b28dff', spread: 1.15 },
  cannon: { colors: ['#ffe0cf', '#ff7b54', '#3a3337', '#ffffff'], count: 16, ring: '#ff7b54', spread: 1.4 },
  web: { colors: ['#e9ffd0', '#9be564', '#ffffff'], count: 10, ring: '#9be564', spread: 0.9 },
  magnetAttract: { colors: ['#ffd0e4', '#ff5fa2', '#ffffff'], count: 10, ring: '#ff5fa2', spread: 0.95 },
  magnetRepel: { colors: ['#d5ecff', '#5fb8ff', '#ffffff'], count: 10, ring: '#5fb8ff', spread: 0.95 },
  swarm: { colors: ['#fff3c4', '#ffd23f', '#3a2607'], count: 6, ring: '#ffd23f', spread: 0.55 },
  basicExplosion: { colors: ['#ffe0b8', '#ff9f43', '#fff3c4', '#ffffff'], count: 8, ring: '#ff9f43', spread: 0.7 },
  basic: { colors: ['#fff7ea', '#ffe0b8', '#ffffff'], count: 5, ring: '#ffe3bd', spread: 0.45 },
  counterBasic: { colors: ['#ffe3c4', '#e29352', '#ffffff'], count: 7, ring: '#ffd08a', spread: 0.65 },
  counterStrike: { colors: ['#fff0db', '#ff9c4a', '#ffd08a', '#ffffff'], count: 18, ring: '#ff9c4a', spread: 1.45 }
};

/**
 * 纯表现层特效：浮动数字、火花、血滴、冲击环、命中闪光。
 * 不读写模拟状态，也不消耗对局 RNG；所有粒子按视觉时钟解析式计算。
 */
export class Effects {
  constructor() {
    this.rng = new RNG(0x5eedc0de);
    this.items = [];
    this.flashes = new Map();
    this.seq = 0;
  }

  reset() {
    this.items = [];
    this.flashes = new Map();
    this.seq = 0;
    this.rng.reset();
  }

  _add(item) {
    this.seq += 1;
    this.items.push({ id: this.seq, ...item });
  }

  _addFloat(text, x, y, color, size, born, life = 0.9, opts = {}) {
    this._add({
      kind: 'float',
      born,
      life,
      x: x + this.rng.range(-11, 11),
      y: y - 16 + this.rng.range(-5, 5),
      text,
      color,
      size,
      drift: this.rng.range(-5, 5),
      rise: opts.rise ?? 34,
      weight: opts.weight ?? 800
    });
  }

  _addRing(x, y, color, radiusFrom, radiusTo, life, width, born) {
    this._add({ kind: 'ring', born, life, x, y, color, radiusFrom, radiusTo, width });
  }

  _addBolt(x, y, color, born, height = 210) {
    const points = [];
    const segments = 8;
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const jitter = i === 0 || i === segments ? 0 : this.rng.range(-22, 22) * (1 - t * 0.25);
      points.push({ x: x + jitter, y: y - height * (1 - t) });
    }
    this._add({ kind: 'bolt', born, life: 0.26, x, y, color, points });
  }

  /** 两点之间的锯齿闪电连接（瞬移/闪回）。 */
  _addBoltPath(x0, y0, x1, y1, color, born, life = 0.28) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const segments = Math.max(5, Math.min(14, Math.round(len / 18)));
    const points = [];
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const jitter = i === 0 || i === segments ? 0 : this.rng.range(-16, 16);
      points.push({
        x: x0 + dx * t + nx * jitter,
        y: y0 + dy * t + ny * jitter
      });
    }
    this._add({ kind: 'boltPath', born, life, color, points });
  }

  _addSparks(x, y, colors, count, speedMin, speedMax, lifeMin, lifeMax, born, sizeMin = 1.4, sizeMax = 3) {
    for (let i = 0; i < count; i += 1) {
      const angle = this.rng.range(0, Math.PI * 2);
      const speed = this.rng.range(speedMin, speedMax);
      const life = this.rng.range(lifeMin, lifeMax);
      this._add({
        kind: 'spark',
        born,
        life,
        x: x + this.rng.range(-3, 3),
        y: y + this.rng.range(-3, 3),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 90,
        size: this.rng.range(sizeMin, sizeMax),
        color: colors[this.rng.int(0, colors.length - 1)]
      });
    }
  }

  _addBlood(fromX, fromY, toX, toY, count, born) {
    for (let i = 0; i < count; i += 1) {
      const x0 = fromX + this.rng.range(-11, 11);
      const y0 = fromY + this.rng.range(-11, 11);
      const x1 = toX + this.rng.range(-9, 9);
      const y1 = toY + this.rng.range(-9, 9);
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const bend = this.rng.range(-0.26, 0.26) * len;
      this._add({
        kind: 'blood',
        born,
        life: this.rng.range(0.32, 0.5),
        delay: this.rng.range(0, 0.07),
        x0,
        y0,
        cx: mx + (-dy / len) * bend,
        cy: my + (dx / len) * bend,
        x1,
        y1,
        size: this.rng.range(2.1, 4.2),
        color: this.rng.pick(['#ff4d6d', '#ff738a', '#ffb3c0', '#d62045'])
      });
    }
  }

  /**
   * 消费一条对战事件并生成对应表现。born 为当前视觉时钟。
   */
  handleEvent(event, sim, fxTime) {
    const born = fxTime;
    const source = event.sourceId ? sim.getEntity(event.sourceId) : null;
    const target = event.targetId ? sim.getEntity(event.targetId) : null;
    const x = Number.isFinite(event.x) ? event.x : 0;
    const y = Number.isFinite(event.y) ? event.y : 0;
    const sourceColor = source?.definition?.color ?? '#ff6b81';
    const targetColor = target?.definition?.color ?? '#ff6b81';

    switch (event.type) {
      case 'hit': {
        if (event.kind === 'fang') {
          this._addRing(x, y, '#ff7b90', (target?.radius ?? 24) + 8, (target?.radius ?? 24) + 36, 0.34, 3, born);
          this._addRing(x, y, '#ffe3e7', (target?.radius ?? 24) + 2, (target?.radius ?? 24) + 17, 0.24, 2, born);
          this._addSparks(x, y, ['#ffd7dd', '#ff6b81', '#ffffff'], 10, 60, 190, 0.25, 0.48, born);
        } else if (event.kind === 'drain') {
          if (target && source) {
            this._addBlood(event.x, event.y, source.x, source.y, 14, born);
          }
          this._addRing(x, y, '#ff5c78', 8, 24, 0.26, 2.2, born);
        } else if (event.kind === 'card') {
          const colors = event.high
            ? ['#ffd166', '#fff1c9', '#ff9f43', '#ffffff']
            : ['#c2a4ff', '#f3eaff', '#8e63ff', '#ffffff'];
          this._addSparks(x, y, colors, event.high ? 12 : 8, 55, event.high ? 220 : 175, 0.25, 0.5, born, 1.3, event.high ? 3.6 : 2.8);
          this._addRing(x, y, event.high ? '#ffd166' : '#c2a4ff', 3, event.high ? 24 : 18, 0.24, 2, born);
        } else {
          const style = HIT_STYLES[event.kind];
          if (style) {
            const base = target?.radius ?? 24;
            this._addRing(
              x, y, style.ring,
              Math.max(3, base * 0.25),
              base * (0.8 + style.spread * 0.75),
              0.28,
              2.2 + style.spread,
              born
            );
            this._addRing(
              x, y, '#ffffff',
              2,
              base * (0.45 + style.spread * 0.35),
              0.2,
              1.5,
              born
            );
            this._addSparks(
              x, y, style.colors, style.count,
              55, 175 * style.spread,
              0.24, 0.48,
              born,
              1.3, 2.8 + style.spread * 0.5
            );
          }
        }
        break;
      }
      case 'damage': {
        const isBasic = event.attackType === 'basic' || event.kind === 'basic';
        const color = isBasic
          ? '#fff1dc'
          : event.kind === 'drain'
            ? '#ff7389'
            : event.kind === 'card'
              ? event.high ? '#ffd166' : '#fff0cf'
              : event.color ?? '#ffffff';
        const big = event.kind === 'cannon'
          || event.kind === 'counterStrike'
          || event.kind === 'bomb'
          || event.kind === 'phantom';
        const size = isBasic ? 13.5 : event.kind === 'card' && event.high ? 19 : big ? 18.5 : 16.5;
        this._addFloat(`-${formatAmount(event.amount)}`, x, y, color, size, born, 0.92);
        if (event.targetId) this.flashes.set(event.targetId, born);
        break;
      }
      case 'summonDeath': {
        const color = event.color ?? '#ffd23f';
        const radius = Number.isFinite(event.radius) ? event.radius : 8;
        this._addRing(x, y, color, Math.max(2, radius * 0.4), radius * 3.4, 0.34, 2.4, born);
        this._addRing(x, y, '#ffffff', 1.5, radius * 1.9, 0.22, 1.5, born);
        this._addSparks(x, y, [color, '#fff3c4', '#ffffff'], 11, 35, 140, 0.22, 0.46, born, 1.1, 2.5);
        break;
      }
      case 'heal': {
        this._addFloat(`+${formatAmount(event.amount)}`, x, y + 2, '#7df0b3', 16, born, 0.95, { rise: 30 });
        this._addRing(x, y, '#7df0b3', 10, 27, 0.32, 2, born);
        break;
      }
      case 'statusApply': {
        if (event.control) {
          this._addRing(x, y, event.color ?? '#ffb86b', 18, (target?.radius ?? 24) + 26, 0.32, 2.5, born);
        } else if (event.color) {
          this._addRing(x, y, event.color, 10, (target?.radius ?? 24) + 16, 0.3, 1.8, born);
        }
        break;
      }
      case 'cast': {
        const color = event.color ?? sourceColor;
        this._addRing(x, y, color, 4, (source?.radius ?? 24) + 16, 0.24, 2, born);
        if (event.color) {
          this._addSparks(x, y, [color, '#ffffff'], 4, 30, 110, 0.16, 0.3, born, 1, 2);
        }
        break;
      }
      case 'basicShot': {
        const color = event.color ?? sourceColor;
        const accent = event.accent ?? '#ffffff';
        const radius = source?.radius ?? 24;
        const angle = Number.isFinite(event.angle) ? event.angle : 0;
        const mx = x + Math.cos(angle) * radius;
        const my = y + Math.sin(angle) * radius;
        this._addRing(mx, my, color, 2, 13, 0.16, 1.6, born);
        this._addSparks(mx, my, [color, accent, '#ffffff'], 3, 25, 85, 0.12, 0.22, born, 1, 2);
        break;
      }
      case 'evade': {
        const color = target?.definition?.color ?? '#d8c7ff';
        this._addRing(x, y, '#efe6ff', (target?.radius ?? 24) + 2, (target?.radius ?? 24) + 34, 0.3, 2.4, born);
        this._addSparks(x, y, [color, '#ffffff', '#d8c7ff'], 7, 35, 130, 0.18, 0.34, born, 1.1, 2.4);
        this._addFloat('闪避', x, y, '#e6dbff', 13, born, 0.72, { rise: 22 });
        break;
      }
      case 'freeze': {
        const color = event.color ?? '#b9f4ff';
        this._addRing(x, y, color, 12, (target?.radius ?? 24) + 30, 0.36, 2.6, born);
        this._addSparks(x, y, ['#ffffff', color, '#7fe4ff'], 12, 40, 150, 0.24, 0.46, born, 1.2, 2.8);
        this._addFloat('冻结', x, y, color, 13.5, born, 0.78, { rise: 24 });
        break;
      }
      case 'projectileBounce': {
        const color = sourceColor;
        this._addSparks(x, y, [color, '#ffffff', '#d9ccff'], 4, 25, 95, 0.16, 0.32, born, 1, 2.2);
        break;
      }
      case 'projectileExpire': {
        if (event.reason === 'wall') {
          this._addSparks(x, y, ['#c2a4ff', '#8c6aff', '#ffffff'], 8, 30, 130, 0.2, 0.4, born, 1.1, 2.6);
          this._addRing(x, y, '#a98bff', 2, 17, 0.24, 1.8, born);
        }
        break;
      }
      case 'projectileBlock': {
        const blocker = event.blockerId ? sim.getEntity(event.blockerId) : null;
        const color = blocker?.definition?.color ?? '#9fe5ff';
        this._addRing(x, y, color, 4, 26, 0.25, 2.2, born);
        this._addRing(x, y, '#ffffff', 2, 16, 0.18, 1.4, born);
        this._addSparks(x, y, [color, '#ffffff', '#d8f5ff'], 9, 50, 165, 0.2, 0.4, born, 1.2, 2.6);
        break;
      }
      case 'explosion': {
        const color = event.color ?? '#ff9f43';
        const radius = Number.isFinite(event.radius) ? event.radius : 88;
        this._addRing(x, y, color, 12, radius + 10, 0.4, 4.5, born);
        this._addRing(x, y, '#fff0cf', 5, radius * 0.72, 0.28, 2.5, born);
        this._addSparks(x, y, [color, '#ffd166', '#fff0cf', '#ff5b3d'], 22, 70, 280, 0.3, 0.62, born, 1.6, 3.8);
        break;
      }
      case 'basicExplosion': {
        const color = event.color ?? '#ff9f43';
        const accent = event.accent ?? '#ffe0b8';
        const radius = Number.isFinite(event.radius) ? event.radius : 28;
        this._addRing(x, y, color, 5, radius + 4, 0.24, 3, born);
        this._addRing(x, y, '#fff0cf', 2, radius * 0.58, 0.16, 1.8, born);
        this._addSparks(x, y, [color, accent, '#ffd166', '#ffffff'], 8, 42, 165, 0.16, 0.34, born, 1.1, 2.6);
        break;
      }
      case 'bombStick': {
        const color = event.color ?? '#ff9f43';
        this._addRing(x, y, color, 4, 24, 0.22, 2, born);
        this._addSparks(x, y, [color, '#ffe0b8', '#ffffff'], 5, 30, 110, 0.14, 0.28, born, 1, 2.2);
        break;
      }
      case 'lightningBlink': {
        const color = event.color ?? '#ffe066';
        const fromX = Number.isFinite(event.fromX) ? event.fromX : x;
        const fromY = Number.isFinite(event.fromY) ? event.fromY : y;
        this._addBoltPath(fromX, fromY, x, y, color, born, 0.3);
        this._addBoltPath(fromX, fromY, x, y, '#8fdcff', born, 0.24);
        this._addRing(fromX, fromY, color, 8, 40, 0.28, 2.6, born);
        this._addRing(x, y, '#fff8c9', 8, 44, 0.3, 3, born);
        this._addSparks(fromX, fromY, [color, '#ffffff', '#8fdcff'], 9, 40, 150, 0.18, 0.36, born, 1.1, 2.6);
        this._addSparks(x, y, [color, '#ffffff', '#8fdcff'], 10, 40, 165, 0.2, 0.4, born, 1.1, 2.6);
        break;
      }
      case 'counterBlink': {
        const color = event.color ?? '#ff9c4a';
        const fromX = Number.isFinite(event.fromX) ? event.fromX : x;
        const fromY = Number.isFinite(event.fromY) ? event.fromY : y;
        this._addBoltPath(fromX, fromY, x, y, color, born, 0.24);
        this._addRing(fromX, fromY, color, 6, 34, 0.26, 2.4, born);
        this._addRing(x, y, '#fff0db', 8, 40, 0.28, 2.8, born);
        this._addSparks(fromX, fromY, [color, '#ffe1b8', '#ffffff'], 7, 35, 130, 0.16, 0.32, born, 1, 2.4);
        break;
      }
      case 'healPulse': {
        const color = event.color ?? '#5fe3a1';
        const tx = Number.isFinite(event.targetX) ? event.targetX : x;
        const ty = Number.isFinite(event.targetY) ? event.targetY : y;
        this._addRing(x, y, color, 8, Math.min(Number(event.range) || 80, 110), 0.34, 2, born);
        this._addRing(tx, ty, '#b9ffd9', 8, 30, 0.32, 2.4, born);
        this._addSparks(tx, ty, [color, '#b9ffd9', '#ffffff'], 6, 28, 95, 0.2, 0.36, born, 1, 2.2);
        break;
      }
      case 'trapPlace': {
        const color = event.color ?? '#a98bff';
        const radius = Number.isFinite(event.radius) ? event.radius : 20;
        this._addRing(x, y, color, 4, radius + 10, 0.28, 2.2, born);
        this._addSparks(x, y, [color, '#e6dcff', '#ffffff'], 5, 26, 90, 0.16, 0.3, born, 1, 2);
        break;
      }
      case 'trapTrigger': {
        const color = event.color ?? '#a98bff';
        const radius = Number.isFinite(event.radius) ? event.radius : 20;
        this._addRing(x, y, color, 6, radius + 18, 0.32, 2.8, born);
        this._addRing(x, y, '#ffffff', 2, radius + 5, 0.2, 1.6, born);
        this._addSparks(x, y, [color, '#e6dcff', '#ffffff'], 9, 38, 135, 0.2, 0.4, born, 1.1, 2.4);
        if (target) {
          this._addFloat('定身', target.x, target.y, color, 12.5, born, 0.78, { rise: 22 });
        }
        break;
      }
      case 'counterExpire': {
        const color = event.color ?? '#ff9c4a';
        this._addRing(x, y, color, (source?.radius ?? 25) + 8, (source?.radius ?? 25) + 22, 0.22, 1.6, born);
        break;
      }
      case 'lightning': {
        const color = event.color ?? '#ffe066';
        const radius = Number.isFinite(event.radius) ? event.radius : 62;
        this._addBolt(x, y, color, born);
        this._addBolt(x + 10, y, '#8fdcff', born, 170);
        this._addRing(x, y, color, 10, radius + 8, 0.34, 3.5, born);
        this._addRing(x, y, '#ffffff', 4, radius * 0.66, 0.22, 2, born);
        this._addSparks(x, y, [color, '#ffffff', '#8fdcff'], 18, 65, 260, 0.24, 0.5, born, 1.4, 3.4);
        break;
      }
      case 'recoil': {
        const color = event.color ?? sourceColor;
        this._addRing(x, y, color, (source?.radius ?? 24) + 4, (source?.radius ?? 24) + 34, 0.26, 2.4, born);
        this._addSparks(x, y, [color, '#ffffff', '#ffe0cf'], 8, 45, 150, 0.2, 0.38, born, 1.2, 2.6);
        break;
      }
      case 'turretFire': {
        const color = event.color ?? '#ffb347';
        this._addRing(x, y, color, 3, 14, 0.16, 1.8, born);
        this._addSparks(x, y, [color, '#fff0cf', '#ffffff'], 4, 30, 95, 0.12, 0.24, born, 1, 2);
        break;
      }
      case 'shieldBash': {
        const color = event.color ?? '#6fd6ff';
        const radius = source?.radius ?? 26;
        this._addRing(x, y, color, 6, radius + 26, 0.24, 3, born);
        this._addRing(x, y, '#ffffff', 2, radius + 12, 0.16, 1.8, born);
        this._addSparks(x, y, [color, '#d8f5ff', '#ffffff'], 8, 40, 140, 0.16, 0.32, born, 1.1, 2.5);
        break;
      }
      case 'webTrigger': {
        const color = event.color ?? '#9be564';
        this._addRing(x, y, color, 8, (Number.isFinite(event.radius) ? event.radius : 34) + 14, 0.34, 2.6, born);
        this._addSparks(x, y, [color, '#e9ffd0', '#ffffff'], 10, 40, 140, 0.22, 0.42, born, 1.1, 2.4);
        break;
      }
      case 'counterReady': {
        const color = event.color ?? '#ff9c4a';
        const radius = source?.radius ?? 25;
        this._addRing(x, y, color, radius + 4, radius + 32, 0.32, 2.6, born);
        this._addFloat('反击就绪', x, y, color, 12.5, born, 0.82, { rise: 24 });
        break;
      }
      case 'lanceDash':
      case 'phantomDash':
      case 'boomerangTurn': {
        const color = event.color ?? sourceColor;
        this._addRing(x, y, color, 6, (source?.radius ?? 24) + 24, 0.24, 2.2, born);
        this._addSparks(x, y, [color, '#ffffff'], 6, 40, 140, 0.16, 0.3, born, 1.1, 2.4);
        break;
      }
      case 'death': {
        const entity = sim.getEntity(event.entityId);
        const color = entity?.definition?.color ?? targetColor;
        const accent = entity?.definition?.accent ?? '#ffffff';
        this._addSparks(x, y, [color, color, accent, '#ffffff'], 30, 55, 250, 0.5, 1.05, born, 1.8, 4.4);
        this._addRing(x, y, color, 16, 96, 0.55, 4, born);
        this._addRing(x, y, '#ffffff', 8, 54, 0.3, 2, born);
        break;
      }
      default:
        break;
    }
  }

  getFlash(entityId, fxTime) {
    const start = this.flashes.get(entityId);
    if (start == null) return 0;
    const age = fxTime - start;
    if (age < 0 || age > 0.24) return 0;
    return 1 - age / 0.24;
  }

  prune(fxTime) {
    if (!this.items.length) return;
    this.items = this.items.filter((item) => fxTime - item.born <= item.life + (item.delay ?? 0) + 0.02);
  }

  draw(ctx, fxTime) {
    for (const item of this.items) {
      const age = fxTime - item.born;
      if (age < 0) continue;
      if (item.kind === 'ring') {
        const t = Math.min(1, age / item.life);
        if (t >= 1) continue;
        const eased = 1 - (1 - t) * (1 - t);
        const radius = item.radiusFrom + (item.radiusTo - item.radiusFrom) * eased;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.9;
        ctx.strokeStyle = item.color;
        ctx.lineWidth = item.width * (1 - t * 0.55);
        ctx.beginPath();
        ctx.arc(item.x, item.y, Math.max(0.1, radius), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (item.kind === 'spark') {
        const t = age / item.life;
        if (t >= 1) continue;
        const px = item.x + item.vx * age;
        const py = item.y + item.vy * age + 0.5 * item.gravity * age * age;
        const tail = 0.024;
        const tailX = item.x + item.vx * (age - tail);
        const tailY = item.y + item.vy * (age - tail) + 0.5 * item.gravity * (age - tail) * (age - tail);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t * t);
        ctx.strokeStyle = item.color;
        ctx.lineWidth = item.size * (1 - t * 0.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(px, py);
        ctx.stroke();
        ctx.restore();
      } else if (item.kind === 'blood') {
        const localAge = age - item.delay;
        if (localAge < 0) continue;
        const t = localAge / item.life;
        if (t >= 1) continue;
        const e = t * t * (3 - 2 * t);
        const inv = 1 - e;
        const px = inv * inv * item.x0 + 2 * inv * e * item.cx + e * e * item.x1;
        const py = inv * inv * item.y0 + 2 * inv * e * item.cy + e * e * item.y1;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - t) * 1.7) * 0.95;
        ctx.fillStyle = item.color;
        ctx.shadowColor = 'rgba(255, 62, 96, 0.9)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(px, py, item.size * (1 - t * 0.35), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (item.kind === 'bolt') {
        const t = age / item.life;
        if (t >= 1) continue;
        const alpha = Math.max(0, 1 - t);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = item.color;
        ctx.shadowColor = item.color;
        ctx.shadowBlur = 16;
        ctx.lineWidth = 4.2 * (1 - t * 0.4);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < item.points.length; i += 1) {
          const p = item.points[i];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      } else if (item.kind === 'boltPath') {
        const t = age / item.life;
        if (t >= 1) continue;
        const alpha = Math.max(0, 1 - t);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = item.color;
        ctx.shadowColor = item.color;
        ctx.shadowBlur = 15;
        ctx.lineWidth = 3.6 * (1 - t * 0.4);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < item.points.length; i += 1) {
          const p = item.points[i];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 浮动数字最后绘制，保证在特效与球体之上
    for (const item of this.items) {
      if (item.kind !== 'float') continue;
      const age = fxTime - item.born;
      if (age < 0) continue;
      const t = age / item.life;
      if (t >= 1) continue;
      const e = 1 - (1 - t) * (1 - t);
      const x = item.x + item.drift * e;
      const y = item.y - item.rise * e;
      const alpha = t < 0.62 ? 1 : 1 - (t - 0.62) / 0.38;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `${item.weight} ${item.size}px "Bahnschrift", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(5, 7, 14, 0.85)';
      ctx.strokeText(item.text, x, y);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, x, y);
      ctx.restore();
    }
  }
}
