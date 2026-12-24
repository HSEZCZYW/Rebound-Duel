import { DEFAULT_CONFIG } from '../config/defaults.js';
import {
  EPS,
  normalizeAngle,
  segmentPointDistanceSq,
  turnToward
} from '../physics/circles.js';

const TAU = Math.PI * 2;
const FALLBACK = DEFAULT_CONFIG.characters.vampire;

function roundAmount(value) {
  return Math.round(value * 1e6) / 1e6;
}

/**
 * 两枚尖牙的几何：既用于命中胶囊，也用于绘制牙齿，
 * 保证「看到牙齿碰到」与「技能判定命中」使用同一组坐标。
 * 返回坐标相对于球心。
 */
export function getFangGeometry(radius, facing, skill) {
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  const px = -sin;
  const py = cos;
  const baseOffset = skill.fangBaseOffset ?? radius * 0.45;
  const spread = skill.fangSpread ?? radius * 0.34;
  const tipSpread = skill.fangTipSpread ?? radius * 0.2;
  const tipForward = radius + Math.max(0, skill.fangLength);
  const segments = [-1, 1].map((side) => {
    const ax = cos * baseOffset + px * side * spread;
    const ay = sin * baseOffset + py * side * spread;
    const bx = cos * tipForward + px * side * tipSpread;
    const by = sin * tipForward + py * side * tipSpread;
    return { side, ax, ay, bx, by };
  });
  return { segments, cos, sin, px, py };
}

/** 若任一尖牙胶囊与敌方圆相交，返回接触的牙齿段；否则返回 null。 */
export function findFangContact(entity, enemy, skill) {
  const geometry = getFangGeometry(entity.radius, entity.facing, skill);
  const hitRadius = Math.max(0, skill.fangHitRadius);
  const reach = enemy.radius + hitRadius;
  const reachSq = reach * reach + 1e-9;
  for (const seg of geometry.segments) {
    const ax = entity.x + seg.ax;
    const ay = entity.y + seg.ay;
    const bx = entity.x + seg.bx;
    const by = entity.y + seg.by;
    if (segmentPointDistanceSq(ax, ay, bx, by, enemy.x, enemy.y) <= reachSq) {
      return seg;
    }
  }
  return null;
}

function placeGrabPair(ctx, self, target, angle, holdDistance) {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const width = ctx.arenaWidth;
  const height = ctx.arenaHeight;
  const selfR = self.radius;
  const targetR = target.radius;
  const maxHold = Math.max(1, Math.min(width - 2 * selfR, height - 2 * selfR));
  const hold = Math.min(Math.max(1, holdDistance), maxHold);
  let midX = (self.x + target.x) / 2;
  let midY = (self.y + target.y) / 2;

  // 用「约束 → 按两侧平均位移修正中点 → 再约束」的迭代，把双方沿原方向
  // 摆放到场景允许的 hold 距离处。正方形场景得到贴边摆放；圆形或带障碍的
  // 场景只需在 constrainBall 中实现自己的边界逻辑即可复用同一套抓取代码。
  self.vx = 0;
  self.vy = 0;
  target.vx = 0;
  target.vy = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    self.x = midX - ux * hold * 0.5;
    self.y = midY - uy * hold * 0.5;
    target.x = midX + ux * hold * 0.5;
    target.y = midY + uy * hold * 0.5;
    const sx = self.x;
    const sy = self.y;
    const tx = target.x;
    const ty = target.y;
    const movedSelf = ctx.constrainEntity ? ctx.constrainEntity(self) : false;
    const movedTarget = ctx.constrainEntity ? ctx.constrainEntity(target) : false;
    if (!movedSelf && !movedTarget) break;
    const shiftX = (self.x - sx + (target.x - tx)) / 2;
    const shiftY = (self.y - sy + (target.y - ty)) / 2;
    midX += shiftX;
    midY += shiftY;
    if (Math.abs(shiftX) + Math.abs(shiftY) < 1e-8) break;
  }
  self.facing = angle;
  return { hold, anchorX: self.x, anchorY: self.y };
}

