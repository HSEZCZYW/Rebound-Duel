import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import { TAU, angleBetween, refreshStatus } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.frost_mage;

function applyFrostBuildup(ctx, owner, target, skill) {
  if (!target || !target.alive || !Array.isArray(target.statuses)) return;
  const state = owner.state;
  if (!(state.marks instanceof Map)) state.marks = new Map();
  if (!(state.freezeReadyAt instanceof Map)) state.freezeReadyAt = new Map();
  const now = ctx.time;
  const threshold = Math.max(1, Math.floor(Number(skill.freezeHits) || 3));
  const buildupReset = Math.max(0.5, Number(skill.buildupReset) || 4);
  let mark = state.marks.get(target.id);
  if (!mark || now - mark.lastAt > buildupReset) mark = { stacks: 0, lastAt: now };
  mark.stacks += 1;
  mark.lastAt = now;

  const freezeCooldown = Math.max(0.5, Number(skill.freezeCooldown) || 3);
  const readyAt = Number(state.freezeReadyAt.get(target.id)) || 0;
  const alreadyFrozen = target.statuses.some((s) => !s.removed && s.type === 'freeze');
  if (mark.stacks >= threshold && now + 1e-9 >= readyAt && !alreadyFrozen) {
    const duration = Math.max(0.1, Number(skill.freezeDuration) || 0.55);
    const status = ctx.applyControl(owner, target, {
      type: 'freeze',
      label: '冻结',
      duration,
      color: skill.color
    });
    if (status) {
      state.freezeReadyAt.set(target.id, now + freezeCooldown);
      mark.stacks = 0;
      ctx.emit('freeze', {
        sourceId: owner.id,
        targetId: target.id,
        x: target.x,
        y: target.y,
        duration,
        color: skill.color
      });
    }
  } else if (mark.stacks >= threshold) {
    mark.stacks = threshold;
  }
  state.marks.set(target.id, mark);
}

function drawFrostBody(ctx, ball, view) {
  const R = ball.radius;
  const shimmer = 0.5 + 0.5 * Math.sin(view.fxTime * 3.1);
  ctx.save();
  ctx.shadowColor = 'rgba(127, 228, 255, 0.85)';
  ctx.shadowBlur = 15 + shimmer * 5;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#effdff');
  body.addColorStop(0.32, '#82d9f7');
  body.addColorStop(0.72, '#3b82b8');
  body.addColorStop(1, '#173b63');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(230, 251, 255, 0.85)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 六角冰晶徽记
  ctx.save();
  ctx.rotate(view.fxTime * 0.35);
  ctx.strokeStyle = 'rgba(16, 63, 103, 0.72)';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i += 1) {
    ctx.save();
    ctx.rotate((i * TAU) / 6);
    ctx.beginPath();
    ctx.moveTo(R * 0.18, 0);
    ctx.lineTo(R * 0.68, 0);
    ctx.moveTo(R * 0.46, 0);
    ctx.lineTo(R * 0.58, -R * 0.13);
    ctx.moveTo(R * 0.46, 0);
    ctx.lineTo(R * 0.58, R * 0.13);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(238, 253, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.16, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export const frostMageDefinition = {
  id: 'frost_mage',
  name: '冰术师',
  title: '霜晶咏者',
  role: '远程减速 · 积累冻结',
  description: '发射冰晶造成伤害并减速；连续命中 3 次可冻结目标 0.55 秒，冻结有 3 秒内置冷却。',
  color: '#5ccdf2',
  accent: '#e2fbff',
  menuOrder: 8,
  hud: { detailLabel: '冰晶', detailText: '3 次命中冻结 · 3s 冻结冷却' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { marks: new Map(), freezeReadyAt: new Map(), casts: 0 };
  },

  update(ctx, self) {
    const skill = self.config.skill;
    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > EPS) return;
    const enemy = ctx.opponent(self);
    if (!enemy) return;
    const angle = angleBetween(self.x, self.y, enemy.x, enemy.y, self.facing);
    const speed = Math.max(1, Number(skill.projectileSpeed) || 380);
    const hitRadius = Math.max(2, Number(skill.projectileRadius) || 6.5);
    const muzzle = self.radius + hitRadius + 2;
    ctx.spawnProjectile({
      kind: 'frostShard',
      sourceId: self.id,
      x: self.x + Math.cos(angle) * muzzle,
      y: self.y + Math.sin(angle) * muzzle,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed,
      hitRadius,
      wallRadius: hitRadius,
      lifetime: Math.max(0.1, Number(skill.lifetime) || 2.5),
      maxBounces: Math.max(0, Math.floor(Number(skill.maxBounces) || 0)),
      data: {
        skillId: skill.id,
        label: skill.name,
        color: skill.color,
        width: hitRadius * 2,
        spinPhase: ctx.rng.range(0, TAU)
      },
      onHit(hitCtx, projectile, target, hitPoint) {
        const owner = hitCtx.getEntity(projectile.sourceId);
        if (!owner) return;
        const damage = Number(skill.damage) || 0;
        hitCtx.emit('hit', {
          sourceId: owner.id,
          targetId: target.id,
          skillId: skill.id,
          kind: 'frost',
          amount: damage,
          x: hitPoint.x,
          y: hitPoint.y
        });
        const dealt = hitCtx.dealDamage(owner, target, damage, {
          skillId: skill.id,
          kind: 'frost',
          label: skill.name,
          color: skill.color
        });
        if (dealt <= 0 || !target.alive || !Array.isArray(target.statuses)) return;
        refreshStatus(hitCtx, target, {
          type: 'frostSlow',
          label: '霜冻减速',
          sourceId: owner.id,
          duration: Math.max(0.1, Number(skill.slowDuration) || 1.4),
          moveMultiplier: Number(skill.slowMultiplier) || 0.55,
          color: skill.color
        });
        applyFrostBuildup(hitCtx, owner, target, skill);
      }
    });
    self.state.casts += 1;
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'shard',
      x: self.x,
      y: self.y,
      color: skill.color
    });
  },

  draw(ctx, ball, view) {
    drawFrostBody(ctx, ball, view);
  },

  drawProjectile(ctx, projectile, view) {
    const r = projectile.hitRadius;
    ctx.save();
    ctx.rotate(view.fxTime * 4.5 + (projectile.data?.spinPhase ?? 0));
    ctx.shadowColor = 'rgba(127, 228, 255, 0.95)';
    ctx.shadowBlur = 13;
    const grad = ctx.createLinearGradient(-r, -r, r, r);
    grad.addColorStop(0, '#f4fdff');
    grad.addColorStop(0.5, '#7fe4ff');
    grad.addColorStop(1, '#2d7fb5');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.55);
    ctx.lineTo(r * 0.9, 0);
    ctx.lineTo(0, r * 1.55);
    ctx.lineTo(-r * 0.9, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(235, 253, 255, 0.9)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(0, r);
    ctx.stroke();
    ctx.restore();
  }
};
