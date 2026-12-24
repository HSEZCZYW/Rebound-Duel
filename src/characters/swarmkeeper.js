import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS, turnToward } from '../physics/circles.js';
import { TAU, angleBetween, clampToArena } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.swarmkeeper;

function drawSwarmkeeperBody(ctx, ball, view) {
  const R = ball.radius;
  const pulse = 0.5 + 0.5 * Math.sin(view.fxTime * 4.2);
  ctx.save();
  ctx.shadowColor = 'rgba(255, 210, 63, 0.8)';
  ctx.shadowBlur = 14 + pulse * 4;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#fff8d6');
  body.addColorStop(0.32, '#ffd23f');
  body.addColorStop(0.72, '#9b7018');
  body.addColorStop(1, '#3d2a07');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 247, 214, 0.78)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 蜂巢六边形徽记
  ctx.strokeStyle = 'rgba(62, 40, 6, 0.7)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let i = 0; i <= 6; i += 1) {
    const a = (i * TAU) / 6 + Math.PI / 6;
    const x = Math.cos(a) * R * 0.48;
    const y = Math.sin(a) * R * 0.48;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 6; i += 1) {
    const a = (i * TAU) / 6 + Math.PI / 6;
    const x = Math.cos(a) * R * 0.22;
    const y = Math.sin(a) * R * 0.22;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  // 小翅膀
  ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.beginPath();
  ctx.ellipse(-R * 0.2, -R * 0.78, R * 0.34, R * 0.16, -0.5, 0, TAU);
  ctx.ellipse(R * 0.2, -R * 0.78, R * 0.34, R * 0.16, 0.5, 0, TAU);
  ctx.fill();
}

