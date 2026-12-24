import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import { TAU, angleBetween, applyKnockback } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.demolitionist;

function explodeBomb(ctx, field, owner, skill) {
  if (!owner || !owner.alive) return;
  const blastRadius = Math.max(4, Number(skill.blastRadius) || 78);
  const damage = Math.max(0, Number(skill.blastDamage) || 0);
  const pointX = Number.isFinite(field.x) ? field.x : owner.x;
  const pointY = Number.isFinite(field.y) ? field.y : owner.y;
  owner.state.exploded = (Number(owner.state.exploded) || 0) + 1;
  ctx.emit('explosion', {
    sourceId: owner.id,
    targetId: null,
    skillId: skill.id,
    kind: 'bomb',
    x: pointX,
    y: pointY,
    radius: blastRadius,
    color: skill.color
  });
  if (!(damage > 0)) return;
  const damaged = new Set();
  for (const enemy of ctx.hostileTargets(owner)) {
    if (!enemy || !enemy.alive || damaged.has(enemy.id)) continue;
    const dx = enemy.x - pointX;
    const dy = enemy.y - pointY;
    const dist = Math.hypot(dx, dy);
    if (dist > blastRadius + enemy.radius * 0.5 + 1e-9) continue;
    // 同一炸弹同一对象只伤害一次。
    damaged.add(enemy.id);
    ctx.emit('hit', {
      sourceId: owner.id,
      targetId: enemy.id,
      targetType: enemy.isSummon ? 'summon' : 'fighter',
      ownerId: enemy.isSummon ? (enemy.ownerId ?? enemy.sourceId ?? null) : enemy.id,
      skillId: skill.id,
      kind: 'bomb',
      attackType: 'skill',
      amount: damage,
      x: enemy.x,
      y: enemy.y
    });
    const dealt = ctx.dealDamage(owner, enemy, damage, {
      skillId: skill.id,
      kind: 'bomb',
      attackType: 'skill',
      label: skill.name,
      color: skill.color
    });
    if (dealt > 0 && enemy.alive) {
      const fallbackAngle = Number(field.data?.angle) || 0;
      const nx = dist > 1e-6 ? dx / dist : Math.cos(fallbackAngle);
      const ny = dist > 1e-6 ? dy / dist : Math.sin(fallbackAngle);
      applyKnockback(enemy, nx, ny, Number(skill.blastKnockback) || 0);
    }
    if (!enemy.isSummon && !enemy.alive) break;
    if (ctx.finished) return;
  }
}

function spawnStickyBomb(ctx, owner, target, hitPoint, projectile, skill) {
  const hitRadius = Math.max(3, Number(skill.projectileRadius) || 9);
  const fuse = Math.max(0.1, Number(skill.fuse) || 0.7);
  const blastRadius = Math.max(4, Number(skill.blastRadius) || 78);
  const angle = Math.atan2(target.y - projectile.y, target.x - projectile.x);
  const field = ctx.spawnField({
    kind: 'stickyBomb',
    sourceId: owner.id,
    x: target.x,
    y: target.y,
    radius: hitRadius,
    lifetime: fuse,
    data: {
      targetId: target.id,
      targetType: target.isSummon ? 'summon' : 'fighter',
      stuck: true,
      fuse,
      angle,
      blastRadius,
      color: skill.color,
      stickX: hitPoint?.x ?? target.x,
      stickY: hitPoint?.y ?? target.y
    },
    onUpdate(fieldCtx, bomb) {
      const data = bomb.data;
      if (!data.targetId) return;
      // 只按 ID 查找仍然有效的附着对象；失效后不再访问，停在最后位置等待引爆。
      const attached = fieldCtx.damageTargets().find(
        (t) => t && t.id === data.targetId && t.alive && !t.dead
      );
      if (!attached) {
        data.targetId = null;
        data.stuck = false;
        data.detachedAt = fieldCtx.time;
        return;
      }
      bomb.x = attached.x;
      bomb.y = attached.y;
    },
    onExpire(fieldCtx, bomb, reason) {
      if (reason !== 'lifetime') return;
      explodeBomb(fieldCtx, bomb, owner, skill);
    }
  });
  if (!field) return null;
  owner.state.attached = (Number(owner.state.attached) || 0) + 1;
  ctx.emit('bombStick', {
    sourceId: owner.id,
    targetId: target.id,
    targetType: target.isSummon ? 'summon' : 'fighter',
    fieldId: field.id,
    x: target.x,
    y: target.y,
    fuse,
    color: skill.color
  });
  return field;
}

