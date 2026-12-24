import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS, segmentPointDistanceSq, turnToward } from '../physics/circles.js';
import {
  TAU,
  angleBetween,
  applyKnockback,
  removeStatusesOfType,
  setVelocityAngle,
  sweptArcHitsTarget
} from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.lancer;

function nearestHostile(ctx, self) {
  let best = null;
  let bestDist = Infinity;
  for (const target of ctx.hostileTargets(self)) {
    if (!target || !target.alive) continue;
    const d = Math.hypot(target.x - self.x, target.y - self.y);
    if (d < bestDist) {
      bestDist = d;
      best = target;
    }
  }
  return best;
}

function endPhase(ctx, self, cooldown) {
  removeStatusesOfType(ctx, self, 'lancerWindup');
  removeStatusesOfType(ctx, self, 'lancerDash');
  const state = self.state;
  state.phase = 'idle';
  state.timer = 0;
  state.duration = 0;
  state.hitIds = [];
  state.thrustFlash = 0;
  self.cooldown = Math.max(0, Number(cooldown) || 0);
  if (self.alive && self.baseSpeed > 0) setVelocityAngle(self, self.facing, self.baseSpeed);
}

function startSlash(ctx, self, angle, skill) {
  const state = self.state;
  const duration = Math.max(0.05, Number(skill.slashDuration) || 0.22);
  state.phase = 'slash';
  state.timer = duration;
  state.duration = duration;
  state.angle = angle;
  state.facing = angle;
  state.hitIds = [];
  state.thrustFlash = 0;
  self.facing = angle;
  ctx.emit('cast', {
    entityId: self.id,
    characterId: self.characterId,
    skillId: skill.id,
    label: skill.name,
    phase: 'slash',
    mode: 'slash',
    x: self.x,
    y: self.y,
    color: skill.color
  });
}

function startWindup(ctx, self, angle, skill) {
  const state = self.state;
  const duration = Math.max(0.04, Number(skill.windupDuration) || 0.16);
  state.phase = 'windup';
  state.timer = duration;
  state.duration = duration;
  state.angle = angle;
  state.facing = angle;
  state.hitIds = [];
  state.thrustFlash = 0;
  self.facing = angle;
  ctx.applyStatus(self, {
    type: 'lancerWindup',
    label: skill.name,
    sourceId: self.id,
    duration: duration + 0.12,
    moveMultiplier: Number(skill.windupMoveFactor) || 0.55,
    color: skill.color
  });
  ctx.emit('cast', {
    entityId: self.id,
    characterId: self.characterId,
    skillId: skill.id,
    label: skill.name,
    phase: 'windup',
    mode: 'thrust',
    x: self.x,
    y: self.y,
    angle,
    color: skill.color
  });
}

function startThrust(ctx, self, skill) {
  removeStatusesOfType(ctx, self, 'lancerWindup');
  const state = self.state;
  const duration = Math.max(0.05, Number(skill.thrustDuration) || 0.2);
  const speed = Math.max(1, Number(skill.thrustSpeed) || 620);
  const angle = Number.isFinite(state.angle) ? state.angle : self.facing;
  state.phase = 'thrust';
  state.timer = duration;
  state.duration = duration;
  state.angle = angle;
  state.hitIds = [];
  self.facing = angle;
  self.vx = Math.cos(angle) * speed;
  self.vy = Math.sin(angle) * speed;
  ctx.applyStatus(self, {
    type: 'lancerDash',
    label: skill.name,
    sourceId: self.id,
    duration: duration + 0.1,
    speedCapMultiplier: Math.max(1, Number(skill.thrustSpeedCapMultiplier) || 3),
    color: skill.color
  });
  ctx.emit('lanceDash', {
    entityId: self.id,
    characterId: self.characterId,
    skillId: skill.id,
    x: self.x,
    y: self.y,
    angle,
    mode: 'thrust',
    color: skill.color
  });
}

