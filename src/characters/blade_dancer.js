import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import { sweepPointCircle } from '../physics/sweep.js';
import {
  TAU,
  angleBetween,
  applyKnockback,
  sweptArcHitsTarget
} from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.blade_dancer;

function bladeCountOf(skill) {
  return Math.max(1, Math.floor(Number(skill.bladeCount) || 2));
}

function roundDurationOf(skill, count) {
  const interval = Math.max(0, Number(skill.swingInterval) || 0.16);
  const swing = Math.max(0.04, Number(skill.swingDuration) || 0.22);
  const recovery = Math.max(0, Number(skill.recoveryDuration) || 0.16);
  return (count - 1) * interval + swing + recovery;
}

function nearestInRange(ctx, self, maxGap) {
  let best = null;
  let bestGap = Infinity;
  for (const target of ctx.hostileTargets(self)) {
    if (!target || !target.alive) continue;
    const gap = Math.hypot(target.x - self.x, target.y - self.y) - self.radius - target.radius;
    if (gap <= maxGap + 1e-9 && gap < bestGap) {
      bestGap = gap;
      best = target;
    }
  }
  return best;
}

/** 待机防御生效条件：当前没有挥刀，且武器攻击范围内没有敌对目标。 */
function isGuardActive(ctx, owner, skill) {
  if (owner.state?.phase === 'attack') return false;
  const triggerGap = Math.max(0, Number(skill.triggerGap) || 55);
  return nearestInRange(ctx, owner, triggerGap) === null;
}

function ensureGuardField(ctx, self, skill) {
  const state = self.state;
  const own = ctx.fieldsOf(self.id, 'bladeGuard');
  if (own.length > 0) {
    state.guardFieldId = own[0].id;
    return own[0];
  }
  const guardRadius = Math.max(4, Number(skill.guardRadius) || 40);
  const field = ctx.spawnField({
    kind: 'bladeGuard',
    sourceId: self.id,
    x: self.x,
    y: self.y,
    radius: guardRadius,
    lifetime: Math.max(1, Number(skill.guardFieldLifetime) || 600),
    data: { color: skill.guardColor || '#9fe8ff', guardFlash: 0 },
    onUpdate(fieldCtx, guard, dt) {
      const owner = fieldCtx.getEntity(guard.sourceId);
      if (!owner) return;
      guard.x = owner.x;
      guard.y = owner.y;
      guard.radius = Math.max(4, Number(skill.guardRadius) || 40);
      guard.data.guardFlash = Math.max(0, (Number(guard.data.guardFlash) || 0) - dt);
      if (owner.state) {
        owner.state.guardFieldId = guard.id;
        owner.state.guardFlash = Math.max(0, (Number(owner.state.guardFlash) || 0) - dt);
      }
    },
    onInterceptProjectile(fieldCtx, guard, projectile, p0, p1) {
      const owner = fieldCtx.getEntity(guard.sourceId);
      if (!owner || !owner.alive) return null;
      if (!isGuardActive(fieldCtx, owner, skill)) return null;
      if (!fieldCtx.isHostile(projectile.sourceId, owner)) return null;
      const data = projectile.data ?? (projectile.data = {});
      if (!Array.isArray(data.guardRolledBy)) data.guardRolledBy = [];
      // 同一飞行物对同一防御者只随机一次：已经判定过则不再进入判定或抽样。
      if (data.guardRolledBy.includes(owner.id)) return null;
      const radius = Math.max(4, Number(skill.guardRadius) || 40) + projectile.hitRadius;
      const t = sweepPointCircle(p0, p1, owner, radius);
      if (t === null) return null;
      // 真实进入护体范围：先标记再抽样，确保同一飞行物本条命只随机一次。
      data.guardRolledBy.push(owner.id);
      const chance = Math.max(0, Math.min(1, Number(skill.interceptChance) || 0));
      const roll = fieldCtx.rng.next();
      data.guardLastRoll = roll;
      if (!(roll < chance)) return null;
      data.guardBlockedBy = owner.id;
      guard.data.guardFlash = 0.3;
      owner.state.guardFlash = 0.3;
      owner.state.blocked = (Number(owner.state.blocked) || 0) + 1;
      return {
        x: p0.x + (p1.x - p0.x) * t,
        y: p0.y + (p1.y - p0.y) * t
      };
    },
    onRemove(fieldCtx, guard) {
      if (self.state.guardFieldId === guard.id) self.state.guardFieldId = null;
      void fieldCtx;
    }
  });
  if (field) state.guardFieldId = field.id;
  return field;
}

