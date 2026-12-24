import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS, clamp } from '../physics/circles.js';
import { closestPointOnSegment, sweepPointSegment } from '../physics/sweep.js';
import { TAU, refreshStatus } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.web_hunter;
const THREAD_KIND = 'webThread';

function normalizeParams(skill = {}) {
  const fallback = FALLBACK.skill;
  const maxLengthRaw = Number(skill.maxLength);
  const maxLength = Number.isFinite(maxLengthRaw) && maxLengthRaw > 0
    ? maxLengthRaw
    : fallback.maxLength;
  const minLengthRaw = Number(skill.minLength);
  const minLength = Math.min(
    maxLength,
    Number.isFinite(minLengthRaw) ? Math.max(0, minLengthRaw) : fallback.minLength
  );
  const lifetimeRaw = Number(skill.lifetime);
  const lifetime = Number.isFinite(lifetimeRaw) && lifetimeRaw > 0
    ? lifetimeRaw
    : fallback.lifetime;
  const maxThreadsRaw = Number(skill.maxThreads);
  const maxThreads = Math.max(
    1,
    Math.floor(Number.isFinite(maxThreadsRaw) && maxThreadsRaw >= 1 ? maxThreadsRaw : fallback.maxThreads)
  );
  const wallCooldownRaw = Number(skill.wallCooldown);
  const wallCooldown = Number.isFinite(wallCooldownRaw) && wallCooldownRaw >= 0
    ? wallCooldownRaw
    : fallback.wallCooldown;
  const hitCooldownRaw = Number(skill.hitCooldown);
  const hitCooldown = Number.isFinite(hitCooldownRaw) && hitCooldownRaw >= 0
    ? hitCooldownRaw
    : fallback.hitCooldown;
  const damageRaw = Number(skill.damage);
  const damage = Number.isFinite(damageRaw) && damageRaw >= 0 ? damageRaw : fallback.damage;
  const slowMultiplierRaw = Number(skill.slowMultiplier);
  const slowMultiplier = Number.isFinite(slowMultiplierRaw)
    ? clamp(slowMultiplierRaw, 0.05, 1)
    : fallback.slowMultiplier;
  const slowDurationRaw = Number(skill.slowDuration);
  const slowDuration = Number.isFinite(slowDurationRaw) && slowDurationRaw > 0
    ? slowDurationRaw
    : fallback.slowDuration;
  const widthRaw = Number(skill.threadWidth);
  const threadWidth = Number.isFinite(widthRaw) && widthRaw > 0 ? widthRaw : fallback.threadWidth;
  return {
    skillId: typeof skill.id === 'string' ? skill.id : fallback.id,
    label: typeof skill.name === 'string' ? skill.name : fallback.name,
    color: typeof skill.color === 'string' ? skill.color : fallback.color,
    maxLength,
    minLength,
    lifetime,
    maxThreads,
    wallCooldown,
    hitCooldown,
    damage,
    slowMultiplier,
    slowDuration,
    threadWidth
  };
}

function isForcedControlled(ctx, self) {
  if (
    ctx.isSkillBlocked?.(self)
    || ctx.isPinned?.(self)
    || ctx.isMovementBlocked?.(self)
  ) {
    return true;
  }
  const statuses = typeof ctx.getStatuses === 'function' ? ctx.getStatuses(self) : self.statuses ?? [];
  return statuses.some(
    (status) => !status.removed && (status.control || status.preventsSkills || status.preventsMovement)
  );
}

function freshState() {
  return {
    activeThreadId: null,
    anchors: [],
    lastAnchor: null,
    wallReadyAt: -Infinity,
    lastWallStep: null,
    lastWallTime: null,
    hitCooldowns: {},
    threadsCreated: 0
  };
}

function ensureState(self) {
  if (!self.state || typeof self.state !== 'object') self.state = freshState();
  const state = self.state;
  if (!Array.isArray(state.anchors)) state.anchors = [];
  if (!state.hitCooldowns || typeof state.hitCooldowns !== 'object') state.hitCooldowns = {};
  if (!Number.isFinite(state.wallReadyAt)) state.wallReadyAt = -Infinity;
  if (state.lastWallStep === undefined) state.lastWallStep = null;
  if (state.lastWallTime === undefined) state.lastWallTime = null;
  if (state.activeThreadId === undefined) state.activeThreadId = null;
  return state;
}