function startBite(ctx, self, target, skill) {
  const dx = target.x - self.x;
  const dy = target.y - self.y;
  const dist = Math.hypot(dx, dy);
  const angle = dist > 1e-6 ? Math.atan2(dy, dx) : self.facing;
  const rawHold = Number.isFinite(Number(skill.holdDistance))
    ? Number(skill.holdDistance)
    : self.radius + target.radius - 4;
  const { hold } = placeGrabPair(ctx, self, target, angle, rawHold);

  const controlTime = Number(skill.controlTime);
  const drainInterval = Number(skill.drainInterval);
  const ticksTotal = drainInterval > 0
    ? Math.floor(controlTime / drainInterval + 1e-9)
    : 0;
  const controlStatus = ctx.applyControl(self, target, {
    type: 'grab',
    label: skill.name,
    duration: controlTime,
    pinsSource: true,
    tickInterval: drainInterval > 0 ? drainInterval : 0,
    ticksTotal,
    data: { angle, holdDistance: hold },
    onTick(tickCtx, status, victim, source) {
      if (!source || !source.alive || !victim.alive) return;
      const amount = roundAmount(victim.maxHp * Number(skill.drainRatio));
      tickCtx.emit('hit', {
        sourceId: source.id,
        targetId: victim.id,
        skillId: skill.id,
        kind: 'drain',
        tick: status.ticksDone,
        ticksTotal,
        amount,
        x: victim.x,
        y: victim.y
      });
      const dealt = tickCtx.dealDamage(source, victim, amount, {
        skillId: skill.id,
        kind: 'drain',
        tick: status.ticksDone,
        ticksTotal,
        label: skill.name
      });
      if (dealt > 0) {
        const healAmount = roundAmount(dealt * Number(skill.healMultiplier));
        tickCtx.heal(source, source, healAmount, {
          skillId: skill.id,
          kind: 'drainHeal',
          fromId: victim.id,
          tick: status.ticksDone
        });
      }
    },
    onExpire(expireCtx, status, victim, source) {
      if (!source || !victim || !source.alive || !victim.alive) return;
      const releaseAngle = status.data.angle;
      const ux = Math.cos(releaseAngle);
      const uy = Math.sin(releaseAngle);
      const rawRelease = Number(skill.releaseSpeed);
      const release = rawRelease > 0 ? rawRelease : source.baseSpeed;
      source.vx = -ux * release;
      source.vy = -uy * release;
      victim.vx = ux * release;
      victim.vy = uy * release;
      source.facing = releaseAngle;
      source.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    },
    onRemove(removeCtx, status, victim, source) {
      if (source?.state?.activeGrab?.statusId === status.id) {
        source.state.activeGrab = null;
      }
    }
  });

  if (controlStatus) {
    self.state.activeGrab = {
      statusId: controlStatus.id,
      targetId: target.id,
      status: controlStatus
    };
    ctx.emit('hit', {
      sourceId: self.id,
      targetId: target.id,
      skillId: skill.id,
      kind: 'fang',
      amount: 0,
      controlTime,
      ticksTotal,
      x: target.x,
      y: target.y
    });
  }
  return controlStatus;
}