function drawBombField(ctx, field, view) {
  const radius = Math.max(5, field.radius);
  const remaining = Math.max(0, field.lifetime - field.age);
  const ratio = Math.max(0, Math.min(1, remaining / Math.max(0.01, field.lifetime)));
  const pulse = 0.5 + 0.5 * Math.sin(view.fxTime * (14 + (1 - ratio) * 26));
  const blastRadius = Math.max(8, Number(field.data?.blastRadius) || 78);
  const color = field.data?.color ?? '#ff9f43';
  const attached = Boolean(field.data?.targetId);

  ctx.save();
  // 爆炸范围预警（临近引爆时逐渐清晰）
  ctx.globalAlpha = 0.08 + (1 - ratio) * 0.16;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, blastRadius, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.35 + (1 - ratio) * 0.3;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.lineDashOffset = -view.fxTime * 18;
  ctx.beginPath();
  ctx.arc(0, 0, blastRadius, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // 黏着胶泥底座
  if (attached) {
    ctx.fillStyle = 'rgba(120, 70, 32, 0.75)';
    ctx.beginPath();
    ctx.ellipse(0, radius * 0.55, radius * 1.35, radius * 0.55, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(160, 96, 44, 0.65)';
    for (let i = 0; i < 4; i += 1) {
      const a = (i * TAU) / 4 + 0.6;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * radius * 1.2, radius * 0.55 + Math.sin(a) * radius * 0.4, radius * 0.28, 0, TAU);
      ctx.fill();
    }
  }

  // 黏土炸弹本体
  ctx.save();
  ctx.shadowColor = 'rgba(255, 120, 60, 0.9)';
  ctx.shadowBlur = 14;
  const body = ctx.createRadialGradient(-radius * 0.3, -radius * 0.35, 1, 0, 0, radius);
  body.addColorStop(0, '#c98a56');
  body.addColorStop(0.45, '#8b532b');
  body.addColorStop(1, '#3e2210');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 208, 152, 0.8)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.stroke();
  // 黏土裂纹
  ctx.strokeStyle = 'rgba(48, 24, 8, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-radius * 0.55, -radius * 0.2);
  ctx.lineTo(-radius * 0.1, radius * 0.15);
  ctx.lineTo(-radius * 0.35, radius * 0.55);
  ctx.moveTo(radius * 0.2, -radius * 0.55);
  ctx.lineTo(radius * 0.42, radius * 0.05);
  ctx.stroke();

  // 引信与火花
  ctx.strokeStyle = '#e3c090';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(radius * 0.25, -radius * 0.72);
  ctx.quadraticCurveTo(radius * 0.7, -radius * 1.15, radius * 0.4, -radius * 1.38);
  ctx.stroke();
  ctx.fillStyle = pulse > 0.45 ? '#fff3a8' : '#ff7b39';
  ctx.shadowColor = '#ffb347';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(radius * 0.4, -radius * 1.38, 2.8 + pulse * 1.8, 0, TAU);
  ctx.fill();
  ctx.shadowBlur = 0;

  // 倒计时环
  ctx.strokeStyle = 'rgba(10, 8, 6, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, radius + 7, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = ratio > 0.4 ? '#ffd166' : '#ff5b3d';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, radius + 7, -Math.PI / 2, -Math.PI / 2 + TAU * ratio);
  ctx.stroke();
  ctx.restore();
}

function drawDemolitionistBody(ctx, ball) {
  const R = ball.radius;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 138, 56, 0.8)';
  ctx.shadowBlur = 15;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#ffd0a1');
  body.addColorStop(0.32, '#ff8c42');
  body.addColorStop(0.72, '#9c4318');
  body.addColorStop(1, '#401807');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 231, 207, 0.75)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 绑带与引信
  ctx.strokeStyle = 'rgba(63, 24, 8, 0.65)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-R * 0.72, -R * 0.18);
  ctx.lineTo(R * 0.72, -R * 0.18);
  ctx.moveTo(-R * 0.72, R * 0.24);
  ctx.lineTo(R * 0.72, R * 0.24);
  ctx.stroke();
  ctx.strokeStyle = '#ffe8bd';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(R * 0.16, -R * 0.66);
  ctx.quadraticCurveTo(R * 0.52, -R * 1.02, R * 0.26, -R * 1.16);
  ctx.stroke();
  ctx.fillStyle = '#fff2a6';
  ctx.shadowColor = '#ffb347';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(R * 0.26, -R * 1.16, 3.2, 0, TAU);
  ctx.fill();
}