/** 近身大弧度挥砍：刀光扫过的扇环真实命中，同一目标每次挥砍最多受伤一次。 */
function updateSlash(ctx, self, dt, skill) {
  const state = self.state;
  state.timer -= dt;
  const progress = Math.max(0, Math.min(1, 1 - state.timer / Math.max(0.01, state.duration)));
  const arc = Math.max(0.1, (Number(skill.slashArcDeg) || 145) * Math.PI / 180);
  const start = state.angle - arc / 2;
  const current = start + arc * progress;
  const reach = Math.max(0, Number(skill.slashReach) || 68);
  const damage = Math.max(0, Number(skill.slashDamage) || 0);
  if (damage > 0) {
    for (const enemy of ctx.hostileTargets(self)) {
      if (!enemy || !enemy.alive || state.hitIds.includes(enemy.id)) continue;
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
      state.hitIds.push(enemy.id);
      ctx.emit('hit', {
        sourceId: self.id,
        targetId: enemy.id,
        targetType: enemy.isSummon ? 'summon' : 'fighter',
        ownerId: enemy.isSummon ? (enemy.ownerId ?? enemy.sourceId ?? null) : enemy.id,
        skillId: skill.id,
        kind: 'lance',
        mode: 'slash',
        attackType: 'skill',
        amount: damage,
        x: enemy.x,
        y: enemy.y
      });
      const dealt = ctx.dealDamage(self, enemy, damage, {
        skillId: skill.id,
        kind: 'lance',
        mode: 'slash',
        attackType: 'skill',
        label: skill.name,
        color: skill.color
      });
      if (dealt > 0 && enemy.alive) {
        applyKnockback(enemy, enemy.x - self.x, enemy.y - self.y, Number(skill.slashKnockback) || 0);
      }
      if (!enemy.isSummon && !enemy.alive) break;
      if (ctx.finished) break;
    }
  }
  if (state.timer <= 0) endPhase(ctx, self, skill.cooldown);
}

function updateThrust(ctx, self, dt, skill) {
  const state = self.state;
  state.timer -= dt;
  const angle = state.angle;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const speed = Math.max(1, Number(skill.thrustSpeed) || 620);
  self.facing = angle;
  self.vx = cos * speed;
  self.vy = sin * speed;

  const damage = Math.max(0, Number(skill.thrustDamage) || 0);
  if (damage > 0) {
    const startX = self.x + cos * self.radius * 0.35;
    const startY = self.y + sin * self.radius * 0.35;
    const endX = self.x + cos * (self.radius + Math.max(1, Number(skill.lanceLength) || 54));
    const endY = self.y + sin * (self.radius + Math.max(1, Number(skill.lanceLength) || 54));
    const hitRadius = Math.max(1, Number(skill.thrustHitRadius) || 9);
    for (const enemy of ctx.hostileTargets(self)) {
      if (!enemy || !enemy.alive || state.hitIds.includes(enemy.id)) continue;
      const reach = enemy.radius + hitRadius;
      if (segmentPointDistanceSq(startX, startY, endX, endY, enemy.x, enemy.y) > reach * reach) continue;
      state.hitIds.push(enemy.id);
      ctx.emit('hit', {
        sourceId: self.id,
        targetId: enemy.id,
        targetType: enemy.isSummon ? 'summon' : 'fighter',
        ownerId: enemy.isSummon ? (enemy.ownerId ?? enemy.sourceId ?? null) : enemy.id,
        skillId: skill.id,
        kind: 'lance',
        mode: 'thrust',
        attackType: 'skill',
        amount: damage,
        x: enemy.x,
        y: enemy.y
      });
      const dealt = ctx.dealDamage(self, enemy, damage, {
        skillId: skill.id,
        kind: 'lance',
        mode: 'thrust',
        attackType: 'skill',
        label: skill.name,
        color: skill.color
      });
      if (dealt > 0 && enemy.alive) {
        applyKnockback(enemy, cos, sin, Number(skill.thrustKnockback) || 0);
      }
      if (!enemy.isSummon && !enemy.alive) break;
      if (ctx.finished) break;
    }
  }
  if (state.timer <= 0) endPhase(ctx, self, skill.cooldown);
}

function drawLancerBody(ctx, ball, skill, phase) {
  const R = ball.radius;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 190, 74, 0.8)';
  ctx.shadowBlur = phase === 'thrust' ? 24 : phase === 'slash' ? 20 : 15;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.06);
  body.addColorStop(0, '#fff0c2');
  body.addColorStop(0.32, '#f2b84b');
  body.addColorStop(0.72, '#b5761f');
  body.addColorStop(1, '#5d3810');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 246, 219, 0.7)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 头盔面甲与羽饰
  ctx.fillStyle = 'rgba(70, 39, 9, 0.78)';
  ctx.beginPath();
  ctx.arc(R * 0.12, 0, R * 0.5, -0.95, 0.95);
  ctx.arc(R * 0.12, 0, R * 0.25, 0.95, -0.95, true);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 248, 224, 0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-R * 0.1, -R * 0.72);
  ctx.quadraticCurveTo(-R * 0.72, -R * 0.95, -R * 0.88, -R * 0.35);
  ctx.stroke();
  void skill;
}