function computeEndpoint(anchorX, anchorY, x, y, maxLength, width, height) {
  let dx = Number(x) - anchorX;
  let dy = Number(y) - anchorY;
  let distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance < EPS) {
    return { x: anchorX, y: anchorY, length: 0, reachedMax: false };
  }
  let reachedMax = false;
  if (distance >= maxLength - 1e-9) {
    const scale = maxLength / distance;
    dx *= scale;
    dy *= scale;
    distance = maxLength;
    reachedMax = true;
  }
  // 线段始终留在场地内（锚点在墙面，端点位于锚点与场地内的球心之间或受长度截断）。
  const ex = clamp(anchorX + dx, 0, Math.max(0, width));
  const ey = clamp(anchorY + dy, 0, Math.max(0, height));
  const length = Math.min(maxLength, Math.hypot(ex - anchorX, ey - anchorY));
  return { x: ex, y: ey, length, reachedMax };
}

function initializePrevPositions(ctx, owner) {
  const prev = {};
  for (const target of ctx.hostileTargets(owner)) {
    if (!target || !target.id) continue;
    if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) continue;
    prev[target.id] = { x: target.x, y: target.y };
  }
  return prev;
}

function finalizeThread(ctx, field, owner) {
  const data = field?.data;
  if (!data || !data.active) return;
  if (owner && owner.alive) {
    const endpoint = computeEndpoint(
      data.anchorX,
      data.anchorY,
      owner.x,
      owner.y,
      data.maxLength,
      ctx.arenaWidth,
      ctx.arenaHeight
    );
    data.endX = endpoint.x;
    data.endY = endpoint.y;
    data.length = endpoint.length;
  }
  data.active = false;
  data.fixed = true;
  // 过短的丝线无效：不留在场上。
  if (data.length + EPS < data.minLength) {
    ctx.removeField(field, 'invalid');
  }
}

function cleanupThread(fieldCtx, field, reason) {
  const data = field?.data;
  if (data) {
    data.active = false;
    data.fixed = true;
    data.prevPositions = {};
  }
  const owner = fieldCtx.getEntity(field.sourceId);
  if (!owner || !owner.state) return;
  const state = owner.state;
  if (state.activeThreadId === field.id) state.activeThreadId = null;
  if (Array.isArray(state.anchors)) {
    state.anchors = state.anchors.filter((anchor) => anchor && anchor.fieldId !== field.id);
  }
  if (state.lastAnchor && state.lastAnchor.fieldId === field.id) state.lastAnchor = null;
}

