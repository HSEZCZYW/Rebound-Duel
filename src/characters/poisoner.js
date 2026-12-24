import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import { TAU, angleBetween, round6 } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.poisoner;

function applyPoison(ctx, owner, target, skill) {
  if (!target || !target.alive || !Array.isArray(target.statuses)) return null;
  const maxStacks = Math.max(1, Math.floor(Number(skill.maxStacks) || 5));
  const interval = Math.max(0.05, Number(skill.poisonInterval) || 0.5);
  const duration = Math.max(interval, Number(skill.poisonDuration) || 3);
  const ticksTotal = Math.floor(duration / interval + 1e-9);
  const existing = target.statuses.find(
    (s) => !s.removed && s.type === 'poison' && s.sourceId === owner.id
  );
  if (existing) {
    existing.data.stacks = Math.min(maxStacks, (Number(existing.data.stacks) || 1) + 1);
    // 延长持续时间但保留当前毒发节拍，避免高频命中把持续伤害无限推迟。
    existing.duration = existing.elapsed + duration;
    existing.remaining = duration;
    existing.ticksTotal = Math.floor(existing.duration / interval + 1e-9);
    return existing;
  }
  return ctx.applyStatus(target, {
    type: 'poison',
    label: skill.name,
    sourceId: owner.id,
    duration,
    tickInterval: interval,
    ticksTotal,
    color: skill.color,
    data: { stacks: 1 },
    onTick(tickCtx, status, victim, source) {
      if (!source || !source.alive || !victim.alive) return;
      const stacks = Number(status.data.stacks) || 1;
      const amount = round6(stacks * Number(skill.poisonDamagePerStack));
      if (!(amount > 0)) return;
      tickCtx.emit('hit', {
        sourceId: source.id,
        targetId: victim.id,
        skillId: skill.id,
        kind: 'poisonTick',
        stacks,
        amount,
        x: victim.x,
        y: victim.y
      });
      tickCtx.dealDamage(source, victim, amount, {
        skillId: skill.id,
        kind: 'poisonTick',
        stacks,
        label: skill.name,
        color: skill.color
      });
    }
  });
}

function drawPoisonerBody(ctx, ball, view) {
  const R = ball.radius;
  const pulse = 0.5 + 0.5 * Math.sin(view.fxTime * 3.4);
  ctx.save();
  ctx.shadowColor = 'rgba(126, 224, 90, 0.75)';
  ctx.shadowBlur = 14 + pulse * 5;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#e2ffc2');
  body.addColorStop(0.32, '#7ee05a');
  body.addColorStop(0.72, '#3f7f2d');
  body.addColorStop(1, '#1a3a18');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(230, 255, 208, 0.75)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 毒液烧瓶徽记
  ctx.fillStyle = 'rgba(22, 56, 20, 0.62)';
  ctx.beginPath();
  ctx.moveTo(-R * 0.2, -R * 0.62);
  ctx.lineTo(R * 0.2, -R * 0.62);
  ctx.lineTo(R * 0.2, -R * 0.26);
  ctx.quadraticCurveTo(R * 0.62, R * 0.1, R * 0.38, R * 0.55);
  ctx.quadraticCurveTo(0, R * 0.78, -R * 0.38, R * 0.55);
  ctx.quadraticCurveTo(-R * 0.62, R * 0.1, -R * 0.2, -R * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 255, 194, 0.86)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // 气泡
  ctx.fillStyle = 'rgba(202, 255, 170, 0.9)';
  ctx.beginPath();
  ctx.arc(-R * 0.08, R * 0.22, R * 0.11, 0, TAU);
  ctx.arc(R * 0.17, R * 0.06, R * 0.07, 0, TAU);
  ctx.fill();
}

export const poisonerDefinition = {
  id: 'poisoner',
  name: '毒药师',
  title: '翠毒炼师',
  role: '远程叠毒 · 持续伤害',
  description: '发射毒液弹（命中 1.5，半伤规则），附加可叠加的持续毒伤（最多 5 层，每层每次 0.75），重复命中会刷新并加层；远程普攻 1 点。',
  color: '#6fd94e',
  accent: '#d9ffc0',
  menuOrder: 7,
  hud: { detailLabel: '叠毒', detailText: '最多 5 层 · 每 0.5s 每层 0.75 · 命中 1.5 / 普攻 1' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { shots: 0 };
  },

  update(ctx, self) {
    const skill = self.config.skill;
    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > EPS) return;
    const enemy = ctx.opponent(self);
    if (!enemy) return;
    const angle = angleBetween(self.x, self.y, enemy.x, enemy.y, self.facing);
    const speed = Math.max(1, Number(skill.projectileSpeed) || 360);
    const hitRadius = Math.max(2, Number(skill.projectileRadius) || 7);
    const muzzle = self.radius + hitRadius + 2;
    ctx.spawnProjectile({
      kind: 'venomOrb',
      sourceId: self.id,
      x: self.x + Math.cos(angle) * muzzle,
      y: self.y + Math.sin(angle) * muzzle,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed,
      hitRadius,
      wallRadius: hitRadius,
      lifetime: Math.max(0.1, Number(skill.lifetime) || 2.4),
      maxBounces: Math.max(0, Math.floor(Number(skill.maxBounces) || 0)),
      data: {
        skillId: skill.id,
        label: skill.name,
        color: skill.color,
        width: hitRadius * 2
      },
      onHit(hitCtx, projectile, target, hitPoint) {
        const owner = hitCtx.getEntity(projectile.sourceId);
        if (!owner) return;
        const impact = Number(skill.impactDamage) || 0;
        hitCtx.emit('hit', {
          sourceId: owner.id,
          targetId: target.id,
          skillId: skill.id,
          kind: 'poison',
          amount: impact,
          x: hitPoint.x,
          y: hitPoint.y
        });
        const dealt = impact > 0
          ? hitCtx.dealDamage(owner, target, impact, {
            skillId: skill.id,
            kind: 'poison',
            label: skill.name,
            color: skill.color
          })
          : 0;
        if (dealt > 0 && target.alive) applyPoison(hitCtx, owner, target, skill);
      }
    });
    self.state.shots += 1;
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'shot',
      x: self.x,
      y: self.y,
      color: skill.color
    });
  },

  draw(ctx, ball, view) {
    drawPoisonerBody(ctx, ball, view);
  },

  drawProjectile(ctx, projectile, view) {
    const r = projectile.hitRadius;
    const pulse = 0.5 + 0.5 * Math.sin(view.fxTime * 14 + projectile.id.length);
    ctx.save();
    ctx.shadowColor = 'rgba(126, 224, 90, 0.95)';
    ctx.shadowBlur = 13;
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 1, 0, 0, r);
    grad.addColorStop(0, '#efffd8');
    grad.addColorStop(0.45, '#7ee05a');
    grad.addColorStop(1, '#2e6924');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(214, 255, 180, 0.9)';
    ctx.beginPath();
    ctx.arc(r * 0.3, -r * 0.32, r * 0.2 + pulse * 0.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
};