function drawSpear(ctx, startX, endX, skill, glow) {
  ctx.save();
  ctx.shadowColor = skill.color;
  ctx.shadowBlur = glow;
  const shaft = ctx.createLinearGradient(startX, 0, endX, 0);
  shaft.addColorStop(0, '#7c5a24');
  shaft.addColorStop(0.55, '#f5d58a');
  shaft.addColorStop(1, '#fff7dc');
  ctx.strokeStyle = shaft;
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(startX, 0);
  ctx.lineTo(endX, 0);
  ctx.stroke();
  // 金色枪缨护手
  ctx.fillStyle = 'rgba(255, 209, 102, 0.9)';
  ctx.beginPath();
  ctx.moveTo(startX + 6, -3);
  ctx.lineTo(startX - 8, -13);
  ctx.lineTo(startX + 2, -3);
  ctx.lineTo(startX - 8, 9);
  ctx.closePath();
  ctx.fill();
  // 菱形枪尖
  ctx.fillStyle = '#fff7dc';
  ctx.beginPath();
  ctx.moveTo(endX + 16, 0);
  ctx.lineTo(endX - 2, -7.5);
  ctx.lineTo(endX + 4, 0);
  ctx.lineTo(endX - 2, 7.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(91, 58, 12, 0.8)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function drawLancer(ctx, ball, view) {
  const R = ball.radius;
  const skill = ball.config.skill;
  const state = ball.state ?? {};
  const phase = state.phase ?? 'idle';
  const facing = Number.isFinite(ball.facing) ? ball.facing : 0;
  const lanceLength = Math.max(1, Number(skill.lanceLength) || 54);

  // 1. 近身挥砍：大弧度刀光与弧形枪刃，扫掠范围与命中判定一致
  if (phase === 'slash') {
    const arc = Math.max(0.1, (Number(skill.slashArcDeg) || 145) * Math.PI / 180);
    const duration = Math.max(0.05, Number(state.duration) || Number(skill.slashDuration) || 0.22);
    const progress = Math.max(0, Math.min(1, 1 - Number(state.timer) / duration));
    const reach = Math.max(8, Number(skill.slashReach) || 68);
    const outer = R + reach;
    const inner = R + reach * 0.34;
    const half = arc / 2;
    ctx.save();
    ctx.rotate(facing);
    // 完整挥砍预览
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.16)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, outer - 4, -half, half);
    ctx.stroke();
    ctx.setLineDash([]);
    // 已扫过的弧形刀光
    const startRel = -half;
    const currentRel = startRel + arc * progress;
    const grad = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
    grad.addColorStop(0, 'rgba(255, 209, 102, 0.04)');
    grad.addColorStop(0.55, 'rgba(255, 214, 120, 0.42)');
    grad.addColorStop(1, 'rgba(255, 247, 220, 0.92)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, outer, startRel, currentRel, false);
    ctx.arc(0, 0, inner, currentRel, startRel, true);
    ctx.closePath();
    ctx.fill();
    // 外缘亮线
    ctx.strokeStyle = 'rgba(255, 250, 225, 0.95)';
    ctx.shadowColor = skill.color;
    ctx.shadowBlur = 18;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, outer - 1.5, startRel, currentRel, false);
    ctx.stroke();
    // 当前枪刃（弧形刀身）位于扫掠前沿
    ctx.save();
    ctx.rotate(currentRel);
    const bladeGrad = ctx.createLinearGradient(R * 0.5, 0, outer, 0);
    bladeGrad.addColorStop(0, 'rgba(182, 122, 38, 0.9)');
    bladeGrad.addColorStop(0.5, '#ffe9a8');
    bladeGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = bladeGrad;
    ctx.beginPath();
    ctx.moveTo(R * 0.55, -4.5);
    ctx.quadraticCurveTo(R + reach * 0.62, -11, outer + 3, 0);
    ctx.quadraticCurveTo(R + reach * 0.62, 8, R * 0.55, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 252, 235, 0.95)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  } else if (phase === 'thrust') {
    // 2. 突刺：短冲刺拖影 + 伸长的长枪与枪尖
    ctx.save();
    ctx.rotate(facing);
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#fff1b8';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i += 1) {
      const lateral = i * 8.5;
      ctx.beginPath();
      ctx.moveTo(-(R + 10), lateral);
      ctx.lineTo(-(R + 58 + Math.abs(i) * 6), lateral * 1.15);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    ctx.save();
    ctx.rotate(facing);
    // 冲刺残影圆环
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-18, 0, R * 0.85, 0.4, TAU - 0.4);
    ctx.stroke();
    drawSpear(ctx, R * 0.15, R + lanceLength + 10, skill, 22);
    // 枪尖高光
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#fff2a8';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(R + lanceLength + 16, 0, 3.4, 0, TAU);
    ctx.fill();
    ctx.restore();
  } else if (phase === 'windup') {
    // 3. 蓄力：瞄准虚线 + 后拉长枪 + 充能环
    const duration = Math.max(0.04, Number(state.duration) || Number(skill.windupDuration) || 0.16);
    const progress = Math.max(0, Math.min(1, 1 - Number(state.timer) / duration));
    ctx.save();
    ctx.rotate(state.angle ?? facing);
    ctx.strokeStyle = `rgba(255, 224, 130, ${0.3 + 0.45 * progress})`;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -view.fxTime * 28;
    ctx.beginPath();
    ctx.moveTo(R + 14, 0);
    ctx.lineTo(R + lanceLength + 70 + progress * 30, 0);
    ctx.stroke();
    ctx.setLineDash([]);
    // 后拉蓄势的枪
    drawSpear(ctx, -R * 0.15, R + lanceLength * 0.72, skill, 14 + progress * 12);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255, 232, 162, 0.92)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, R + 7 + progress * 4, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
    ctx.stroke();
  } else {
    // 4. 待机：短握长枪斜指前方
    ctx.save();
    ctx.rotate(facing + 0.18);
    drawSpear(ctx, R * 0.2, R + lanceLength * 0.78, skill, 8);
    ctx.restore();
  }

  drawLancerBody(ctx, ball, skill, phase);
}

