import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import { TAU, findTeleportLanding, resolveAttackOwner } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.stormcaller;

function drawLightningGlyph(ctx, R, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#ffe45c';
  ctx.shadowColor = '#ffe066';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(R * 0.08, -R * 0.22);
  ctx.lineTo(-R * 0.22, R * 0.24);
  ctx.lineTo(-R * 0.02, R * 0.24);
  ctx.lineTo(-R * 0.16, R * 0.66);
  ctx.lineTo(R * 0.28, R * 0.1);
  ctx.lineTo(R * 0.06, R * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawStormBody(ctx, ball, view) {
  const R = ball.radius;
  const state = ball.state ?? {};
  const fxTime = view?.fxTime ?? 0;
  const pulse = 0.5 + 0.5 * Math.sin(fxTime * 5.2);

  // 闪电瞬移残影：短暂停留在起点并渐隐
  const afterimage = state.afterimage;
  if (afterimage && afterimage.timer > 0 && Number.isFinite(afterimage.x + afterimage.y)) {
    const duration = Math.max(0.05, Number(afterimage.duration) || 0.34);
    const alpha = Math.max(0, Math.min(1, afterimage.timer / duration));
    ctx.save();
    ctx.translate(afterimage.x - (Number(ball.x) || 0), afterimage.y - (Number(ball.y) || 0));
    ctx.globalAlpha = 0.5 * alpha;
    ctx.fillStyle = '#6d6bf0';
    ctx.shadowColor = '#ffe066';
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#fff07a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, R * (1 + (1 - alpha) * 0.4), 0, TAU);
    ctx.stroke();
    drawLightningGlyph(ctx, R, 0.8 * alpha);
    ctx.restore();
  }

  // 触发瞬间的电弧环
  const flash = Math.max(0, Math.min(1, (Number(state.flashTimer) || 0) / 0.3));
  if (flash > 0) {
    ctx.save();
    ctx.globalAlpha = flash;
    ctx.strokeStyle = '#fff8c9';
    ctx.shadowColor = '#ffe066';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, R + 6 + (1 - flash) * 26, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // 就绪提示：环绕的细小电弧
  const ready = ball.alive && Number(ball.cooldown) <= EPS;
  if (ready) {
    ctx.save();
    ctx.globalAlpha = 0.5 + pulse * 0.3;
    ctx.strokeStyle = '#fff07a';
    ctx.shadowColor = '#ffe066';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i += 1) {
      const a = fxTime * 2.4 + (i * TAU) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (R + 5), Math.sin(a) * (R + 5));
      ctx.lineTo(Math.cos(a + 0.18) * (R + 10), Math.sin(a + 0.18) * (R + 10));
      ctx.lineTo(Math.cos(a + 0.3) * (R + 5), Math.sin(a + 0.3) * (R + 5));
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.shadowColor = 'rgba(255, 224, 102, 0.85)';
  ctx.shadowBlur = 14 + pulse * 5;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#fff4c2');
  body.addColorStop(0.3, '#8b8cf5');
  body.addColorStop(0.72, '#3c3a9e');
  body.addColorStop(1, '#151442');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(244, 238, 255, 0.7)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 云团与闪电徽记
  ctx.fillStyle = 'rgba(20, 19, 64, 0.62)';
  ctx.beginPath();
  ctx.arc(-R * 0.3, -R * 0.1, R * 0.34, 0, TAU);
  ctx.arc(R * 0.02, -R * 0.28, R * 0.36, 0, TAU);
  ctx.arc(R * 0.36, -R * 0.04, R * 0.32, 0, TAU);
  ctx.fill();
  drawLightningGlyph(ctx, R, 1);
}

export const stormcallerDefinition = {
  id: 'stormcaller',
  name: '雷术师',
  title: '引雷祭司',
  role: '雷弹远程 · 受伤闪移',
  description: '远程发射真实雷弹（5 伤害 / 0.75 秒 / 速度 520 / 射程 480，可被拦截）；技能改为被动「雷闪瞬移」：冷却就绪时受到一次实际非致命敌对伤害，立即向远离攻击者方向瞬移约 175 并进入 2.2 秒冷却，闪电连接起点与落点，已有弹道照常运动，致命一击不可被取消。',
  color: '#6d6bf0',
  accent: '#fff07a',
  menuOrder: 9,
  hud: { detailLabel: '雷闪', detailText: '雷弹 5 · 受伤瞬移 175 · 冷却 2.2s' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  getSkillHud(entity) {
    const cooldown = Math.max(0, Number(entity.cooldown) || 0);
    const skill = entity.config?.skill ?? {};
    const max = Math.max(0.01, Number(skill.cooldown) || 2.5);
    if (cooldown > 0.015) {
      return { state: 'cooldown', label: `冷却 ${cooldown.toFixed(1)}s`, fill: cooldown / max };
    }
    return { state: 'ready', label: '雷闪就绪', fill: 1 };
  },

  createState() {
    return { blinks: 0, afterimage: null, flashTimer: 0 };
  },

  update(ctx, self, dt) {
    const state = self.state;
    state.flashTimer = Math.max(0, (Number(state.flashTimer) || 0) - dt);
    if (state.afterimage) {
      state.afterimage.timer -= dt;
      if (state.afterimage.timer <= 0) state.afterimage = null;
    }
  },

  /**
   * 通用受击钩子：只有冷却就绪、实际非致命敌对伤害才触发瞬移。
   * 先承受本次伤害（致命伤 lethal 直接不触发），再消耗独立冷却并位移。
   */
  onDamaged(ctx, self, info) {
    if (!info || !(info.amount > 0)) return;
    if (info.lethal) return;
    if (ctx.finished || !self.alive) return;
    if (self.cooldown > EPS) return;
    // 被抓取/钉住/眩晕时保持既有控制关系，不瞬移，也不消耗冷却。
    if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) return;
    const skill = self.config.skill;
    const state = self.state;
    const attacker = resolveAttackOwner(ctx, self, info.source);
    let idealAngle = NaN;
    if (attacker && Number.isFinite(attacker.x) && Number.isFinite(attacker.y)) {
      idealAngle = Math.atan2(self.y - attacker.y, self.x - attacker.x);
    }
    if (!Number.isFinite(idealAngle)) {
      // 攻击者不存在/已失效：远离最近的存活对手；没有对手时取背向安全方向。
      let nearest = null;
      let best = Infinity;
      for (const other of ctx.opponents(self)) {
        if (!other || !other.alive) continue;
        const d = Math.hypot(other.x - self.x, other.y - self.y);
        if (d < best) {
          best = d;
          nearest = other;
        }
      }
      if (nearest) idealAngle = Math.atan2(self.y - nearest.y, self.x - nearest.x);
      else idealAngle = (Number.isFinite(self.facing) ? self.facing : 0) + Math.PI;
    }
    const distance = Math.max(20, Number(skill.blinkDistance) || 160);
    const minRatio = Math.max(0, Math.min(1, Number(skill.minLandingRatio) || 0.55));
    const landing = findTeleportLanding(ctx, self, {
      fromX: self.x,
      fromY: self.y,
      idealAngle,
      distance,
      acceptRatio: 0.87,
      avoidOverlap: true
    });
    if (!landing || landing.overlap || !(landing.moved >= distance * minRatio - 1e-9)) {
      // 没有合法落点：安全放弃本次瞬移，保持冷却就绪。
      return;
    }
    const fromX = self.x;
    const fromY = self.y;
    self.x = landing.x;
    self.y = landing.y;
    const travelAngle = Number.isFinite(landing.angle) ? landing.angle : idealAngle;
    const speed = Math.max(Number(self.baseSpeed) || 0, Math.hypot(self.vx || 0, self.vy || 0));
    self.facing = travelAngle;
    if (speed > 0) {
      self.vx = Math.cos(travelAngle) * speed;
      self.vy = Math.sin(travelAngle) * speed;
    }
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    const afterimageDuration = Math.max(0.08, Number(skill.afterimageDuration) || 0.34);
    state.blinks = (Number(state.blinks) || 0) + 1;
    state.afterimage = { x: fromX, y: fromY, timer: afterimageDuration, duration: afterimageDuration };
    state.flashTimer = 0.3;
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'blink',
      x: landing.x,
      y: landing.y,
      fromX,
      fromY,
      distance: landing.moved,
      color: skill.color
    });
    ctx.emit('lightningBlink', {
      sourceId: self.id,
      skillId: skill.id,
      fromX,
      fromY,
      x: landing.x,
      y: landing.y,
      distance: landing.moved,
      cooldown: self.cooldown,
      color: skill.color
    });
  },

  draw(ctx, ball, view) {
    drawStormBody(ctx, ball, view);
  }
};
