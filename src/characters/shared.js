import { clamp, turnToward } from '../physics/circles.js';

export const TAU = Math.PI * 2;

export function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

export function angleBetween(ax, ay, bx, by, fallback = 0) {
  const dx = bx - ax;
  const dy = by - ay;
  if (Math.hypot(dx, dy) < 1e-9) return fallback;
  return Math.atan2(dy, dx);
}

export function setVelocityAngle(entity, angle, speed) {
  const s = Math.max(0, Number(speed) || 0);
  entity.vx = Math.cos(angle) * s;
  entity.vy = Math.sin(angle) * s;
  entity.facing = angle;
}

/** 仅主战角色拥有独立状态/控制/击退语义；可受击召唤物只共享生命与受击接口。 */
export function isMainFighter(target) {
  return Boolean(target && !target.isSummon && Array.isArray(target.statuses));
}

/** 给目标叠加一个沿 (dx,dy) 方向的击退冲量；速度上限由核心统一处理。仅作用于主战角色。 */
export function applyKnockback(target, dx, dy, strength) {
  if (!isMainFighter(target)) return;
  const len = Math.hypot(dx, dy);
  const s = Math.max(0, Number(strength) || 0);
  if (!target || !target.alive || len < 1e-9 || s <= 0) return;
  target.vx += (dx / len) * s;
  target.vy += (dy / len) * s;
}

export function nearestOpponent(ctx, self, maxDistance = Infinity) {
  const enemies = ctx.opponents(self);
  let best = null;
  let bestDist = maxDistance;
  for (const enemy of enemies) {
    const d = Math.hypot(enemy.x - self.x, enemy.y - self.y);
    if (d <= bestDist) {
      bestDist = d;
      best = enemy;
    }
  }
  return best ? { enemy: best, distance: bestDist } : null;
}

export function clampToArena(ctx, x, y, margin) {
  const m = Math.max(0, Number(margin) || 0);
  return {
    x: clamp(x, m, Math.max(m, ctx.arenaWidth - m)),
    y: clamp(y, m, Math.max(m, ctx.arenaHeight - m))
  };
}

/** 若同一来源已有同类型状态则刷新持续时间，否则新建。 */
export function refreshStatus(ctx, target, spec) {
  if (!target || !target.alive || !Array.isArray(target.statuses)) return null;
  const sourceId = spec.sourceId ?? null;
  const existing = target.statuses.find(
    (s) => !s.removed && s.type === spec.type && s.sourceId === sourceId
  );
  if (existing) {
    const duration = Number(spec.duration);
    if (Number.isFinite(duration) && duration > 0) {
      existing.duration = duration;
      existing.elapsed = 0;
      existing.remaining = duration;
      existing.ticksDone = 0;
    } else {
      existing.elapsed = 0;
      existing.remaining = existing.duration;
    }
    return existing;
  }
  return ctx.applyStatus(target, spec);
}

export function removeStatusesOfType(ctx, entity, type) {
  for (const status of ctx.getStatuses(entity, type)) {
    ctx.removeStatus(entity, status, 'skill');
  }
}

/** 保持速度大小不变，把速度方向朝 desired 旋转至多 maxTurn。 */
export function turnVelocityToward(entity, desired, maxTurn) {
  const speed = Math.hypot(entity.vx, entity.vy);
  if (speed < 1e-9) return;
  const current = Math.atan2(entity.vy, entity.vx);
  const next = turnToward(current, desired, maxTurn);
  entity.vx = Math.cos(next) * speed;
  entity.vy = Math.sin(next) * speed;
}

/** 把角度归一化到 [0, 2π)。 */
export function normalizeAngle(angle) {
  let a = angle % TAU;
  if (a < 0) a += TAU;
  return a;
}

/**
 * 通用弧形挥砍命中判定：与可见刀光一致。
 * 从 startAngle 扫到 endAngle（方向由二者大小决定），目标圆与
 * 「自身圆 + 外缘 maxGap」之间的扇环接触即命中（含目标角宽度容差）。
 */
