import { DEFAULT_CONFIG } from '../config/defaults.js';
import { clamp } from '../physics/circles.js';

const TAU = Math.PI * 2;
const FALLBACK = DEFAULT_CONFIG.characters.magician;
const SUITS = ['✦', '◆', '☾', '✧'];

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

/** 卡牌伤害公式：基础伤害 + 高点数（默认 10–13）额外伤害。 */
export function computeCardDamage(skill, rank) {
  const base = Number(skill.baseDamage) || 0;
  const threshold = Number(skill.highRankThreshold);
  const bonus = Number(skill.highRankBonus) || 0;
  const high = Number.isFinite(threshold) && rank >= threshold;
  return round6(high ? base + bonus : base);
}

function drawFourPointStar(ctx, cx, cy, outer, inner, fill) {
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 4;
    const radius = i % 2 === 0 ? outer : inner;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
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
}

/** 在已平移到卡牌中心的坐标系中绘制一张牌。 */
function drawCardFace(ctx, w, h, rank, high, suit, alpha = 1, scaleX = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.scale(Math.max(0.05, scaleX), 1);
  const x = -w / 2;
  const y = -h / 2;
  const radius = Math.max(2.5, w * 0.2);

  ctx.save();
  ctx.shadowColor = high ? 'rgba(255, 196, 92, 0.75)' : 'rgba(160, 112, 255, 0.7)';
  ctx.shadowBlur = high ? 12 : 9;
  const face = ctx.createLinearGradient(x, y, x + w, y + h);
  if (high) {
    face.addColorStop(0, '#fff3d0');
    face.addColorStop(0.55, '#ffe1a1');
    face.addColorStop(1, '#f5bf69');
  } else {
    face.addColorStop(0, '#fbf7ef');
    face.addColorStop(0.6, '#ece3f8');
    face.addColorStop(1, '#d8c9f2');
  }
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = face;
  ctx.fill();
  ctx.restore();

  // 深色描边与内框
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.strokeStyle = high ? 'rgba(128, 74, 10, 0.9)' : 'rgba(55, 31, 105, 0.9)';
  ctx.lineWidth = Math.max(1, w * 0.055);
  ctx.stroke();
  const inner = Math.max(1.6, w * 0.11);
  roundRectPath(ctx, x + inner, y + inner, w - inner * 2, h - inner * 2, Math.max(1, radius - inner * 0.5));
  ctx.strokeStyle = high ? 'rgba(150, 88, 14, 0.34)' : 'rgba(70, 43, 130, 0.26)';
  ctx.lineWidth = Math.max(0.7, w * 0.035);
  ctx.stroke();

  // 点数：始终使用阿拉伯数字，10–13 金色高亮，便于一眼识别加成
  const text = String(rank);
  const ink = high ? '#4a2504' : '#27124f';
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const digits = text.length;
  const fontSize = digits >= 2 ? h * 0.4 : h * 0.5;
  ctx.font = `800 ${fontSize}px "Bahnschrift", "Segoe UI", "Arial Black", sans-serif`;
  ctx.fillText(text, 0, h * 0.035);

  // 魔术花色角标
  ctx.font = `600 ${Math.max(5, w * 0.28)}px "Segoe UI Symbol", "Noto Sans Symbols", sans-serif`;
  ctx.fillStyle = high ? 'rgba(112, 61, 8, 0.9)' : 'rgba(73, 43, 134, 0.82)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(suit, x + w * 0.13, y + h * 0.08);
  ctx.save();
  ctx.translate(0, 0);
  ctx.rotate(Math.PI);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(suit, x + w * 0.13, y + h * 0.08);
  ctx.restore();

  if (high) {
    drawFourPointStar(ctx, w * 0.24, -h * 0.3, w * 0.1, w * 0.035, 'rgba(202, 124, 22, 0.85)');
  }
  ctx.restore();
}

function drawCardBack(ctx, w, h, alpha = 1, scaleX = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.scale(Math.max(0.05, scaleX), 1);
  const x = -w / 2;
  const y = -h / 2;
  const radius = Math.max(2.5, w * 0.2);
  const back = ctx.createLinearGradient(x, y, x + w, y + h);
  back.addColorStop(0, '#6d4bd8');
  back.addColorStop(0.55, '#3b238c');
  back.addColorStop(1, '#22124f');
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = back;
  ctx.fill();
  ctx.strokeStyle = 'rgba(232, 220, 255, 0.75)';
  ctx.lineWidth = Math.max(1, w * 0.055);
  ctx.stroke();
  roundRectPath(ctx, x + w * 0.13, y + w * 0.13, w * 0.74, h - w * 0.26, Math.max(1, radius * 0.6));
  ctx.strokeStyle = 'rgba(232, 220, 255, 0.36)';
  ctx.lineWidth = Math.max(0.7, w * 0.035);
  ctx.stroke();
  drawFourPointStar(ctx, 0, 0, w * 0.24, w * 0.085, 'rgba(255, 244, 214, 0.9)');
  ctx.restore();
}