export const lancerDefinition = {
  id: 'lancer',
  name: '枪骑士',
  title: '金枪冲锋者',
  role: '近身弧斩 · 中距突刺',
  description: '按实际表面距离出招：近身（≤45）大弧度快速挥砍 9 点，中距（45–175）短暂蓄力后直线伸枪突刺并小幅冲刺、造成 14 点伤害与击退；收招冷却 1.7 秒。射程外保持就绪继续追近，技能不空放消耗。',
  color: '#f5b942',
  accent: '#fff2c4',
  menuOrder: 3,
  hud: { detailLabel: '枪刃', detailText: '近身≤45 弧斩 9 · 中距≤175 突刺 14 · 冷却 1.7s' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  getSkillHud(entity) {
    const state = entity.state ?? {};
    const skill = entity.config?.skill ?? {};
    if (state.phase === 'slash') {
      return { state: 'active', label: '近身弧斩', fill: 1 };
    }
    if (state.phase === 'windup') {
      const duration = Math.max(0.01, Number(state.duration) || Number(skill.windupDuration) || 0.16);
      return { state: 'active', label: '蓄力突刺', fill: 1 - Math.max(0, Number(state.timer) || 0) / duration };
    }
    if (state.phase === 'thrust') {
      const duration = Math.max(0.01, Number(state.duration) || Number(skill.thrustDuration) || 0.2);
      return { state: 'active', label: '长枪突刺', fill: 1 - Math.max(0, Number(state.timer) || 0) / duration };
    }
    return null;
  },

  createState() {
    return { phase: 'idle', timer: 0, duration: 0, angle: 0, hitIds: [], thrustFlash: 0 };
  },

  update(ctx, self, dt) {
    const skill = self.config.skill;
    const state = self.state;

    if (state.phase !== 'idle' && (ctx.isSkillBlocked(self) || ctx.isPinned(self))) {
      endPhase(ctx, self, skill.cancelCooldown ?? 0.5);
      return;
    }

    if (state.phase === 'slash') {
      updateSlash(ctx, self, dt, skill);
      return;
    }

    if (state.phase === 'windup') {
      state.timer -= dt;
      const target = nearestHostile(ctx, self);
      if (target) {
        const desired = angleBetween(self.x, self.y, target.x, target.y, state.angle);
        self.facing = turnToward(self.facing, desired, Math.max(0, Number(skill.turnRate) || 0) * dt);
        state.angle = self.facing;
      }
      if (state.timer <= 0) startThrust(ctx, self, skill);
      return;
    }

    if (state.phase === 'thrust') {
      updateThrust(ctx, self, dt, skill);
      return;
    }

    if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) return;
    if (self.cooldown > EPS) return;
    const target = nearestHostile(ctx, self);
    if (!target) return;
    const gap = Math.hypot(target.x - self.x, target.y - self.y) - self.radius - target.radius;
    const thrustRange = Math.max(0, Number(skill.thrustRange) || 175);
    // 超出射程：不施放、不进入冷却，继续移动追近。
    if (gap > thrustRange + 1e-9) return;
    const angle = angleBetween(self.x, self.y, target.x, target.y, self.facing);
    const slashGap = Math.max(0, Number(skill.slashGap) || 45);
    if (gap <= slashGap + 1e-9) startSlash(ctx, self, angle, skill);
    else startWindup(ctx, self, angle, skill);
  },

  draw(ctx, ball, view) {
    drawLancer(ctx, ball, view);
  }
};
