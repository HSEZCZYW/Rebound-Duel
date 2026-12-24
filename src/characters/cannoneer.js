import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS, turnToward } from '../physics/circles.js';
import {
  TAU,
  angleBetween,
  applyKnockback,
  removeStatusesOfType
} from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.cannoneer;

function cancelCharge(ctx, self) {
  removeStatusesOfType(ctx, self, 'cannonCharge');
  self.state.charging = false;
  self.state.timer = 0;
  self.cooldown = Math.max(0.2, Number(self.config.skill.cancelCooldown) || 0.4);
}

function fireCannon(ctx, self, skill, enemy) {
  removeStatusesOfType(ctx, self, 'cannonCharge');
  const angle = angleBetween(self.x, self.y, enemy.x, enemy.y, self.facing);
  self.facing = angle;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const speed = Math.max(1, Number(skill.projectileSpeed) || 560);
  const hitRadius = Math.max(3, Number(skill.projectileRadius) || 11);
  const muzzle = self.radius + hitRadius * 0.45;
  ctx.spawnProjectile({
    kind: 'cannonball',
    sourceId: self.id,
    x: self.x + cos * muzzle,
    y: self.y + sin * muzzle,
    vx: cos * speed,
    vy: sin * speed,
    speed,
    hitRadius,
    offsets: [-hitRadius * 0.8, 0, hitRadius * 0.8],
    wallRadius: hitRadius,
    lifetime: Math.max(0.2, Number(skill.projectileLifetime) || 2.2),
    maxBounces: 0,
    data: {
      skillId: skill.id,
      label: skill.name,
      color: skill.color,
      width: hitRadius * 2
    },
    onHit(hitCtx, projectile, target, hitPoint) {
      const owner = hitCtx.getEntity(projectile.sourceId);
      if (!owner) return;
      const damage = Number(skill.damage) || 0;
      hitCtx.emit('hit', {
        sourceId: owner.id,
        targetId: target.id,
        skillId: skill.id,
        kind: 'cannon',
        amount: damage,
        x: hitPoint.x,
        y: hitPoint.y
      });
      const dealt = hitCtx.dealDamage(owner, target, damage, {
        skillId: skill.id,
        kind: 'cannon',
        label: skill.name,
        color: skill.color
      });
      if (dealt > 0 && target.alive) {
        const sp = Math.hypot(projectile.vx, projectile.vy) || 1;
        applyKnockback(target, projectile.vx / sp, projectile.vy / sp, Number(skill.knockback));
      }
    }
  });
  // 明显后坐力：沿开炮反方向把炮手推开。
  const recoil = Math.max(0, Number(skill.recoilSpeed) || 0);
  self.vx -= cos * recoil;
  self.vy -= sin * recoil;
  ctx.emit('recoil', {
    sourceId: self.id,
    entityId: self.id,
    skillId: skill.id,
    x: self.x,
    y: self.y,
    angle: angle + Math.PI,
    color: skill.color
  });
  ctx.emit('cannonFire', {
    entityId: self.id,
    characterId: self.characterId,
    skillId: skill.id,
    x: self.x,
    y: self.y,
    angle,
    color: skill.color
  });
}