function updateThread(fieldCtx, field, dt) {
  const owner = fieldCtx.getEntity(field.sourceId);
  if (!owner || !owner.alive) return;
  const data = field.data;
  if (!data) return;
  const state = ensureState(owner);

  if (data.active) {
    const endpoint = computeEndpoint(
      data.anchorX,
      data.anchorY,
      owner.x,
      owner.y,
      data.maxLength,
      fieldCtx.arenaWidth,
      fieldCtx.arenaHeight
    );
    data.endX = endpoint.x;
    data.endY = endpoint.y;
    data.length = endpoint.length;
    if (endpoint.reachedMax) {
      // 达到最大长度后末端停在原地，整条丝线保留到寿命结束。
      data.active = false;
      data.fixed = true;
      data.maxReached = true;
    }
  }

  const armed = data.length + EPS >= data.minLength;
  data.armed = armed;
  const prev = data.prevPositions && typeof data.prevPositions === 'object'
    ? data.prevPositions
    : (data.prevPositions = {});
  const seen = new Set();
  const targets = fieldCtx.hostileTargets(owner);
  for (const target of targets) {
    if (!target || !target.alive || !target.id) continue;
    if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) continue;
    seen.add(target.id);
    const current = { x: target.x, y: target.y };
    const previous = prev[target.id] ?? current;
    const effectiveRadius = Math.max(0, Number(target.radius) || 0) + data.width * 0.5;
    const t = sweepPointSegment(
      previous,
      current,
      effectiveRadius,
      data.anchorX,
      data.anchorY,
      data.endX,
      data.endY
    );
    prev[target.id] = current;
    if (t === null || data.length <= EPS) continue;
    if (!armed) continue;
    if (!fieldCtx.isHostile(owner, target)) continue;
    const readyAt = Number(state.hitCooldowns[target.id]) || 0;
    if (fieldCtx.time < readyAt - 1e-9) continue;

    const contact = closestPointOnSegment(
      data.anchorX,
      data.anchorY,
      data.endX,
      data.endY,
      current.x,
      current.y
    );
    const dealt = fieldCtx.dealDamage(owner, target, data.damage, {
      attackType: 'skill',
      skillId: data.skillId,
      kind: 'web',
      label: data.label,
      color: data.color,
      fieldId: field.id
    });
    if (!(dealt > 0)) continue;
    state.hitCooldowns[target.id] = fieldCtx.time + data.hitCooldown;
    data.hitCount += 1;
    data.lastHitTime = fieldCtx.time;
    data.lastHitX = contact.x;
    data.lastHitY = contact.y;
    const targetType = target.isSummon ? 'summon' : 'fighter';
    const targetOwnerId = target.isSummon ? (target.ownerId ?? target.sourceId ?? null) : target.id;
    fieldCtx.emit('hit', {
      sourceId: owner.id,
      targetId: target.id,
      targetType,
      ownerId: targetOwnerId,
      skillId: data.skillId,
      kind: 'web',
      label: data.label,
      attackType: 'skill',
      amount: dealt,
      x: contact.x,
      y: contact.y,
      fieldId: field.id
    });
    if (target.alive) {
      // 同一来源只刷新持续时间，强度不叠加。
      refreshStatus(fieldCtx, target, {
        type: 'webSlow',
        label: '蛛丝缠绕',
        sourceId: owner.id,
        duration: data.slowDuration,
        moveMultiplier: data.slowMultiplier,
        color: data.color
      });
    }
    fieldCtx.emit('webTrigger', {
      sourceId: owner.id,
      targetId: target.id,
      targetType,
      ownerId: targetOwnerId,
      skillId: data.skillId,
      kind: 'web',
      fieldId: field.id,
      x: contact.x,
      y: contact.y,
      radius: Math.max(14, data.width * 3),
      color: data.color,
      anchorX: data.anchorX,
      anchorY: data.anchorY,
      endX: data.endX,
      endY: data.endY
    });
    if (!target.alive && !target.isSummon) break;
  }
  for (const key of Object.keys(prev)) {
    if (!seen.has(key)) delete prev[key];
  }
}

function drawWebHunterBody(ctx, ball) {
  const R = ball.radius;
  ctx.save();
  ctx.shadowColor = 'rgba(155, 229, 100, 0.78)';
  ctx.shadowBlur = 14;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#f0ffd4');
  body.addColorStop(0.32, '#9be564');
  body.addColorStop(0.72, '#476f2e');
  body.addColorStop(1, '#1b2e16');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(236, 255, 212, 0.75)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 蛛网徽记
  ctx.strokeStyle = 'rgba(24, 46, 18, 0.65)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 6; i += 1) {
    const a = (i * TAU) / 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * R * 0.66, Math.sin(a) * R * 0.66);
    ctx.stroke();
  }
  for (const r of [0.28, 0.48, 0.66]) {
    ctx.beginPath();
    for (let i = 0; i <= 6; i += 1) {
      const a = (i * TAU) / 6;
      const x = Math.cos(a) * R * r;
      const y = Math.sin(a) * R * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(242, 255, 220, 0.85)';
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.13, 0, TAU);
  ctx.fill();
}

