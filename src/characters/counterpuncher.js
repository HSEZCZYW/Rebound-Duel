import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import {
  TAU,
  applyKnockback,
  findTeleportLanding,
  resolveAttackOwner
} from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.counterpuncher;

function drawCounterBody(ctx, ball, view) {
  const R = ball.radius;
  const state = ball.state ?? {};
  const ready = Boolean(state.ready);
  const pulse = 0.5 + 0.5 * Math.sin((view?.fxTime ?? 0) * 6);
  const skill = ball.config?.skill ?? {};

  // 瞬移残影
  const afterimage = state.afterimage;
  if (afterimage && afterimage.timer > 0 && Number.isFinite(afterimage.x + afterimage.y)) {
    const duration = Math.max(0.05, Number(afterimage.duration) || 0.32);
    const alpha = Math.max(0, Math.min(1, afterimage.timer / duration));
    ctx.save();
    ctx.translate(afterimage.x - (Number(ball.x) || 0), afterimage.y - (Number(ball.y) || 0));
    ctx.globalAlpha = 0.42 * alpha;
    ctx.fillStyle = '#e29352';
    ctx.shadowColor = '#ff9c4a';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#ffe1b8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, R + (1 - alpha) * 10, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // 反击就绪：明显的呼吸光环 + 剩余窗口进度环
  if (ready) {
    const window = Math.max(0.05, Number(skill.readyWindow) || 1);
    const remaining = Math.max(0, Math.min(window, Number(state.readyRemaining) || 0));
    const ratio = remaining / window;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 156, 74, ${0.55 + pulse * 0.35})`;
    ctx.shadowColor = '#ff9c4a';
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(0, 0, R + 8 + pulse * 2.5, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = '#ffe1b8';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, R + 14, -Math.PI / 2, -Math.PI / 2 + TAU * ratio);
    ctx.stroke();
    // 就绪锐角标记
    ctx.fillStyle = '#fff0db';
    for (let i = 0; i < 3; i += 1) {
      const a = (view?.fxTime ?? 0) * 3 + (i * TAU) / 3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * (R + 8), Math.sin(a) * (R + 8), 2.4, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // 反击挥击闪光：从背后命中后朝目标方向划出弧光
  const strikeFlash = Math.max(0, Math.min(1, (Number(state.strikeFlash) || 0) / 0.3));
  if (strikeFlash > 0) {
    ctx.save();
    ctx.rotate(Number.isFinite(ball.facing) ? ball.facing : 0);
    ctx.globalAlpha = strikeFlash;
    ctx.strokeStyle = '#fff0db';
    ctx.shadowColor = '#ff9c4a';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, R + 14, -0.85, 0.85);
    ctx.stroke();
    ctx.strokeStyle = '#ff9c4a';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, R + 22, -0.65, 0.65);
    ctx.stroke();
    // 拳套冲击点
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(R + 26, 0, 4 + strikeFlash * 3, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.shadowColor = 'rgba(255, 176, 107, 0.8)';
  ctx.shadowBlur = ready ? 20 : 14;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#fff0db');
  body.addColorStop(0.32, '#f0a56b');
  body.addColorStop(0.72, '#8d4e29');
  body.addColorStop(1, '#3a1e0e');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 238, 216, 0.76)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 护腕与拳套徽记
  ctx.fillStyle = 'rgba(54, 28, 12, 0.64)';
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.54, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = ready ? '#ffe1b8' : 'rgba(255, 235, 210, 0.8)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, R * 0.04, R * 0.34, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-R * 0.34, -R * 0.08);
  ctx.lineTo(-R * 0.34, -R * 0.4);
  ctx.moveTo(0, -R * 0.3);
  ctx.lineTo(0, -R * 0.52);
  ctx.moveTo(R * 0.34, -R * 0.08);
  ctx.lineTo(R * 0.34, -R * 0.4);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.beginPath();
  ctx.ellipse(-R * 0.34, -R * 0.42, R * 0.25, R * 0.1, -0.55, 0, TAU);
  ctx.fill();
}

export const counterpuncherDefinition = {
  id: 'counterpuncher',
  name: '反击武者',
  title: '不动铁拳',
  role: '受击瞬移 · 背后反击',
  description: '技能冷却完成后进入仅持续 1 秒的「反击就绪」状态（无受击则窗口关闭并重新冷却）。窗口内受到一次实际非致命敌对伤害时先承受该伤害，随后消耗就绪状态瞬移到攻击者运动/面向方向的背后合法位置，打出 12 点近战反击并击退；冷却 3.0 秒，一次窗口只反击一次，致命伤害与失效来源安全处理。普攻保留 1.1 秒贴身快拳。',
  color: '#e29352',
  accent: '#ffe3c4',
  menuOrder: 17,
  hud: { detailLabel: '反击', detailText: '就绪窗口 1.0s · 瞬移背后反击 12 · 冷却 3.0s' },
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
    if (state.ready) {
      const window = Math.max(0.05, Number(skill.readyWindow) || 1);
      const remaining = Math.max(0, Math.min(window, Number(state.readyRemaining) || 0));
      return {
        state: 'active',
        label: `反击就绪 ${remaining.toFixed(1)}s`,
        fill: remaining / window
      };
    }
    const cooldown = Math.max(0, Number(entity.cooldown) || 0);
    if (cooldown > 0.015) {
      const max = Math.max(0.01, Number(skill.cooldown) || 2.6);
      return { state: 'cooldown', label: `冷却 ${cooldown.toFixed(1)}s`, fill: cooldown / max };
    }
    return { state: 'ready', label: '待机', fill: 1 };
  },

  createState() {
    return {
      ready: false,
      readyRemaining: 0,
      readyUntil: 0,
      windowCount: 0,
      expiredCount: 0,
      counters: 0,
      afterimage: null,
      strikeFlash: 0
    };
  },

  update(ctx, self, dt) {
    const skill = self.config.skill;
    const state = self.state;
    state.strikeFlash = Math.max(0, (Number(state.strikeFlash) || 0) - dt);
    if (state.afterimage) {
      state.afterimage.timer -= dt;
      if (state.afterimage.timer <= 0) state.afterimage = null;
    }

    if (state.ready) {
      const remaining = Math.max(0, state.readyUntil - ctx.time);
      state.readyRemaining = remaining;
      if (ctx.time >= state.readyUntil - EPS) {
        // 1 秒窗口内没有受到敌对实际攻击：窗口关闭并重新开始冷却。
        state.ready = false;
        state.readyRemaining = 0;
        state.expiredCount = (Number(state.expiredCount) || 0) + 1;
        self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
        ctx.emit('counterExpire', {
          sourceId: self.id,
          entityId: self.id,
          skillId: skill.id,
          x: self.x,
          y: self.y,
          color: skill.readyColor || skill.color
        });
      }
      return;
    }

    if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) return;
    if (self.cooldown > EPS) return;
    const window = Math.max(0.05, Number(skill.readyWindow) || 1);
    state.ready = true;
    state.readyRemaining = window;
    state.readyUntil = ctx.time + window;
    state.windowCount = (Number(state.windowCount) || 0) + 1;
    ctx.emit('counterReady', {
      sourceId: self.id,
      entityId: self.id,
      targetId: self.id,
      skillId: skill.id,
      x: self.x,
      y: self.y,
      window,
      color: skill.readyColor || skill.color
    });
  },

  /**
   * 通用受击钩子：1 秒就绪窗口内受到实际非致命敌对伤害才触发。
   * 先在造成反击伤害前消耗就绪状态与冷却，彻底避免同一次攻击多段伤害或双方反击递归。
   */
  onDamaged(ctx, self, info) {
    if (!info || !(info.amount > 0)) return;
    if (info.lethal) return; // 致命一击不可被事后瞬移取消
    if (ctx.finished || !self.alive) return;
    const state = self.state;
    const skill = self.config.skill;
    if (!state.ready) return;
    if (ctx.time >= state.readyUntil - EPS) return; // 窗口已到点关闭
    // 先消耗：后续同一攻击的多段伤害/连锁反击不会再次触发。
    state.ready = false;
    state.readyRemaining = 0;
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    // 处于抓取/眩晕等控制关系时保持既有控制关系，不瞬移也不反击。
    if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) return;
    const attacker = resolveAttackOwner(ctx, self, info.source);
    if (!attacker || !attacker.alive) return;
    const speed = Math.hypot(Number(attacker.vx) || 0, Number(attacker.vy) || 0);
    const forward = speed > 1e-6
      ? Math.atan2(attacker.vy, attacker.vx)
      : (Number.isFinite(attacker.facing) ? attacker.facing : 0);
    const behindAngle = forward + Math.PI;
    const backGap = Math.max(0, Number(skill.counterBackGap) || 8);
    const distance = attacker.radius + self.radius + backGap;
    const landing = findTeleportLanding(ctx, self, {
      fromX: attacker.x,
      fromY: attacker.y,
      idealAngle: behindAngle,
      distance,
      acceptRatio: 0.9,
      avoidOverlap: true
    });
    if (!landing || landing.overlap || !Number.isFinite(landing.x + landing.y)) {
      // 落点无效：安全消耗就绪与冷却，不凭空造成伤害。
      return;
    }
    const fromX = self.x;
    const fromY = self.y;
    self.x = landing.x;
    self.y = landing.y;
    self.facing = Math.atan2(attacker.y - self.y, attacker.x - self.x);
    const selfSpeed = Math.max(Number(self.baseSpeed) || 0, Math.hypot(self.vx || 0, self.vy || 0));
    if (selfSpeed > 0) {
      self.vx = Math.cos(self.facing) * selfSpeed;
      self.vy = Math.sin(self.facing) * selfSpeed;
    }
    const afterimageDuration = Math.max(0.08, Number(skill.afterimageDuration) || 0.32);
    state.counters = (Number(state.counters) || 0) + 1;
    state.afterimage = { x: fromX, y: fromY, timer: afterimageDuration, duration: afterimageDuration };
    state.strikeFlash = 0.3;
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'counter',
      x: landing.x,
      y: landing.y,
      fromX,
      fromY,
      targetId: attacker.id,
      color: skill.counterColor || skill.color
    });
    ctx.emit('counterBlink', {
      sourceId: self.id,
      targetId: attacker.id,
      skillId: skill.id,
      fromX,
      fromY,
      x: landing.x,
      y: landing.y,
      attackerX: attacker.x,
      attackerY: attacker.y,
      distance: landing.moved,
      color: skill.counterColor || skill.color
    });
    const amount = Math.max(0, Number(skill.counterDamage) || 0);
    if (!(amount > 0) || !attacker.alive) return;
    ctx.emit('hit', {
      sourceId: self.id,
      targetId: attacker.id,
      targetType: attacker.isSummon ? 'summon' : 'fighter',
      ownerId: attacker.id,
      skillId: skill.id,
      kind: 'counterStrike',
      attackType: 'skill',
      amount,
      x: attacker.x,
      y: attacker.y
    });
    const dealt = ctx.dealDamage(self, attacker, amount, {
      skillId: skill.id,
      kind: 'counterStrike',
      attackType: 'skill',
      label: skill.name,
      color: skill.counterColor || skill.color
    });
    if (dealt > 0 && attacker.alive) {
      applyKnockback(attacker, attacker.x - self.x, attacker.y - self.y, Number(skill.counterKnockback) || 0);
    }
  },

  draw(ctx, ball, view) {
    drawCounterBody(ctx, ball, view);
  }
};