export const demolitionistDefinition = {
  id: 'demolitionist',
  name: '爆破手',
  title: '爆裂工匠',
  role: '连发爆弹 · 黏着爆破',
  description: '普攻每 0.52 秒投出真实小爆弹，接触即造成 2.5 点 basic 伤害并小范围爆炸（半径 28，范围内敌对对象各受一次）。技能投出黏土炸弹（15 伤害，范围 78，冷却 2.4 秒），命中敌人后黏附并随其移动，0.7 秒后引爆；未命中 1.6 秒后消散，附着对象提前消失则在最后位置引爆。',
  color: '#ff8c42',
  accent: '#ffe0b8',
  menuOrder: 6,
  hud: { detailLabel: '炸弹', detailText: '普攻小爆弹 2.5 · 黏着炸弹 15 · 0.7s 引爆 · 范围 78' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { thrown: 0, attached: 0, exploded: 0 };
  },

  update(ctx, self) {
    const skill = self.config.skill;
    if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) return;
    if (self.cooldown > EPS) return;
    const maxActive = Math.max(1, Math.floor(Number(skill.maxActive) || 2));
    if (ctx.fieldsOf(self.id, 'stickyBomb').length >= maxActive) return;
    const enemy = ctx.opponent(self);
    if (!enemy) return;
    const angle = angleBetween(self.x, self.y, enemy.x, enemy.y, self.facing);
    const speed = Math.max(1, Number(skill.throwSpeed) || 360);
    const hitRadius = Math.max(2, Number(skill.projectileRadius) || 9);
    const muzzle = self.radius + hitRadius + 2;
    const projectile = ctx.spawnProjectile({
      kind: 'stickyBomb',
      sourceId: self.id,
      x: self.x + Math.cos(angle) * muzzle,
      y: self.y + Math.sin(angle) * muzzle,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed,
      hitRadius,
      offsets: [0],
      wallRadius: hitRadius,
      lifetime: Math.max(0.2, Number(skill.projectileLifetime) || 1.6),
      maxBounces: 0,
      data: {
        skillId: skill.id,
        label: skill.name,
        color: skill.color,
        angle,
        width: hitRadius * 2,
        sticky: true
      },
      onHit(hitCtx, proj, target, hitPoint) {
        const owner = hitCtx.getEntity(proj.sourceId);
        if (!owner || !owner.alive || !target || !target.alive) return;
        spawnStickyBomb(hitCtx, owner, target, hitPoint, proj, skill);
      }
    });
    if (!projectile) return;
    self.state.thrown += 1;
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'throw',
      mode: 'sticky',
      x: self.x,
      y: self.y,
      angle,
      color: skill.color
    });
  },

  draw(ctx, ball) {
    drawDemolitionistBody(ctx, ball);
  },

  drawProjectile(ctx, projectile, view) {
    if (projectile.kind !== 'stickyBomb') return;
    const r = Math.max(4, projectile.hitRadius);
    const pulse = 0.5 + 0.5 * Math.sin((view?.fxTime ?? 0) * 18 + projectile.x * 0.05);
    ctx.save();
    ctx.rotate((projectile.age || 0) * 8 + (projectile.bounces || 0));
    ctx.shadowColor = 'rgba(255, 120, 60, 0.9)';
    ctx.shadowBlur = 12;
    const body = ctx.createRadialGradient(-r * 0.3, -r * 0.35, 1, 0, 0, r);
    body.addColorStop(0, '#d39a66');
    body.addColorStop(0.5, '#8b532b');
    body.addColorStop(1, '#3e2210');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 208, 152, 0.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = pulse > 0.45 ? '#fff3a8' : '#ff7b39';
    ctx.shadowColor = '#ffb347';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(r * 0.35, -r * 0.95, 2 + pulse * 1.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  },

  drawField(ctx, field, view) {
    if (field.kind === 'stickyBomb') drawBombField(ctx, field, view);
  }
};