function drawCannoneerBody(ctx, ball, view) {
  const R = ball.radius;
  const state = ball.state ?? {};
  const charging = Boolean(state.charging);
  const skill = ball.config.skill;
  const chargeTime = Math.max(0.05, Number(skill.chargeTime) || 0.85);
  const progress = charging
    ? Math.max(0, Math.min(1, 1 - (Number(state.timer) || 0) / chargeTime))
    : 0;

  if (charging) {
    ctx.save();
    ctx.rotate(ball.facing);
    const lineLength = R + 120;
    ctx.strokeStyle = `rgba(255, 123, 84, ${0.28 + progress * 0.55})`;
    ctx.lineWidth = 1.5 + progress * 2;
    ctx.setLineDash([9, 5]);
    ctx.lineDashOffset = -view.fxTime * 35;
    ctx.beginPath();
    ctx.moveTo(R + 12, 0);
    ctx.lineTo(lineLength, 0);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = `rgba(255, 196, 128, ${0.35 + progress * 0.55})`;
    ctx.beginPath();
    ctx.arc(R + 10, 0, 4 + progress * 7, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.shadowColor = charging ? 'rgba(255, 123, 84, 0.95)' : 'rgba(255, 123, 84, 0.7)';
  ctx.shadowBlur = charging ? 16 + progress * 14 : 14;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#ffe0cf');
  body.addColorStop(0.3, '#ff8b63');
  body.addColorStop(0.7, '#7c3b32');
  body.addColorStop(1, '#2e1616');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 230, 215, 0.72)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 重炮炮口（朝向前方）
  ctx.save();
  ctx.rotate(ball.facing);
  ctx.fillStyle = '#2c2629';
  ctx.strokeStyle = '#ffb38f';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.rect(R * 0.35, -R * 0.34, R * 0.82, R * 0.68);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = charging ? `rgba(255, 180, 100, ${0.45 + progress * 0.55})` : '#1a1618';
  ctx.beginPath();
  ctx.arc(R * 1.17, 0, R * 0.27, 0, TAU);
  ctx.fill();
  ctx.stroke();
  // 铆钉
  ctx.fillStyle = 'rgba(255, 220, 190, 0.7)';
  ctx.beginPath();
  ctx.arc(R * 0.55, -R * 0.22, 1.8, 0, TAU);
  ctx.arc(R * 0.55, R * 0.22, 1.8, 0, TAU);
  ctx.fill();
  ctx.restore();
  // 重甲护板
  ctx.strokeStyle = 'rgba(255, 237, 224, 0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.62, Math.PI * 0.78, Math.PI * 1.22);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.beginPath();
  ctx.ellipse(-R * 0.34, -R * 0.42, R * 0.25, R * 0.1, -0.55, 0, TAU);
  ctx.fill();
}

export const cannoneerDefinition = {
  id: 'cannoneer',
  name: '重炮手',
  title: '攻城炮手',
  role: '蓄力重炮 · 高伤后坐',
  description: '低频蓄力 0.85 秒后发射重型炮弹，命中造成高额伤害与击退，开炮后自身明显后坐。',
  color: '#e8744f',
  accent: '#ffd8c2',
  menuOrder: 13,
  hud: { detailLabel: '重炮', detailText: '蓄力 0.85s · 单发 26 伤害' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    const skill = characterConfig.skill;
    return (Number(skill.chargeTime) || 0) + (Number(skill.cooldown) || 0);
  },

  createState() {
    return { charging: false, timer: 0, shots: 0 };
  },

  update(ctx, self, dt) {
    const skill = self.config.skill;
    const state = self.state;

    if (state.charging) {
      if (ctx.isSkillBlocked(self)) {
        cancelCharge(ctx, self);
        return;
      }
      const enemy = ctx.opponent(self);
      if (!enemy) {
        cancelCharge(ctx, self);
        return;
      }
      const desired = angleBetween(self.x, self.y, enemy.x, enemy.y, self.facing);
      self.facing = turnToward(self.facing, desired, Math.max(0, Number(skill.turnRate) || 0) * dt);
      state.timer -= dt;
      if (state.timer <= 0) {
        state.charging = false;
        state.timer = 0;
        state.shots += 1;
        fireCannon(ctx, self, skill, enemy);
      }
      return;
    }

    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > EPS) return;
    const enemy = ctx.opponent(self);
    if (!enemy) return;
    const chargeTime = Math.max(0.1, Number(skill.chargeTime) || 0.85);
    state.charging = true;
    state.timer = chargeTime;
    self.facing = angleBetween(self.x, self.y, enemy.x, enemy.y, self.facing);
    // 冷却包含蓄力时间：蓄力结束后自然进入技能冷却。
    self.cooldown = chargeTime + Math.max(0, Number(skill.cooldown) || 0);
    ctx.applyStatus(self, {
      type: 'cannonCharge',
      label: skill.name,
      sourceId: self.id,
      duration: chargeTime + 0.1,
      moveMultiplier: Number(skill.chargeMoveFactor) || 0.6,
      color: skill.color
    });
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'charge',
      x: self.x,
      y: self.y,
      color: skill.color
    });
  },

  draw(ctx, ball, view) {
    drawCannoneerBody(ctx, ball, view);
  },

  drawProjectile(ctx, projectile) {
    const r = projectile.hitRadius;
    ctx.save();
    ctx.shadowColor = 'rgba(255, 123, 84, 0.95)';
    ctx.shadowBlur = 16;
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 1, 0, 0, r);
    grad.addColorStop(0, '#8b7c78');
    grad.addColorStop(0.45, '#3a3337');
    grad.addColorStop(1, '#121014');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 150, 90, 0.75)';
    ctx.beginPath();
    ctx.arc(-r * 0.3, -r * 0.3, r * 0.24, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 196, 150, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
};