function startRound(ctx, self, target, skill, count) {
  const state = self.state;
  const interval = Math.max(0, Number(skill.swingInterval) || 0.16);
  const swing = Math.max(0.04, Number(skill.swingDuration) || 0.22);
  const recovery = Math.max(0, Number(skill.recoveryDuration) || 0.16);
  state.phase = 'attack';
  state.roundTime = 0;
  state.roundDuration = roundDurationOf(skill, count);
  state.roundInterval = interval;
  state.roundSwing = swing;
  state.roundRecovery = recovery;
  state.hits = Array.from({ length: count }, () => []);
  state.swings = (Number(state.swings) || 0) + 1;
  const angle = angleBetween(self.x, self.y, target.x, target.y, self.facing);
  self.facing = angle;
  state.angle = angle;
  self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
  ctx.emit('cast', {
    entityId: self.id,
    characterId: self.characterId,
    skillId: skill.id,
    label: skill.name,
    phase: 'slash',
    count,
    x: self.x,
    y: self.y,
    angle,
    color: skill.color
  });
}

function endRound(self) {
  const state = self.state;
  state.phase = 'idle';
  state.roundTime = 0;
  state.roundDuration = 0;
  state.hits = [];
}

function updateSwingHits(ctx, self, skill, count) {
  const state = self.state;
  const arc = Math.max(0.1, (Number(skill.slashArcDeg) || 150) * Math.PI / 180);
  const half = arc / 2;
  const reach = Math.max(0, Number(skill.slashReach) || 62);
  const damage = Math.max(0, Number(skill.damage) || 0);
  if (!(damage > 0)) return;
  const interval = Math.max(0, Number(state.roundInterval ?? skill.swingInterval ?? 0.16));
  const swing = Math.max(0.04, Number(state.roundSwing ?? skill.swingDuration ?? 0.22));
  const facing = self.facing;
  for (let i = 0; i < count; i += 1) {
    const local = state.roundTime - i * interval;
    if (local < 0 || local > swing) continue;
    const progress = Math.max(0, Math.min(1, local / swing));
    const dir = i % 2 === 0 ? 1 : -1;
    const start = facing - dir * half;
    const current = start + dir * arc * progress;
    if (!Array.isArray(state.hits[i])) state.hits[i] = [];
    for (const enemy of ctx.hostileTargets(self)) {
      if (!enemy || !enemy.alive) continue;
      if (state.hits[i].includes(enemy.id)) continue;
      const hit = sweptArcHitsTarget({
        x: self.x,
        y: self.y,
        radius: self.radius,
        startAngle: start,
        endAngle: current,
        maxGap: reach,
        target: enemy
      });
      if (!hit) continue;
      // 同一刃同一轮攻击对同一目标只造成一次伤害。
      state.hits[i].push(enemy.id);
      ctx.emit('hit', {
        sourceId: self.id,
        targetId: enemy.id,
        targetType: enemy.isSummon ? 'summon' : 'fighter',
        ownerId: enemy.isSummon ? (enemy.ownerId ?? enemy.sourceId ?? null) : enemy.id,
        skillId: skill.id,
        kind: 'blade',
        bladeIndex: i,
        direction: dir > 0 ? 'cw' : 'ccw',
        attackType: 'skill',
        amount: damage,
        x: enemy.x,
        y: enemy.y
      });
      const dealt = ctx.dealDamage(self, enemy, damage, {
        skillId: skill.id,
        kind: 'blade',
        bladeIndex: i,
        attackType: 'skill',
        label: skill.name,
        color: skill.color
      });
      if (dealt > 0 && enemy.alive) {
        applyKnockback(enemy, enemy.x - self.x, enemy.y - self.y, Number(skill.knockback) || 0);
      }
      if (!enemy.isSummon && !enemy.alive) break;
      if (ctx.finished) break;
    }
  }
}

function drawDancerBody(ctx, ball) {
  const R = ball.radius;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 111, 179, 0.8)';
  ctx.shadowBlur = 15;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#ffe0ef');
  body.addColorStop(0.32, '#ff7db8');
  body.addColorStop(0.72, '#b53374');
  body.addColorStop(1, '#4d1130');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 232, 244, 0.8)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 交叉双刃徽记
  ctx.strokeStyle = 'rgba(255, 245, 251, 0.9)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-R * 0.46, -R * 0.46);
  ctx.lineTo(R * 0.46, R * 0.46);
  ctx.moveTo(R * 0.46, -R * 0.46);
  ctx.lineTo(-R * 0.46, R * 0.46);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 244, 250, 0.95)';
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.16, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.beginPath();
  ctx.ellipse(-R * 0.34, -R * 0.4, R * 0.27, R * 0.12, -0.55, 0, TAU);
  ctx.fill();
}