function castFateCards(ctx, self, enemy, skill) {
  const countMin = Math.ceil(Number(skill.countMin));
  const countMax = Math.floor(Number(skill.countMax));
  if (!(countMax >= countMin) || countMin < 1) {
    throw new RangeError('命运之牌：数量范围非法');
  }
  const rankMin = Math.ceil(Number(skill.rankMin));
  const rankMax = Math.floor(Number(skill.rankMax));
  if (!(rankMax >= rankMin) || rankMin < 1) {
    throw new RangeError('命运之牌：点数范围非法');
  }

  const count = ctx.rng.int(countMin, countMax);
  const ranks = [];
  for (let i = 0; i < count; i += 1) ranks.push(ctx.rng.int(rankMin, rankMax));

  const highThreshold = Number(skill.highRankThreshold);
  const cards = ranks.map((rank, i) => ({
    index: i,
    rank,
    high: Number.isFinite(highThreshold) && rank >= highThreshold,
    suit: SUITS[i % SUITS.length],
    damage: computeCardDamage(skill, rank)
  }));

  const castTime = ctx.time;
  self.state.lastDraw = { cards, count, at: castTime };
  self.state.castCount += 1;

  ctx.emit('cast', {
    entityId: self.id,
    characterId: self.characterId,
    skillId: skill.id,
    label: skill.name,
    count,
    ranks,
    cards: cards.map((c) => ({ rank: c.rank, high: c.high, damage: c.damage, suit: c.suit })),
    x: self.x,
    y: self.y
  });

  const aim = Math.atan2(enemy.y - self.y, enemy.x - self.x);
  const fan = (Math.max(0, Number(skill.fanAngleDeg) || 0) * Math.PI) / 180;
  const speed = Math.max(1, Number(skill.cardSpeed));
  const width = Math.max(8, Number(skill.cardWidth));
  const height = Math.max(8, Number(skill.cardHeight));
  const hitRadius = Math.max(1.5, (width / 2) * (Number(skill.hitWidthScale) || 0.9));
  const halfLength = Math.max(0, height / 2 - hitRadius);
  const offsets = halfLength > 0.5 ? [-halfLength, 0, halfLength] : [0];
  const wallRadius = Math.max(width, height) * 0.5 * (Number(skill.wallClearanceScale) || 0.85);
  const lifetime = Math.max(0.01, Number(skill.cardLifetime));
  const maxBounces = Math.max(0, Math.floor(Number(skill.cardBounces) || 0));
  const muzzle = self.radius + 5;

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    const offset = count === 1 ? 0 : -fan / 2 + (fan * i) / (count - 1);
    const angle = aim + offset;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.spawnProjectile({
      kind: 'card',
      sourceId: self.id,
      x: self.x + cos * muzzle,
      y: self.y + sin * muzzle,
      vx: cos * speed,
      vy: sin * speed,
      speed,
      hitRadius,
      offsets,
      wallRadius,
      lifetime,
      maxBounces,
      data: {
        skillId: skill.id,
        label: skill.name,
        cardIndex: card.index,
        count,
        rank: card.rank,
        high: card.high,
        damage: card.damage,
        suit: card.suit,
        width,
        height,
        spinPhase: card.index * 1.37 + card.rank * 0.41,
        spinAmplitude: Number(skill.spinAmplitude) || 0,
        spinSpeed: Number(skill.spinSpeed) || 0
      },
      onHit(hitCtx, projectile, target, hitPoint) {
        const data = projectile.data;
        hitCtx.emit('hit', {
          sourceId: self.id,
          targetId: target.id,
          skillId: skill.id,
          kind: 'card',
          projectileId: projectile.id,
          cardIndex: data.cardIndex,
          count: data.count,
          rank: data.rank,
          high: data.high,
          damage: card.damage,
          amount: card.damage,
          x: hitPoint.x,
          y: hitPoint.y
        });
        hitCtx.dealDamage(self, target, card.damage, {
          skillId: skill.id,
          kind: 'card',
          label: skill.name,
          projectileId: projectile.id,
          cardIndex: data.cardIndex,
          rank: data.rank,
          high: data.high
        });
      }
    });
  }
  self.cooldown = Math.max(0, Number(skill.castInterval) || 0);
}