function drawWebThread(ctx, field, view) {
  const data = field.data ?? {};
  const anchorX = Number.isFinite(data.anchorX) ? data.anchorX : field.x;
  const anchorY = Number.isFinite(data.anchorY) ? data.anchorY : field.y;
  const endX = Number.isFinite(data.endX) ? data.endX : field.x;
  const endY = Number.isFinite(data.endY) ? data.endY : field.y;
  const ex = endX - anchorX;
  const ey = endY - anchorY;
  const length = Number.isFinite(data.length) ? data.length : Math.hypot(ex, ey);
  const width = Math.max(1.2, Number(data.width) || field.radius * 2 || 4);
  const color = data.color ?? '#9be564';
  const remaining = Math.max(0, field.lifetime - field.age);
  const expiring = remaining < 1;
  const fade = expiring ? Math.max(0.25, Math.min(1, remaining)) : 1;
  const fxTime = Number(view?.fxTime) || 0;
  const simTime = Number(view?.time) || 0;
  const pulse = 0.5 + 0.5 * Math.sin(fxTime * 5.2 + anchorX * 0.03);
  const armed = length + EPS >= (Number.isFinite(data.minLength) ? data.minLength : 0);
  const active = data.active !== false;
  const sinceHit = Number.isFinite(data.lastHitTime) ? simTime - data.lastHitTime : Infinity;
  const hitFlash = sinceHit >= 0 && sinceHit < 0.24 ? 1 - sinceHit / 0.24 : 0;
  const baseAlpha = (armed ? 0.9 : 0.35) * (expiring ? fade * (0.6 + 0.4 * pulse) : 1);

  ctx.save();
  ctx.lineCap = 'round';
  // 外层柔光（装饰，不改变判定线宽）
  if (armed && length > 0.5) {
    ctx.globalAlpha = baseAlpha * (0.26 + pulse * 0.1);
    ctx.strokeStyle = color;
    ctx.lineWidth = width + 6 + pulse * 1.5;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }
  // 主丝线：与碰撞使用的线段端点/宽度一致
  ctx.globalAlpha = Math.min(1, baseAlpha + hitFlash * 0.1);
  ctx.strokeStyle = hitFlash > 0 ? '#ffffff' : (armed ? '#d8ffb2' : 'rgba(200, 235, 170, 0.85)');
  ctx.lineWidth = width;
  ctx.shadowColor = color;
  ctx.shadowBlur = armed ? 8 : 2;
  ctx.setLineDash(expiring ? [6, 4] : (!armed ? [3, 5] : []));
  ctx.lineDashOffset = expiring ? -fxTime * 18 : 0;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);
  if (armed && length > 0.5 && width >= 2.5) {
    ctx.globalAlpha = baseAlpha * 0.75;
    ctx.strokeStyle = 'rgba(246, 255, 226, 0.92)';
    ctx.lineWidth = Math.max(1, width * 0.3);
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }
  // 墙面锚点：双层结点，靠近消失时随整体脉动淡出
  ctx.globalAlpha = expiring ? Math.max(0.3, fade * (0.55 + 0.45 * pulse)) : 1;
  ctx.fillStyle = '#162512';
  ctx.strokeStyle = armed ? '#e9ffd0' : color;
  ctx.lineWidth = 2;
  ctx.shadowColor = color;
  ctx.shadowBlur = armed ? 10 : 4;
  ctx.beginPath();
  ctx.arc(0, 0, 5.4 + pulse * 1.1, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 2.1, 0, TAU);
  ctx.fillStyle = armed ? '#e9ffd0' : '#8ba67a';
  ctx.fill();
  // 末端结点：拉出中脉动，达到最大长度/固定后变稳定
  if (length > 1) {
    ctx.globalAlpha = expiring ? Math.max(0.3, fade) : 1;
    ctx.fillStyle = active ? '#f4ffe0' : '#c9ff9a';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(ex, ey, active ? 3.1 + pulse * 0.8 : 2.6, 0, TAU);
    ctx.fill();
    ctx.stroke();
    if (!active && data.maxReached) {
      ctx.beginPath();
      ctx.arc(ex, ey, 5.4, 0, TAU);
      ctx.globalAlpha *= 0.65;
      ctx.stroke();
    }
  }
  // 命中反馈：沿丝线接触点短暂白闪与扩散环
  if (hitFlash > 0 && Number.isFinite(data.lastHitX) && Number.isFinite(data.lastHitY)) {
    const hx = data.lastHitX - anchorX;
    const hy = data.lastHitY - anchorY;
    ctx.globalAlpha = hitFlash;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(hx, hy, 6 + (1 - hitFlash) * 15, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#f7ffe6';
    ctx.beginPath();
    ctx.arc(hx, hy, 3.2, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export const webHunterDefinition = {
  id: 'web_hunter',
  name: '织网猎手',
  title: '撞墙牵丝师',
  role: '撞墙牵丝 · 伤害减速',
  description: '每次真实撞墙反弹都在墙面接触点留下锚点并牵出细丝（最长 320，最多 6 根，存在 6.5 秒）；敌人穿越丝线受到技能伤害并减速 30%。',
  color: '#7fce4f',
  accent: '#e9ffd0',
  menuOrder: 14,
  hud: { detailLabel: '牵丝', detailText: '最多 6 根 · 长 320 · 减速 30%' },
  defaults: FALLBACK,

  getInitialCooldown() {
    return 0;
  },

  getCooldownDuration(characterConfig) {
    const value = Number(characterConfig?.skill?.wallCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  createState() {
    return freshState();
  },

  update(ctx, self) {
    ensureState(self);
    // 受控时只暂停新牵丝的创建（onWallContact 中检查）；已有丝线由场地实体继续结算与到期。
  },

  onWallContact(ctx, self, contact) {
    if (!contact || isForcedControlled(ctx, self)) return;
    const params = normalizeParams(self.config?.skill);
    const state = ensureState(self);
    const now = ctx.time;
    const hasStep = Number.isFinite(contact.step);
    const contactTime = Number.isFinite(contact.time) ? contact.time : now;
    if (hasStep && state.lastWallStep === contact.step) return;
    if (!hasStep && state.lastWallTime === contactTime) return;
    if (now + EPS < state.wallReadyAt) return;
    const x = Number(contact.x);
    const y = Number(contact.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < -1e-6 || x > ctx.arenaWidth + 1e-6 || y < -1e-6 || y > ctx.arenaHeight + 1e-6) return;

    state.wallReadyAt = now + params.wallCooldown;
    state.lastWallStep = hasStep ? contact.step : null;
    state.lastWallTime = contactTime;

    // 先固定上一根仍在拉出的旧丝线，再开始下一根。
    for (const old of ctx.fieldsOf(self.id, THREAD_KIND)) {
      if (old.data?.active) finalizeThread(ctx, old, self);
    }
    const live = ctx.fieldsOf(self.id, THREAD_KIND);
    while (live.length >= params.maxThreads) {
      const oldest = live.shift();
      ctx.removeField(oldest, 'maxThreads');
    }

    const anchorX = clamp(x, 0, ctx.arenaWidth);
    const anchorY = clamp(y, 0, ctx.arenaHeight);
    const endpoint = computeEndpoint(
      anchorX,
      anchorY,
      self.x,
      self.y,
      params.maxLength,
      ctx.arenaWidth,
      ctx.arenaHeight
    );
    const field = ctx.spawnField({
      kind: THREAD_KIND,
      sourceId: self.id,
      x: anchorX,
      y: anchorY,
      radius: params.threadWidth * 0.5,
      lifetime: params.lifetime,
      data: {
        skillId: params.skillId,
        label: params.label,
        color: params.color,
        anchor: { x: anchorX, y: anchorY },
        anchorX,
        anchorY,
        endX: endpoint.x,
        endY: endpoint.y,
        length: endpoint.length,
        minLength: params.minLength,
        maxLength: params.maxLength,
        width: params.threadWidth,
        damage: params.damage,
        slowMultiplier: params.slowMultiplier,
        slowDuration: params.slowDuration,
        hitCooldown: params.hitCooldown,
        active: true,
        fixed: false,
        maxReached: false,
        armed: endpoint.length + EPS >= params.minLength,
        hitCount: 0,
        lastHitTime: -Infinity,
        lastHitX: null,
        lastHitY: null,
        createdAt: now,
        prevPositions: initializePrevPositions(ctx, self),
        normal: { x: Number(contact.nx) || 0, y: Number(contact.ny) || 0 }
      },
      onUpdate(fieldCtx, thread) {
        updateThread(fieldCtx, thread, 0);
      },
      onRemove(fieldCtx, thread, reason) {
        cleanupThread(fieldCtx, thread, reason);
      }
    });
    if (!field) return;
    state.activeThreadId = field.id;
    state.threadsCreated += 1;
    const anchorEntry = { fieldId: field.id, x: anchorX, y: anchorY };
    state.anchors.push(anchorEntry);
    state.lastAnchor = anchorEntry;
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: params.skillId,
      label: params.label,
      phase: 'anchor',
      x: anchorX,
      y: anchorY,
      nx: Number(contact.nx) || 0,
      ny: Number(contact.ny) || 0,
      fieldId: field.id,
      color: params.color
    });
  },

  onBattleEnd(ctx, self) {
    const state = ensureState(self);
    state.activeThreadId = null;
    state.anchors = [];
    state.lastAnchor = null;
    state.wallReadyAt = -Infinity;
    state.lastWallStep = null;
    state.lastWallTime = null;
    state.hitCooldowns = {};
  },

  draw(ctx, ball) {
    drawWebHunterBody(ctx, ball);
  },

  drawField(ctx, field, view) {
    if (field.kind === THREAD_KIND) drawWebThread(ctx, field, view);
  }
};