function drawCurvedBlade(ctx, R, reach, color, alpha = 1) {
  const outer = R + reach;
  ctx.save();
  ctx.globalAlpha = alpha;
  const grad = ctx.createLinearGradient(R * 0.55, 0, outer, 0);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.5)');
  grad.addColorStop(0.45, color);
  grad.addColorStop(1, '#ffffff');
  ctx.fillStyle = grad;
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(R * 0.55, -4.5);
  ctx.quadraticCurveTo(R + reach * 0.7, -11, outer + 3, 0);
  ctx.quadraticCurveTo(R + reach * 0.7, 8, R * 0.55, 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function drawBlades(ctx, ball, view) {
  const R = ball.radius;
  const skill = ball.config.skill;
  const state = ball.state ?? {};
  const count = bladeCountOf(skill);
  const reach = Math.max(8, Number(skill.slashReach) || 62);
  const arc = Math.max(0.1, (Number(skill.slashArcDeg) || 150) * Math.PI / 180);
  const half = arc / 2;
  const facing = Number.isFinite(ball.facing) ? ball.facing : 0;
  const phase = state.phase ?? 'idle';
  const guardFlash = Math.max(0, Math.min(1, (Number(state.guardFlash) || 0) / 0.3));
  const colors = ['#ff8fc7', '#9fe8ff'];

  if (phase === 'attack') {
    const roundTime = Number(state.roundTime) || 0;
    const interval = Math.max(0, Number(state.roundInterval ?? skill.swingInterval ?? 0.16));
    const swing = Math.max(0.04, Number(state.roundSwing ?? skill.swingDuration ?? 0.22));
    const recovery = Math.max(0.02, Number(state.roundRecovery ?? skill.recoveryDuration ?? 0.16));
    for (let i = 0; i < count; i += 1) {
      const color = colors[i % colors.length];
      const dir = i % 2 === 0 ? 1 : -1;
      const local = roundTime - i * interval;
      const start = facing - dir * half;
      if (local < 0) {
        // 尚未出手：刀刃蓄势待发（靠近起手方向）
        ctx.save();
        ctx.rotate(start);
        drawCurvedBlade(ctx, R, reach * 0.72, color, 0.35);
        ctx.restore();
        continue;
      }
      if (local <= swing) {
        const p = Math.max(0, Math.min(1, local / swing));
        const current = start + dir * arc * p;
        // 1. 已扫过的弧形刀光扇面
        const inner = R + reach * 0.22;
        const outer = R + reach;
        const grad = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        grad.addColorStop(0.6, color);
        grad.addColorStop(1, '#ffffff');
        ctx.save();
        ctx.globalAlpha = 0.34;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, outer, start, current, dir < 0);
        ctx.arc(0, 0, inner, current, start, dir > 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        // 2. 外缘亮弧 + 残影
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 14;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, outer - 1, start, current, dir < 0);
        ctx.stroke();
        for (let k = 1; k <= 2; k += 1) {
          const ghost = current - dir * k * 0.3;
          const tGhost = Math.max(0, Math.min(1, (Math.abs((ghost - start) * dir)) / arc));
          if (tGhost <= 0) continue;
          ctx.globalAlpha = 0.3 / k;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, outer - 4, start, ghost, dir < 0);
          ctx.stroke();
        }
        ctx.restore();
        // 3. 当前刀刃
        ctx.save();
        ctx.rotate(current);
        drawCurvedBlade(ctx, R, reach, color, 1);
        ctx.restore();
      } else {
        // 收招：刀光淡出并回收至待机位置
        const back = Math.max(0, 1 - (local - swing) / recovery);
        if (back > 0) {
          ctx.save();
          ctx.rotate(facing + dir * 0.5 * back);
          drawCurvedBlade(ctx, R, reach * 0.8, color, 0.3 * back);
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = 0.25 * back;
          ctx.strokeStyle = color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, R + reach - 2, start, start + dir * arc, dir < 0);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  } else {
    // 待机防御：交叉双刃收于身前，护体范围可见
    const guardRadius = Math.max(4, Number(skill.guardRadius) || 40);
    const pulse = 0.5 + 0.5 * Math.sin((view?.fxTime ?? 0) * 4.4);
    ctx.save();
    ctx.rotate(facing);
    ctx.save();
    ctx.rotate(-0.5);
    drawCurvedBlade(ctx, R * 0.7, reach * 0.62, colors[0], 0.88);
    ctx.restore();
    ctx.save();
    ctx.rotate(0.5);
    drawCurvedBlade(ctx, R * 0.7, reach * 0.62, colors[1], 0.88);
    ctx.restore();
    ctx.restore();
    // 护体判定圈（与拦截范围一致）
    ctx.save();
    ctx.strokeStyle = `rgba(159, 232, 255, ${0.22 + pulse * 0.16 + guardFlash * 0.5})`;
    ctx.lineWidth = 1.8 + guardFlash * 1.8;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -view.fxTime * 14;
    ctx.beginPath();
    ctx.arc(0, 0, guardRadius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 格挡闪光：交叉十字与护体环
  if (guardFlash > 0) {
    ctx.save();
    ctx.globalAlpha = guardFlash;
    ctx.strokeStyle = '#e8fbff';
    ctx.shadowColor = skill.guardColor || '#9fe8ff';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 4;
    const guardRadius = Math.max(4, Number(skill.guardRadius) || 40);
    ctx.beginPath();
    ctx.arc(0, 0, guardRadius + (1 - guardFlash) * 12, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-14, -14);
    ctx.lineTo(14, 14);
    ctx.moveTo(14, -14);
    ctx.lineTo(-14, 14);
    ctx.stroke();
    ctx.restore();
  }
}

export const bladeDancerDefinition = {
  id: 'blade_dancer',
  name: '双刃舞者',
  title: '绯刃旋舞',
  role: '弧斩爆发 · 待机格挡',
  description: '平时双刃交叉待机：敌人进入 55 表面距离才依次挥出两柄错时弧形斩（每柄 5 伤害，周期 1.3 秒）；未挥刀且攻击范围内无敌人时，对进入护体范围的敌对飞行物有 30% 概率拦截并立即销毁（每个飞行物只判定一次，攻击时不享受）。',
  color: '#ff6fb3',
  accent: '#ffe0ef',
  menuOrder: 5,
  hud: { detailLabel: '双刃', detailText: '近身弧斩 5×2 · 周期 1.3s · 待机 30% 格挡' },
  defaults: FALLBACK,

  getInitialCooldown() {
    return 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  getSkillHud(entity) {
    const state = entity.state ?? {};
    const skill = entity.config?.skill ?? {};
    if (state.phase === 'attack') {
      const duration = Math.max(0.01, Number(state.roundDuration) || 0.5);
      return {
        state: 'active',
        label: '双刃弧斩',
        fill: Math.max(0, Math.min(1, (Number(state.roundTime) || 0) / duration))
      };
    }
    const cooldown = Math.max(0, Number(entity.cooldown) || 0);
    if (cooldown > 0.015) {
      const max = Math.max(0.01, Number(skill.cooldown) || 1.15);
      return { state: 'cooldown', label: `冷却 ${cooldown.toFixed(1)}s`, fill: cooldown / max };
    }
    const chance = Math.round((Number(skill.interceptChance) || 0) * 100);
    return { state: 'ready', label: `待机格挡 · ${chance}%`, fill: 1 };
  },

  createState({ characterConfig } = {}) {
    const count = bladeCountOf(characterConfig?.skill ?? {});
    return {
      phase: 'idle',
      roundTime: 0,
      roundDuration: 0,
      roundInterval: 0,
      roundSwing: 0,
      roundRecovery: 0,
      angle: 0,
      hits: Array.from({ length: count }, () => []),
      guardFieldId: null,
      guardFlash: 0,
      swings: 0,
      blocked: 0
    };
  },

  update(ctx, self, dt) {
    const skill = self.config.skill;
    const state = self.state;
    const count = bladeCountOf(skill);
    if (!Array.isArray(state.hits) || state.hits.length !== count) {
      state.hits = Array.from({ length: count }, (_, i) => (
        Array.isArray(state.hits?.[i]) ? state.hits[i] : []
      ));
    }
    state.guardFlash = Math.max(0, (Number(state.guardFlash) || 0) - dt);
    ensureGuardField(ctx, self, skill);

    if (state.phase === 'attack') {
      if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) {
        endRound(self);
        return;
      }
      state.roundTime += dt;
      updateSwingHits(ctx, self, skill, count);
      if (ctx.finished) return;
      if (state.roundTime >= state.roundDuration) endRound(self);
      return;
    }

    if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) return;
    if (self.cooldown > EPS) return;
    const triggerGap = Math.max(0, Number(skill.triggerGap) || 55);
    const target = nearestInRange(ctx, self, triggerGap);
    if (!target) return;
    startRound(ctx, self, target, skill, count);
  },

  draw(ctx, ball, view) {
    drawDancerBody(ctx, ball);
    drawBlades(ctx, ball, view);
  },

  drawField(ctx, field, view) {
    if (field.kind !== 'bladeGuard') return;
    // 拦截圈本体由角色绘制钩子按状态绘制；这里只补一层柔和的护体光晕。
    const flash = Math.max(0, Math.min(1, (Number(field.data?.guardFlash) || 0) / 0.3));
    if (flash <= 0) return;
    ctx.save();
    ctx.globalAlpha = flash * 0.6;
    ctx.strokeStyle = '#e8fbff';
    ctx.shadowColor = field.data?.color ?? '#9fe8ff';
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, field.radius, 0, TAU);
    ctx.stroke();
    ctx.restore();
    void view;
  }
};