function drawMagicianBody(ctx, radius, castPulse) {
  const R = radius;
  ctx.save();
  ctx.scale(1 + castPulse * 0.03, 1 + castPulse * 0.03);

  ctx.save();
  ctx.shadowColor = 'rgba(137, 92, 255, 0.82)';
  ctx.shadowBlur = 17 + castPulse * 8;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.06);
  body.addColorStop(0, '#c9b8ff');
  body.addColorStop(0.3, '#8e63ff');
  body.addColorStop(0.7, '#5b2fd0');
  body.addColorStop(1, '#2a146c');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();

  const shade = ctx.createLinearGradient(-R, R * 0.15, R, R);
  shade.addColorStop(0, 'rgba(18, 6, 58, 0)');
  shade.addColorStop(1, 'rgba(16, 6, 50, 0.6)');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(224, 214, 255, 0.62)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();

  // 高光
  ctx.save();
  ctx.translate(-R * 0.34, -R * 0.4);
  ctx.rotate(-0.55);
  ctx.fillStyle = 'rgba(248, 243, 255, 0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 0, R * 0.3, R * 0.13, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // 简洁的奥术环与三颗星：位于生命数字后方
  ctx.strokeStyle = 'rgba(244, 235, 255, 0.42)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.74, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(244, 235, 255, 0.16)';
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.86, 0, TAU);
  ctx.stroke();
  drawFourPointStar(ctx, 0, -R * 0.74, 4.4, 1.5, 'rgba(255, 247, 224, 0.92)');
  drawFourPointStar(ctx, R * 0.64, R * 0.37, 3.4, 1.2, 'rgba(255, 247, 224, 0.8)');
  drawFourPointStar(ctx, -R * 0.64, R * 0.37, 3.4, 1.2, 'rgba(255, 247, 224, 0.8)');
  ctx.restore();
}

function drawRevealFan(ctx, ball, view) {
  const skill = ball.config.skill;
  const last = ball.state?.lastDraw;
  if (!last) return;
  const age = view.time - last.at;
  const duration = Number(skill.revealDuration) || 0.9;
  if (age < 0 || age >= duration) return;

  const fadeStart = duration * 0.72;
  const fade = age <= fadeStart ? 1 : 1 - clamp((age - fadeStart) / (duration - fadeStart), 0, 1);
  const total = last.cards.length;
  const stepAngle = 0.4;
  const cardW = 22;
  const cardH = 30;
  const pivotY = -4;

  ctx.save();
  for (let i = 0; i < total; i += 1) {
    const card = last.cards[i];
    const delay = i * 0.04;
    const localAge = age - delay;
    if (localAge < 0) continue;
    const popT = clamp(localAge / 0.17, 0, 1);
    // easeOutBack
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const pop = 1 + c3 * Math.pow(popT - 1, 3) + c1 * Math.pow(popT - 1, 2);
    const flip = clamp(localAge / 0.12, 0, 1);
    const angle = -Math.PI / 2 + (i - (total - 1) / 2) * stepAngle;
    const radius = 60 * pop;
    const x = Math.cos(angle) * radius;
    const y = pivotY + Math.sin(angle) * radius - (total > 1 ? 4 : 0);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + Math.PI / 2);
    ctx.shadowColor = 'rgba(7, 8, 18, 0.55)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    if (flip < 0.5) {
      drawCardBack(ctx, cardW, cardH, fade, 0.2 + flip * 1.6);
    } else {
      drawCardFace(ctx, cardW, cardH, card.rank, card.high, card.suit, fade, clamp((flip - 0.5) * 2, 0.1, 1));
    }
    ctx.restore();
  }
  ctx.restore();
}

export const magicianDefinition = {
  id: 'magician',
  name: '魔术师',
  title: '命运牌手',
  role: '远程消耗 · 随机爆发',
  description: '每 1.6 秒抽取 1–4 张牌，点数 10–13 的卡牌造成额外伤害。',
  color: '#9068ff',
  accent: '#e6dcff',
  menuOrder: 2,
  hud: { detailLabel: '抽牌', detailText: '等待首次施法' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.castInterval) || 0;
  },

  createState() {
    return { lastDraw: null, castCount: 0 };
  },

  update(ctx, self) {
    // 被控制时暂停开始新的施法；冷却仍由核心继续计时，已有卡牌继续飞行。
    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > 1e-9) return;
    const enemy = ctx.opponent(self);
    if (!enemy) return;
    castFateCards(ctx, self, enemy, self.config.skill);
  },

  draw(ctx, ball, view) {
    const last = ball.state?.lastDraw;
    let castPulse = 0;
    if (last) {
      // 用模拟时间触发施法脉冲，避免帧间 fxTime 误差
      const simAge = view.time - last.at;
      if (simAge >= 0 && simAge < 0.5) castPulse = 1 - simAge / 0.5;
    }
    drawMagicianBody(ctx, ball.radius, castPulse);
    drawRevealFan(ctx, ball, view);
  },

  drawProjectile(ctx, projectile, view) {
    const data = projectile.data;
    const speed = Math.hypot(projectile.vx, projectile.vy);
    if (speed < 1e-6) return;
    const baseAngle = Math.atan2(projectile.vy, projectile.vx);
    // 自旋参数在施法时写入投射物数据，保证可配置且不依赖渲染层查找角色。
    const spinAmplitude = Number(data.spinAmplitude) || 0;
    const spinSpeed = Number(data.spinSpeed) || 0;
    const sway = Math.sin(view.fxTime * spinSpeed + (data.spinPhase ?? 0)) * spinAmplitude;
    const rotation = baseAngle + Math.PI / 2 + sway;
    ctx.save();
    ctx.rotate(rotation);
    drawCardFace(ctx, data.width, data.height, data.rank, data.high, data.suit, 1, 1);
    ctx.restore();
  }
};