function drawFang(ctx, seg, baseHalf, fill, stroke) {
  const dx = seg.bx - seg.ax;
  const dy = seg.by - seg.ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const tx = dx / len;
  const ty = dy / len;
  const nx = -ty;
  const ny = tx;
  const side = seg.side;
  const a = { x: seg.ax, y: seg.ay };
  const b = { x: seg.bx, y: seg.by };
  const midX = a.x + dx * 0.52 + nx * side * 1.1;
  const midY = a.y + dy * 0.52 + ny * side * 1.1;

  ctx.beginPath();
  ctx.moveTo(a.x - nx * baseHalf - tx * 2.4, a.y - ny * baseHalf - ty * 2.4);
  ctx.quadraticCurveTo(
    midX - nx * baseHalf * 0.42,
    midY - ny * baseHalf * 0.42,
    b.x,
    b.y
  );
  ctx.quadraticCurveTo(
    midX + nx * baseHalf * 0.42,
    midY + ny * baseHalf * 0.42,
    a.x + nx * baseHalf - tx * 2.4,
    a.y + ny * baseHalf - ty * 2.4
  );
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.1;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // 牙尖高光
  ctx.beginPath();
  ctx.moveTo(a.x + nx * side * baseHalf * 0.35, a.y + ny * side * baseHalf * 0.35);
  ctx.lineTo(midX, midY);
  ctx.lineTo(b.x - tx * 2, b.y - ty * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
}

function drawVampireBody(ctx, radius, grabbing, fxTime) {
  const R = radius;
  const pulse = grabbing ? 1 + 0.025 * Math.sin(fxTime * 34) : 1;
  ctx.save();
  ctx.scale(pulse, pulse);

  // 身体外发光
  ctx.save();
  ctx.shadowColor = 'rgba(255, 48, 86, 0.8)';
  ctx.shadowBlur = grabbing ? 26 : 17;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.06);
  body.addColorStop(0, '#ff97a5');
  body.addColorStop(0.28, '#f64966');
  body.addColorStop(0.68, '#c52045');
  body.addColorStop(1, '#6d102d');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();

  // 暗部与边缘光
  const shade = ctx.createLinearGradient(-R, R * 0.2, R, R);
  shade.addColorStop(0, 'rgba(70, 4, 22, 0)');
  shade.addColorStop(1, 'rgba(50, 3, 18, 0.55)');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 202, 211, 0.58)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();

  // 高光
  ctx.save();
  ctx.translate(-R * 0.34, -R * 0.4);
  ctx.rotate(-0.55);
  ctx.fillStyle = 'rgba(255, 240, 243, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 0, R * 0.3, R * 0.13, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  // 内部暗纹：蝙蝠翼般的两道弧线（位于生命数字后方，很淡）
  ctx.strokeStyle = 'rgba(78, 5, 25, 0.34)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(-R * 0.18, R * 0.16, R * 0.42, Math.PI * 0.72, Math.PI * 1.2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(R * 0.18, R * 0.16, R * 0.42, Math.PI * 1.8, Math.PI * 2.28);
  ctx.stroke();
  ctx.restore();
}

export const vampireDefinition = {
  id: 'vampire',
  name: '吸血鬼',
  title: '鲜血伯爵',
  role: '近战控制 · 持续吸血',
  description: '尖牙咬住对手后锁定并吸取最大生命，按实际伤害回复自身。',
  color: '#ff4664',
  accent: '#ffd0d8',
  menuOrder: 1,
  hud: { detailLabel: '吸血', detailText: '4 段 × 3% 最大生命' },
  defaults: FALLBACK,

  getInitialCooldown() {
    return 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { activeGrab: null };
  },

  update(ctx, self, dt) {
    const skill = self.config.skill;
    const grab = self.state.activeGrab;
    if (grab) {
      const target = ctx.getEntity(grab.targetId);
      if (
        grab.status &&
        !grab.status.removed &&
        target &&
        target.alive &&
        grab.status.remaining > 0
      ) {
        // 咬合期间持续朝向目标，位置由抓取状态钉住。
        self.facing = grab.status.data.angle;
        self.vx = 0;
        self.vy = 0;
        return;
      }
      self.state.activeGrab = null;
    }

    const enemy = ctx.opponent(self);
    if (!enemy) return;
    const desired = Math.atan2(enemy.y - self.y, enemy.x - self.x);
    const turnRate = Math.max(0, Number(skill.fangTurnRate) || 0);
    self.facing = turnRate > 0
      ? turnToward(self.facing, desired, turnRate * dt)
      : normalizeAngle(self.facing);

    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > EPS) return;
    if (!findFangContact(self, enemy, skill)) return;
    startBite(ctx, self, enemy, skill);
  },

  draw(ctx, ball, view) {
    const skill = ball.config.skill;
    const grabbing = Boolean(ball.state?.activeGrab);
    const geometry = getFangGeometry(ball.radius, ball.facing, skill);

    ctx.save();
    // 先画尖牙，再画球体：牙根被身体遮住，看起来从球体前方伸出。
    ctx.save();
    ctx.shadowColor = 'rgba(255, 236, 232, 0.65)';
    ctx.shadowBlur = grabbing ? 10 : 5;
    for (const seg of geometry.segments) {
      drawFang(ctx, seg, 5.5, '#fffaf0', 'rgba(105, 37, 52, 0.55)');
    }
    ctx.restore();
    drawVampireBody(ctx, ball.radius, grabbing, view.fxTime);
    ctx.restore();
  }
};