function drawBee(ctx, field, view) {
  const r = field.radius;
  const angle = Number(field.data?.angle) || 0;
  const flap = Math.sin(view.fxTime * 36 + (Number(field.data?.phase) || 0));
  ctx.save();
  ctx.rotate(angle);
  ctx.shadowColor = 'rgba(255, 210, 63, 0.9)';
  ctx.shadowBlur = 10;
  // 翅膀
  ctx.fillStyle = `rgba(228, 245, 255, ${0.55 + Math.abs(flap) * 0.35})`;
  ctx.save();
  ctx.rotate(-0.35 + flap * 0.25);
  ctx.beginPath();
  ctx.ellipse(-1, -r * 0.95, r * 0.8, r * 0.34, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.rotate(0.35 - flap * 0.25);
  ctx.beginPath();
  ctx.ellipse(-1, r * 0.95, r * 0.8, r * 0.34, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  // 蜂身
  const grad = ctx.createLinearGradient(-r, 0, r, 0);
  grad.addColorStop(0, '#ffd95e');
  grad.addColorStop(0.6, '#ffb82e');
  grad.addColorStop(1, '#9e6410');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.15, r * 0.82, 0, 0, TAU);
  ctx.fill();
  // 黑色条纹
  ctx.strokeStyle = 'rgba(45, 28, 6, 0.82)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(r * 0.18, -r * 0.76);
  ctx.lineTo(r * 0.18, r * 0.76);
  ctx.moveTo(r * 0.52, -r * 0.62);
  ctx.lineTo(r * 0.52, r * 0.62);
  ctx.stroke();
  // 尾刺
  ctx.fillStyle = '#3a2607';
  ctx.beginPath();
  ctx.moveTo(-r * 1.05, 0);
  ctx.lineTo(-r * 1.65, -r * 0.2);
  ctx.lineTo(-r * 1.65, r * 0.2);
  ctx.closePath();
  ctx.fill();
  // 眼睛
  ctx.fillStyle = '#fff9dc';
  ctx.beginPath();
  ctx.arc(r * 0.7, -r * 0.22, r * 0.2, 0, TAU);
  ctx.arc(r * 0.7, r * 0.22, r * 0.2, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export const swarmkeeperDefinition = {
  id: 'swarmkeeper',
  name: '蜂群使',
  title: '蜂巢召唤者',
  role: '召唤蜂群 · 追踪消耗',
  description: '召唤限时蜂群追击敌人并持续蜇刺（半伤规则：蜇刺 1.5、远程普攻 1）；场上最多同时存在 4 只，每只 6 HP 可被击杀，寿命 5 秒。',
  color: '#f0bd2f',
  accent: '#fff3c4',
  menuOrder: 16,
  hud: { detailLabel: '蜂群', detailText: '最多 4 只 · 每只 6 HP · 存活 5s · 蜇刺 1.5 / 普攻 1' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { spawned: 0 };
  },

  update(ctx, self) {
    const skill = self.config.skill;
    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > EPS) return;
    const maxSwarm = Math.max(1, Math.floor(Number(skill.maxSwarm) || 4));
    const active = ctx.fieldsOf(self.id, 'swarmUnit').length;
    const slots = maxSwarm - active;
    if (slots <= 0) return;
    const perCast = Math.max(1, Math.floor(Number(skill.spawnCount) || 2));
    const count = Math.min(perCast, slots);
    const unitSpeed = Math.max(1, Number(skill.unitSpeed) || 265);
    const unitRadius = Math.max(2, Number(skill.unitRadius) || 7);
    const unitMaxHp = Math.max(1, Number(skill.unitMaxHp) || 6);
    const steerRate = Math.max(0.1, Number(skill.steerRate) || 7);
    const stingInterval = Math.max(0.1, Number(skill.stingInterval) || 0.6);
    const baseAngle = self.facing;
    for (let i = 0; i < count; i += 1) {
      const a = baseAngle + (i - (count - 1) / 2) * 0.7;
      const start = clampToArena(
        ctx,
        self.x + Math.cos(a) * (self.radius + 4),
        self.y + Math.sin(a) * (self.radius + 4),
        unitRadius + 2
      );
      ctx.spawnField({
        kind: 'swarmUnit',
        sourceId: self.id,
        x: start.x,
        y: start.y,
        vx: Math.cos(a) * unitSpeed,
        vy: Math.sin(a) * unitSpeed,
        radius: unitRadius,
        maxHp: unitMaxHp,
        hp: unitMaxHp,
        damageable: true,
        lifetime: Math.max(0.3, Number(skill.unitLifetime) || 5),
        data: {
          angle: a,
          stingTimer: 0.15,
          phase: i * 1.7 + ctx.time * 3,
          color: skill.color
        },
        onUpdate(fieldCtx, unit, dt) {
          const owner = fieldCtx.getEntity(unit.sourceId);
          if (!owner || !owner.alive) return;
          const data = unit.data;
          data.stingTimer = Math.max(0, (Number(data.stingTimer) || 0) - dt);
          const enemies = fieldCtx.opponents(owner);
          let target = null;
          let best = Infinity;
          for (const enemy of enemies) {
            const d = Math.hypot(enemy.x - unit.x, enemy.y - unit.y);
            if (d < best) {
              best = d;
              target = enemy;
            }
          }
          if (target) {
            const desired = angleBetween(unit.x, unit.y, target.x, target.y, data.angle);
            data.angle = turnToward(Number(data.angle) || 0, desired, steerRate * dt);
          }
          unit.vx = Math.cos(data.angle) * unitSpeed;
          unit.vy = Math.sin(data.angle) * unitSpeed;
          unit.x += unit.vx * dt;
          unit.y += unit.vy * dt;
          if (typeof fieldCtx.arena.constrainBall === 'function') {
            fieldCtx.arena.constrainBall(unit, unit.radius, fieldCtx.arenaContext);
          }
          data.angle = Math.atan2(unit.vy, unit.vx);
          if (!target) return;
          const reach = target.radius + unit.radius + 5;
          if (Math.hypot(target.x - unit.x, target.y - unit.y) > reach) return;
          if (data.stingTimer > 0) return;
          const damage = Number(skill.stingDamage) || 0;
          const dealt = fieldCtx.dealDamage(owner, target, damage, {
            skillId: skill.id,
            kind: 'swarm',
            attackType: 'skill',
            label: skill.name,
            color: skill.color
          });
          if (dealt <= 0) {
            data.stingTimer = 0.15;
            return;
          }
          data.stingTimer = stingInterval;
          fieldCtx.emit('hit', {
            sourceId: owner.id,
            targetId: target.id,
            skillId: skill.id,
            kind: 'swarm',
            attackType: 'skill',
            amount: damage,
            x: target.x,
            y: target.y
          });
        }
      });
    }
    self.state.spawned += count;
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'summon',
      count,
      x: self.x,
      y: self.y,
      color: skill.color
    });
  },

  draw(ctx, ball, view) {
    drawSwarmkeeperBody(ctx, ball, view);
  },

  drawField(ctx, field, view) {
    if (field.kind === 'swarmUnit') drawBee(ctx, field, view);
  }
};