export function sweptArcHitsTarget({
  x,
  y,
  radius,
  startAngle,
  endAngle,
  maxGap,
  target,
  pad = 0
}) {
  if (!target) return false;
  const dx = target.x - x;
  const dy = target.y - y;
  const dist = Math.hypot(dx, dy);
  const reach = radius + Math.max(0, Number(maxGap) || 0) + target.radius + pad;
  if (dist > reach + 1e-9) return false;
  if (dist < 1e-6) return true;
  const delta = endAngle - startAngle;
  const sweep = Math.abs(delta);
  const dir = delta >= 0 ? 1 : -1;
  const targetAngle = Math.atan2(dy, dx);
  const rel = normalizeAngle((targetAngle - startAngle) * dir);
  const halfWidth = Math.asin(Math.min(1, (target.radius + pad) / Math.max(dist, target.radius + pad)));
  return rel <= sweep + halfWidth + 1e-9 || rel >= TAU - halfWidth - 1e-9;
}

/**
 * 通用瞬移落点搜索：从 from 点沿 idealAngle 的 distance 处取候选，
 * 经场景边界约束（constrainBall）后按与理想方向的偏角从小到大尝试，
 * 优先选择位移足够且不与 avoid 列表内实体重叠的合法落点。
 */
export function findTeleportLanding(ctx, entity, {
  fromX,
  fromY,
  idealAngle,
  distance,
  acceptRatio = 0.85,
  avoidOverlap = true,
  avoid = null
} = {}) {
  const R = Math.max(1, Number(entity.radius) || 1);
  const dist = Math.max(0, Number(distance) || 0);
  if (!(dist > 0)) return null;
  const offsets = [
    0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.5, -1.5,
    1.8, -1.8, 2.1, -2.1, 2.4, -2.4, 2.7, -2.7, Math.PI
  ];
  const others = avoid ?? ctx.opponents(entity);
  const build = (angle) => {
    const rawX = fromX + Math.cos(angle) * dist;
    const rawY = fromY + Math.sin(angle) * dist;
    const probe = { x: rawX, y: rawY, vx: 0, vy: 0, radius: R };
    if (typeof ctx.arena?.constrainBall === 'function') {
      ctx.arena.constrainBall(probe, R, ctx.arenaContext);
    } else {
      const w = Number(ctx.arenaWidth) || 0;
      const h = Number(ctx.arenaHeight) || 0;
      if (w > 0) probe.x = clamp(probe.x, R, Math.max(R, w - R));
      if (h > 0) probe.y = clamp(probe.y, R, Math.max(R, h - R));
    }
    if (!Number.isFinite(probe.x + probe.y)) return null;
    const moved = Math.hypot(probe.x - fromX, probe.y - fromY);
    if (moved < 1e-6) return null;
    const overlap = Boolean(avoidOverlap) && (others ?? []).some((other) => (
      other &&
      other.alive &&
      Math.hypot((Number(other.x) || 0) - probe.x, (Number(other.y) || 0) - probe.y) <
        R + (Number(other.radius) || 0) - 1e-6
    ));
    return { x: probe.x, y: probe.y, moved, overlap, angle };
  };
  let best = null;
  for (const off of offsets) {
    const cand = build(idealAngle + off);
    if (!cand) continue;
    if (!cand.overlap && cand.moved >= dist * acceptRatio - 1e-9) return cand;
    if (
      !best ||
      (best.overlap && !cand.overlap) ||
      (best.overlap === cand.overlap && cand.moved > best.moved + 1e-9)
    ) {
      best = cand;
    }
  }
  return best;
}

/** 把伤害来源解析为可识别的真实主战角色：召唤物按其归属角色处理。 */
export function resolveAttackOwner(ctx, self, source) {
  if (!source) return null;
  let owner = source;
  if (source.isSummon) {
    const ownerId = source.ownerId ?? source.sourceId ?? null;
    owner = ownerId ? ctx.getEntity(ownerId) : null;
  }
  if (!owner || owner === self || !owner.alive) return null;
  return owner;
}
