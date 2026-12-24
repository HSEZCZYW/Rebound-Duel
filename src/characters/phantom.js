import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS, segmentPointDistanceSq } from '../physics/circles.js';
import {
  TAU,
  angleBetween,
  applyKnockback,
  removeStatusesOfType,
  setVelocityAngle
} from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.phantom;

function endPhase(ctx, self, cooldown) {
  removeStatusesOfType(ctx, self, 'phantomEvade');
  removeStatusesOfType(ctx, self, 'phantomDash');
  self.state.phase = 'idle';
  self.state.timer = 0;
  self.state.hit = false;
  self.cooldown = Math.max(0, Number(cooldown) || 0);
  if (self.alive) setVelocityAngle(self, self.facing, self.baseSpeed);
}

function startDash(ctx, self, enemy, skill) {
  removeStatusesOfType(ctx, self, 'phantomEvade');
  if (!enemy) {
    endPhase(ctx, self, 0.4);
    return;
  }
  const angle = angleBetween(self.x, self.y, enemy.x, enemy.y, self.facing);
  self.state.phase = 'dash';
  self.state.timer = Math.max(0.05, Number(skill.dashDuration) || 0.22);
  self.state.angle = angle;
  self.state.hit = false;
  self.facing = angle;
  const speed = Math.max(1, Number(skill.dashSpeed) || 760);
  self.vx = Math.cos(angle) * speed;
  self.vy = Math.sin(angle) * speed;
  ctx.applyStatus(self, {
    type: 'phantomDash',
    label: skill.name,
    sourceId: self.id,
    duration: self.state.timer + 0.15,
    speedCapMultiplier: Number(skill.dashSpeedCapMultiplier) || 3.4,
    color: skill.color
  });
  ctx.emit('phantomDash', {
    entityId: self.id,
    characterId: self.characterId,
    skillId: skill.id,
    x: self.x,
    y: self.y,
    angle,
    color: skill.color
  });
}

function drawPhantom(ctx, ball, view) {
  const R = ball.radius;
  const state = ball.state ?? {};
  const evading = state.phase === 'evade';
  const dashing = state.phase === 'dash';
  ctx.save();
  if (evading) {
    ctx.globalAlpha = 0.36 + 0.16 * Math.sin(view.fxTime * 18);
  }
  ctx.shadowColor = 'rgba(178, 141, 255, 0.9)';
  ctx.shadowBlur = evading ? 24 : dashing ? 22 : 14;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.08);
  body.addColorStop(0, '#eadfff');
  body.addColorStop(0.3, '#a47dff');
  body.addColorStop(0.7, '#4a2a9c');
  body.addColorStop(1, '#1a0f3d');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = evading ? 'rgba(226, 212, 255, 0.7)' : 'rgba(230, 218, 255, 0.62)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash(evading ? [4, 4] : []);
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  // 兜帽与发光双眼
  ctx.fillStyle = 'rgba(22, 10, 54, 0.72)';
  ctx.beginPath();
  ctx.arc(0, -R * 0.08, R * 0.56, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#f6eaff';
  ctx.shadowColor = '#c9a8ff';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.ellipse(-R * 0.22, -R * 0.06, R * 0.11, R * 0.06, -0.25, 0, TAU);
  ctx.ellipse(R * 0.22, -R * 0.06, R * 0.11, R * 0.06, 0.25, 0, TAU);
  ctx.fill();
  ctx.restore();

  if (dashing) {
    ctx.save();
    ctx.rotate(state.angle ?? ball.facing);
    ctx.strokeStyle = 'rgba(236, 224, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(-R * 2.2, i * R * 0.52);
      ctx.lineTo(-R * 0.7, i * R * 0.32);
      ctx.stroke();
    }
    // 突刺匕首弧光
    ctx.strokeStyle = '#f3e9ff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(R * 0.45, 0, R * 0.95 + 8, -0.85, 0.85);
    ctx.stroke();
    ctx.restore();
  }
}

export const phantomDefinition = {
  id: 'phantom',
  name: '幻影刺客',
  title: '虚影之刃',
  role: '虚化闪避 · 突进斩杀',
  description: '短暂进入虚化状态闪避所有伤害，随后锁定敌人高速突进并打出高额近战一击。',
  color: '#9b78f0',
  accent: '#ecdeff',
  menuOrder: 12,
  hud: { detailLabel: '虚影', detailText: '虚化 0.45s 后突进 18 伤害' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { phase: 'idle', timer: 0, angle: 0, hit: false, strikes: 0 };
  },

  update(ctx, self, dt) {
    const skill = self.config.skill;
    const state = self.state;

    if (state.phase !== 'idle' && ctx.isSkillBlocked(self)) {
      endPhase(ctx, self, 0.6);
      return;
    }

    if (state.phase === 'evade') {
      state.timer -= dt;
      if (state.timer <= 0) {
        const enemy = ctx.opponent(self);
        startDash(ctx, self, enemy, skill);
      }
      return;
    }

    if (state.phase === 'dash') {
      state.timer -= dt;
      const angle = state.angle;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const speed = Math.max(1, Number(skill.dashSpeed) || 760);
      self.facing = angle;
      self.vx = cos * speed;
      self.vy = sin * speed;
      if (!state.hit) {
        const reach = self.radius + Math.max(0, Number(skill.strikeReach) || 12);
        const hitRadius = Math.max(1, Number(skill.strikeRadius) || 10);
        for (const enemy of ctx.hostileTargets(self)) {
          if (!enemy.alive) continue;
          const allowed = enemy.radius + hitRadius;
          const d2 = segmentPointDistanceSq(
            self.x, self.y,
            self.x + cos * reach, self.y + sin * reach,
            enemy.x, enemy.y
          );
          if (d2 > allowed * allowed) continue;
          state.hit = true;
          state.strikes += 1;
          ctx.emit('hit', {
            sourceId: self.id,
            targetId: enemy.id,
            skillId: skill.id,
            kind: 'phantom',
            amount: skill.damage,
            x: enemy.x,
            y: enemy.y
          });
          const dealt = ctx.dealDamage(self, enemy, Number(skill.damage), {
            skillId: skill.id,
            kind: 'phantom',
            label: skill.name,
            color: skill.color
          });
          if (dealt > 0 && enemy.alive) {
            applyKnockback(enemy, cos, sin, Number(skill.knockback));
          }
          endPhase(ctx, self, skill.cooldown);
          break;
        }
      }
      if (state.phase === 'dash' && state.timer <= 0) {
        endPhase(ctx, self, skill.cooldown);
      }
      return;
    }

    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > EPS) return;
    if (!ctx.opponent(self)) return;
    const duration = Math.max(0.1, Number(skill.evadeDuration) || 0.45);
    state.phase = 'evade';
    state.timer = duration;
    state.hit = false;
    ctx.applyStatus(self, {
      type: 'phantomEvade',
      label: '虚化',
      sourceId: self.id,
      duration: duration + 0.05,
      invulnerable: true,
      moveMultiplier: Number(skill.evadeMoveMultiplier) || 0.85,
      color: skill.color
    });
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'evade',
      x: self.x,
      y: self.y,
      color: skill.color
    });
  },

  draw(ctx, ball, view) {
    drawPhantom(ctx, ball, view);
  }
};
