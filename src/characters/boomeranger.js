import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import { TAU, angleBetween, applyKnockback } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.boomeranger;

function drawBoomerangerBody(ctx, ball) {
  const R = ball.radius;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 200, 87, 0.8)';
  ctx.shadowBlur = 15;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#fff5d1');
  body.addColorStop(0.32, '#ffcb63');
  body.addColorStop(0.7, '#2e9e97');
  body.addColorStop(1, '#0f4b4b');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 248, 222, 0.78)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 回旋镖徽记
  ctx.save();
  ctx.rotate(ball.facing + Math.PI / 2);
  ctx.strokeStyle = 'rgba(20, 73, 73, 0.72)';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-R * 0.48, -R * 0.36);
  ctx.quadraticCurveTo(0, R * 0.1, R * 0.48, -R * 0.36);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 240, 190, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.beginPath();
  ctx.ellipse(-R * 0.34, -R * 0.4, R * 0.26, R * 0.12, -0.55, 0, TAU);
  ctx.fill();
}

export const boomerangerDefinition = {
  id: 'boomeranger',
  name: '回旋猎手',
  title: '折返镖客',
  role: '往返打击 · 双段命中',
  description: '投出回旋镖，飞出与折返两个阶段各可命中敌人一次，随后自动飞回手中。',
  color: '#e7b93e',
  accent: '#d9fffb',
  menuOrder: 10,
  hud: { detailLabel: '回旋镖', detailText: '去程/回程各命中一次' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { throws: 0 };
  },

  update(ctx, self) {
    const skill = self.config.skill;
    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > EPS) return;
    const maxActive = Math.max(1, Math.floor(Number(skill.maxActive) || 1));
    if (ctx.fieldsOf(self.id, 'boomerang').length >= maxActive) return;
    const enemy = ctx.opponent(self);
    if (!enemy) return;
    const angle = angleBetween(self.x, self.y, enemy.x, enemy.y, self.facing);
    const hitRadius = Math.max(3, Number(skill.hitRadius) || 13);
    const outSpeed = Math.max(1, Number(skill.outSpeed) || 430);
    const field = ctx.spawnField({
      kind: 'boomerang',
      sourceId: self.id,
      x: self.x + Math.cos(angle) * (self.radius + hitRadius * 0.4),
      y: self.y + Math.sin(angle) * (self.radius + hitRadius * 0.4),
      vx: Math.cos(angle) * outSpeed,
      vy: Math.sin(angle) * outSpeed,
      radius: hitRadius,
      lifetime: Math.max(0.5, Number(skill.lifetime) || 3),
      data: {
        phase: 'out',
        hitOut: new Set(),
        hitBack: new Set(),
        spin: angle,
        outDuration: Math.max(0.1, Number(skill.outDuration) || 0.5),
        returnSpeed: Math.max(1, Number(skill.returnSpeed) || 430),
        damage: Number(skill.damage) || 0,
        knockback: Number(skill.knockback) || 0,
        color: skill.color
      },
      onUpdate(fieldCtx, dart, dt) {
        const owner = fieldCtx.getEntity(dart.sourceId);
        if (!owner || !owner.alive) return;
        const data = dart.data;
        data.spin += dt * 15;
        if (data.phase === 'out') {
          dart.x += dart.vx * dt;
          dart.y += dart.vy * dt;
          if (typeof fieldCtx.arena.constrainBall === 'function') {
            fieldCtx.arena.constrainBall(dart, dart.radius, fieldCtx.arenaContext);
          }
          if (dart.age + 1e-9 >= data.outDuration) {
            data.phase = 'back';
            const dx = owner.x - dart.x;
            const dy = owner.y - dart.y;
            const len = Math.hypot(dx, dy) || 1;
            dart.vx = (dx / len) * data.returnSpeed;
            dart.vy = (dy / len) * data.returnSpeed;
            fieldCtx.emit('boomerangTurn', {
              sourceId: owner.id,
              fieldId: dart.id,
              x: dart.x,
              y: dart.y,
              color: data.color
            });
          }
        } else {
          const dx = owner.x - dart.x;
          const dy = owner.y - dart.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= owner.radius + dart.radius + 2) {
            fieldCtx.removeField(dart, 'returned');
            return;
          }
          if (dist > 1e-6) {
            dart.vx = (dx / dist) * data.returnSpeed;
            dart.vy = (dy / dist) * data.returnSpeed;
          }
          dart.x += dart.vx * dt;
          dart.y += dart.vy * dt;
          if (dart.age + 1e-9 >= dart.lifetime - 0.05) {
            fieldCtx.removeField(dart, 'returned');
            return;
          }
        }
        const hitSet = data.phase === 'out' ? data.hitOut : data.hitBack;
        for (const enemy of fieldCtx.hostileTargets(owner)) {
          if (!enemy.alive || hitSet.has(enemy.id)) continue;
          const reach = enemy.radius + dart.radius;
          if ((enemy.x - dart.x) ** 2 + (enemy.y - dart.y) ** 2 > reach * reach) continue;
          hitSet.add(enemy.id);
          fieldCtx.emit('hit', {
            sourceId: owner.id,
            targetId: enemy.id,
            skillId: skill.id,
            kind: 'boomerang',
            phase: data.phase,
            amount: data.damage,
            x: enemy.x,
            y: enemy.y
          });
          const dealt = fieldCtx.dealDamage(owner, enemy, data.damage, {
            skillId: skill.id,
            kind: 'boomerang',
            phase: data.phase,
            label: skill.name,
            color: data.color
          });
          if (dealt > 0 && enemy.alive) {
            const speed = Math.hypot(dart.vx, dart.vy) || 1;
            applyKnockback(enemy, dart.vx / speed, dart.vy / speed, data.knockback);
          }
          if (fieldCtx.finished) return;
        }
      }
    });
    if (!field) return;
    self.state.throws += 1;
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'throw',
      x: self.x,
      y: self.y,
      color: skill.color
    });
  },

  draw(ctx, ball) {
    drawBoomerangerBody(ctx, ball);
  },

  drawField(ctx, field, view) {
    const data = field.data ?? {};
    const r = field.radius;
    const spin = Number(data.spin) || 0;
    ctx.save();
    ctx.rotate(spin);
    ctx.shadowColor = 'rgba(255, 200, 87, 0.9)';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = data.phase === 'back' ? '#fff0b0' : '#ffe07a';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.72);
    ctx.quadraticCurveTo(0, r * 0.24, r, -r * 0.72);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(40, 137, 133, 0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff7d6';
    ctx.beginPath();
    ctx.arc(-r, -r * 0.72, 2.2, 0, TAU);
    ctx.arc(r, -r * 0.72, 2.2, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.rotate(spin * 0.6);
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r + 6, 0.3 + Math.sin(view.fxTime * 11) * 0.15, 2.5);
    ctx.stroke();
    ctx.restore();
  }
};
