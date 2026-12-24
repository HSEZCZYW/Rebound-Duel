import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import { sweepPointCircle } from '../physics/sweep.js';
import { TAU, applyKnockback } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.guardian;

function drawShieldEmblem(ctx, R, scale = 1) {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(0, -R * 0.62);
  ctx.lineTo(R * 0.48, -R * 0.36);
  ctx.lineTo(R * 0.4, R * 0.32);
  ctx.lineTo(0, R * 0.68);
  ctx.lineTo(-R * 0.4, R * 0.32);
  ctx.lineTo(-R * 0.48, -R * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -R * 0.42);
  ctx.lineTo(0, R * 0.44);
  ctx.moveTo(-R * 0.28, 0);
  ctx.lineTo(R * 0.28, 0);
  ctx.stroke();
  ctx.restore();
}

function drawGuardianBody(ctx, ball, view) {
  const R = ball.radius;
  const state = ball.state ?? {};
  const active = Boolean(state.shieldActive);
  const castFlash = Math.max(0, Math.min(1, (Number(state.castFlash) || 0) / 0.3));
  const bashFlash = Math.max(0, Math.min(1, (Number(state.bashFlash) || 0) / 0.26));
  const blockFlash = Math.max(0, Math.min(1, (Number(state.blockFlash) || 0) / 0.28));
  const pulse = 0.5 + 0.5 * Math.sin((view?.fxTime ?? 0) * 5.4);

  if (active) {
    ctx.save();
    ctx.globalAlpha = 0.28 + pulse * 0.16 + blockFlash * 0.4;
    const aura = ctx.createRadialGradient(0, 0, R * 0.7, 0, 0, R + 16);
    aura.addColorStop(0, 'rgba(111, 214, 255, 0)');
    aura.addColorStop(0.65, 'rgba(111, 214, 255, 0.5)');
    aura.addColorStop(1, 'rgba(111, 214, 255, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, R + 16, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.shadowColor = 'rgba(111, 214, 255, 0.8)';
  ctx.shadowBlur = active ? 22 : 14;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#e6f8ff');
  body.addColorStop(0.32, '#69bfe8');
  body.addColorStop(0.72, '#2f6f9e');
  body.addColorStop(1, '#152f4d');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  // 加厚金属外圈与铆钉
  ctx.strokeStyle = 'rgba(226, 246, 255, 0.85)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 1.2, 0, TAU);
  ctx.stroke();
  ctx.save();
  ctx.rotate((view?.fxTime ?? 0) * 0.35);
  ctx.fillStyle = 'rgba(230, 248, 255, 0.9)';
  for (let i = 0; i < 6; i += 1) {
    const a = (i * TAU) / 6;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * (R - 4.2), Math.sin(a) * (R - 4.2), 1.7, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  // 盾牌徽记（金属质感）
  ctx.fillStyle = 'rgba(15, 42, 68, 0.7)';
  ctx.strokeStyle = active ? '#d8f5ff' : 'rgba(193, 238, 255, 0.85)';
  ctx.lineWidth = 2;
  drawShieldEmblem(ctx, R);
  // 肩甲高光
  ctx.fillStyle = 'rgba(240, 252, 255, 0.3)';
  ctx.beginPath();
  ctx.ellipse(-R * 0.34, -R * 0.42, R * 0.26, R * 0.12, -0.55, 0, TAU);
  ctx.fill();
  // 手持实体金属盾（面向朝向）
  ctx.save();
  ctx.rotate(ball.facing + Math.PI / 2);
  ctx.translate(0, -R * 0.92);
  ctx.fillStyle = active ? '#cfefff' : '#8fc6e0';
  ctx.strokeStyle = '#11324e';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-R * 0.42, -R * 0.34);
  ctx.quadraticCurveTo(0, -R * 0.5, R * 0.42, -R * 0.34);
  ctx.lineTo(R * 0.34, R * 0.24);
  ctx.quadraticCurveTo(0, R * 0.56, -R * 0.34, R * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(20, 60, 92, 0.55)';
  ctx.beginPath();
  ctx.arc(0, -R * 0.02, R * 0.12, 0, TAU);
  ctx.fill();
  ctx.restore();

  // 展开瞬间的扩张环与盾击脉冲
  if (castFlash > 0) {
    ctx.save();
    ctx.globalAlpha = castFlash;
    ctx.strokeStyle = '#d8f5ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, R + 8 + (1 - castFlash) * 26, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
  if (bashFlash > 0) {
    ctx.save();
    ctx.globalAlpha = bashFlash * 0.85;
    ctx.strokeStyle = '#fff2c4';
    ctx.shadowColor = '#ffd166';
    ctx.shadowBlur = 14;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, R + 10 + (1 - bashFlash) * 22, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

/** 旋转的实体金属护盾面（位于护盾场内，随护盾板旋转）。 */
function drawMetalShieldFace(ctx, radius, angle, flash) {
  ctx.save();
  ctx.rotate(angle);
  const faceRadius = radius * 0.46;
  ctx.shadowColor = 'rgba(111, 214, 255, 0.9)';
  ctx.shadowBlur = 12 + flash * 10;
  const metal = ctx.createLinearGradient(-faceRadius, -faceRadius, faceRadius, faceRadius);
  metal.addColorStop(0, '#f2fbff');
  metal.addColorStop(0.35, '#9fd6f0');
  metal.addColorStop(0.7, '#4d8fb8');
  metal.addColorStop(1, '#1f4668');
  ctx.fillStyle = metal;
  ctx.beginPath();
  ctx.arc(0, 0, faceRadius, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#e8f8ff';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(18, 52, 82, 0.75)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, faceRadius * 0.72, 0, TAU);
  ctx.stroke();
  // 十字加强筋
  ctx.beginPath();
  ctx.moveTo(-faceRadius * 0.68, 0);
  ctx.lineTo(faceRadius * 0.68, 0);
  ctx.moveTo(0, -faceRadius * 0.68);
  ctx.lineTo(0, faceRadius * 0.68);
  ctx.stroke();
  // 中心盾徽
  ctx.fillStyle = '#0f2c47';
  ctx.strokeStyle = '#d8f5ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -faceRadius * 0.34);
  ctx.lineTo(faceRadius * 0.28, -faceRadius * 0.16);
  ctx.lineTo(faceRadius * 0.22, faceRadius * 0.26);
  ctx.lineTo(0, faceRadius * 0.42);
  ctx.lineTo(-faceRadius * 0.22, faceRadius * 0.26);
  ctx.lineTo(-faceRadius * 0.28, -faceRadius * 0.16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e8f8ff';
  for (let i = 0; i < 4; i += 1) {
    const a = (i * TAU) / 4 + Math.PI / 4;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * faceRadius * 0.82, Math.sin(a) * faceRadius * 0.82, 2.2, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export const guardianDefinition = {
  id: 'guardian',
  name: '铁卫',
  title: '钢铁壁垒',
  role: '旋盾减伤 · 拦截盾击',
  description: '展开旋转金属巨盾：盾面拦截敌方投射物，生效期间（1.9 秒）所有真实伤害降低 25%（damageTakenMultiplier 0.75，与既有减伤相乘叠加）；靠近的敌人会被盾击（5 伤害）击退，盾牌失效减伤立即结束，冷却 3.5 秒。',
  color: '#55b9e8',
  accent: '#d8f5ff',
  menuOrder: 4,
  hud: { detailLabel: '盾牌', detailText: '生命 150 · 展开 1.9s 减伤 25% 并拦截投射物 · 盾击 5 · 冷却 3.5s' },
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
    if (state.shieldActive) {
      const duration = Math.max(0.01, Number(skill.shieldDuration) || 1.9);
      const remaining = Math.max(0, Math.min(duration, Number(state.shieldRemaining) || 0));
      const reduction = Math.round((1 - Math.max(0, Math.min(1, Number(skill.damageTakenMultiplier) || 0.75))) * 100);
      return {
        state: 'active',
        label: `护盾 ${remaining.toFixed(1)}s · 减伤 ${reduction}%`,
        fill: remaining / duration
      };
    }
    return null;
  },

  createState() {
    return {
      shieldFieldId: null,
      shieldActive: false,
      shieldRemaining: 0,
      spinAngle: 0,
      castFlash: 0,
      bashFlash: 0,
      blockFlash: 0
    };
  },

  update(ctx, self, dt) {
    const skill = self.config.skill;
    const state = self.state;
    state.castFlash = Math.max(0, (Number(state.castFlash) || 0) - dt);
    state.bashFlash = Math.max(0, (Number(state.bashFlash) || 0) - dt);
    state.blockFlash = Math.max(0, (Number(state.blockFlash) || 0) - dt);

    if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) return;
    if (self.cooldown > EPS) return;
    if (ctx.fieldsOf(self.id, 'shield').length > 0) return;

    const duration = Math.max(0.1, Number(skill.shieldDuration) || 1.9);
    const multiplierRaw = Number(skill.damageTakenMultiplier);
    const multiplier = Number.isFinite(multiplierRaw)
      ? Math.max(0, Math.min(1, multiplierRaw))
      : 0.75;
    const field = ctx.spawnField({
      kind: 'shield',
      sourceId: self.id,
      x: self.x,
      y: self.y,
      radius: Math.max(8, Number(skill.shieldRadius) || 56),
      lifetime: duration,
      data: {
        angle: self.facing,
        bashTimer: Math.max(0, Number(skill.bashInitialDelay) || 0),
        bashFlash: 0,
        blockFlash: 0,
        castFlash: 0.3,
        color: skill.color
      },
      onUpdate(fieldCtx, shield, stepDt) {
        const owner = fieldCtx.getEntity(shield.sourceId);
        if (!owner) return;
        shield.x = owner.x;
        shield.y = owner.y;
        shield.data.angle += (Number(skill.shieldSpinSpeed) || 0) * stepDt;
        owner.state.spinAngle = shield.data.angle;
        owner.state.shieldActive = true;
        owner.state.shieldRemaining = Math.max(0, shield.lifetime - shield.age);
        shield.data.bashFlash = Math.max(0, (Number(shield.data.bashFlash) || 0) - stepDt);
        shield.data.blockFlash = Math.max(0, (Number(shield.data.blockFlash) || 0) - stepDt);
        shield.data.castFlash = Math.max(0, (Number(shield.data.castFlash) || 0) - stepDt);
        owner.state.bashFlash = Math.max(owner.state.bashFlash || 0, shield.data.bashFlash);
        owner.state.blockFlash = Math.max(owner.state.blockFlash || 0, shield.data.blockFlash);
        shield.data.bashTimer -= stepDt;
        if (shield.data.bashTimer > 0) return;
        const reach = Math.max(1, Number(skill.bashRadius));
        for (const enemy of fieldCtx.hostileTargets(owner)) {
          if (!enemy || !enemy.alive) continue;
          const dist = Math.hypot(enemy.x - owner.x, enemy.y - owner.y);
          if (dist > reach + enemy.radius * 0.35) continue;
          shield.data.bashTimer = Math.max(0.1, Number(skill.bashInterval));
          shield.data.bashFlash = 0.26;
          owner.state.bashFlash = 0.26;
          // 盾击方向：从盾心朝目标；退化为朝向
          const angle = Math.atan2(enemy.y - owner.y, enemy.x - owner.x);
          fieldCtx.emit('shieldBash', {
            sourceId: owner.id,
            targetId: enemy.id,
            skillId: skill.id,
            x: owner.x + Math.cos(angle) * reach * 0.55,
            y: owner.y + Math.sin(angle) * reach * 0.55,
            angle,
            color: skill.color
          });
          fieldCtx.emit('hit', {
            sourceId: owner.id,
            targetId: enemy.id,
            targetType: enemy.isSummon ? 'summon' : 'fighter',
            ownerId: enemy.isSummon ? (enemy.ownerId ?? enemy.sourceId ?? null) : enemy.id,
            skillId: skill.id,
            kind: 'shieldBash',
            attackType: 'skill',
            amount: skill.bashDamage,
            x: enemy.x,
            y: enemy.y
          });
          const dealt = fieldCtx.dealDamage(owner, enemy, Number(skill.bashDamage), {
            skillId: skill.id,
            kind: 'shieldBash',
            attackType: 'skill',
            label: skill.name,
            color: skill.color
          });
          if (dealt > 0 && enemy.alive) {
            applyKnockback(enemy, enemy.x - owner.x, enemy.y - owner.y, Number(skill.bashKnockback));
          }
          break;
        }
      },
      onInterceptProjectile(fieldCtx, shield, projectile, p0, p1) {
        const owner = fieldCtx.getEntity(shield.sourceId);
        if (!owner || !owner.alive) return null;
        if (!fieldCtx.isHostile(projectile.sourceId, owner)) return null;
        const radius = Number(skill.shieldRadius) + projectile.hitRadius;
        const t = sweepPointCircle(p0, p1, owner, radius);
        if (t === null) return null;
        return {
          x: p0.x + (p1.x - p0.x) * t,
          y: p0.y + (p1.y - p0.y) * t
        };
      },
      onBlock(fieldCtx, shield) {
        shield.data.blockFlash = 0.28;
        const owner = fieldCtx.getEntity(shield.sourceId);
        if (owner?.state) owner.state.blockFlash = 0.28;
      },
      onRemove(fieldCtx, shield) {
        if (self.state.shieldFieldId === shield.id) {
          self.state.shieldFieldId = null;
          self.state.shieldActive = false;
          self.state.shieldRemaining = 0;
        }
        // 盾牌以任何原因失效时，减伤状态必须同时立即结束。
        const status = self.statuses.find(
          (s) => !s.removed && s.type === 'guardianShield' && s.data?.fieldId === shield.id
        );
        if (status) fieldCtx.removeStatus(self, status, 'shieldEnd');
      }
    });
    if (!field) return;
    state.shieldFieldId = field.id;
    state.shieldActive = true;
    state.shieldRemaining = duration;
    state.castFlash = 0.3;
    // 统一百分比减伤：damageTakenMultiplier 由 StatusManager 与既有状态相乘叠加。
    ctx.applyStatus(self, {
      type: 'guardianShield',
      label: skill.name,
      sourceId: self.id,
      duration,
      damageTakenMultiplier: multiplier,
      color: skill.color,
      data: { fieldId: field.id, reduction: 1 - multiplier },
      onRemove(removeCtx, status, target) {
        if (self.state.shieldFieldId === field.id) {
          self.state.shieldFieldId = null;
          self.state.shieldActive = false;
          self.state.shieldRemaining = 0;
        }
        // 状态先到期时同步收起盾牌；若盾牌已先失效则 field.dead 为 true，不会递归。
        if (!field.dead) removeCtx.removeField(field, 'shieldEnd');
        void status;
        void target;
      }
    });
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'shield',
      x: self.x,
      y: self.y,
      color: skill.color
    });
  },

  draw(ctx, ball, view) {
    drawGuardianBody(ctx, ball, view);
  },

  drawField(ctx, field, view) {
    if (field.kind !== 'shield') return;
    const radius = field.radius;
    const angle = Number(field.data?.angle) || 0;
    const pulse = 0.5 + 0.5 * Math.sin((view?.fxTime ?? 0) * 6);
    const castFlash = Math.max(0, Math.min(1, (Number(field.data?.castFlash) || 0) / 0.3));
    const bashFlash = Math.max(0, Math.min(1, (Number(field.data?.bashFlash) || 0) / 0.26));
    const blockFlash = Math.max(0, Math.min(1, (Number(field.data?.blockFlash) || 0) / 0.28));
    const lifeRatio = Math.max(0, Math.min(1, 1 - field.age / Math.max(0.01, field.lifetime)));

    ctx.save();
    // 1. 可见防御区域：与拦截判定一致的外缘能量屏障 + 层次光环
    ctx.globalAlpha = 0.12 + pulse * 0.06 + blockFlash * 0.22;
    const fill = ctx.createRadialGradient(0, 0, radius * 0.55, 0, 0, radius);
    fill.addColorStop(0, 'rgba(111, 214, 255, 0)');
    fill.addColorStop(0.82, 'rgba(111, 214, 255, 0.55)');
    fill.addColorStop(1, 'rgba(216, 245, 255, 0.9)');
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 外缘屏障轮廓（实际拦截半径）
    ctx.strokeStyle = `rgba(190, 240, 255, ${0.65 + pulse * 0.25 + blockFlash * 0.35})`;
    ctx.shadowColor = 'rgba(111, 214, 255, 0.95)';
    ctx.shadowBlur = 16 + blockFlash * 16;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 6, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(111, 214, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -view.fxTime * 24;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 7, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. 旋转的实体金属盾牌面
    drawMetalShieldFace(ctx, radius, angle, Math.max(blockFlash, bashFlash));

    // 3. 外圈金属护盾板（随护盾旋转，实体感）
    ctx.save();
    ctx.rotate(angle);
    for (let i = 0; i < 4; i += 1) {
      const base = (i * TAU) / 4;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(214, 246, 255, 0.95)' : 'rgba(122, 200, 240, 0.85)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(111, 214, 255, 0.85)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(0, 0, radius - 12, base, base + 0.78);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius - 7.5, base + 0.1, base + 0.68);
      ctx.stroke();
      // 铆钉
      ctx.fillStyle = '#eafaff';
      const mid = base + 0.39;
      ctx.beginPath();
      ctx.arc(Math.cos(mid) * (radius - 12), Math.sin(mid) * (radius - 12), 2.4, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // 4. 持续状态：剩余时间环
    ctx.strokeStyle = 'rgba(7, 10, 18, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 12, -Math.PI / 2, -Math.PI / 2 + TAU);
    ctx.stroke();
    ctx.strokeStyle = '#9fe5ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 12, -Math.PI / 2, -Math.PI / 2 + TAU * lifeRatio);
    ctx.stroke();

    // 5. 启动与受击反馈
    if (castFlash > 0) {
      ctx.save();
      ctx.globalAlpha = castFlash * 0.85;
      ctx.strokeStyle = '#d8f5ff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, radius + (1 - castFlash) * 22, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (blockFlash > 0) {
      ctx.save();
      ctx.globalAlpha = blockFlash * 0.9;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, radius - 2, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (bashFlash > 0) {
      ctx.save();
      ctx.globalAlpha = bashFlash * 0.9;
      ctx.strokeStyle = '#fff2c4';
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 14;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.72 + (1 - bashFlash) * 14, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
};
