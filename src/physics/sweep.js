import { clamp, segmentPointDistanceSq } from './circles.js';

/**
 * 连续碰撞检测：点（或小圆）从 p0 沿直线移动到 p1 时，
 * 首次与圆心 center、半径 radius 的圆相交的参数 t ∈ [0, 1]。
 * 未相交返回 null；起点已重叠返回 0。
 */
export function sweepPointCircle(p0, p1, center, radius) {
  const r = Math.max(0, radius);
  const fx = p0.x - center.x;
  const fy = p0.y - center.y;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;

  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const a = dx * dx + dy * dy;
  if (a < 1e-14) return null;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const t1 = (-b - root) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  return null;
}

/** 线段 AB 上距离 P 最近的点。 */
export function closestPointOnSegment(ax, ay, bx, by, px, py) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-12) return { x: ax, y: ay };
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return { x: ax + abx * t, y: ay + aby * t };
}

function segmentIntersectionT(p0, p1, a, b) {
  const rx = p1.x - p0.x;
  const ry = p1.y - p0.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const qx = a.x - p0.x;
  const qy = a.y - p0.y;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * ry - qy * rx) / denom;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return clamp(t, 0, 1);
}

/**
 * 线段形式的连续碰撞：移动的圆（圆心从 p0 到 p1，半径 radius）
 * 首次碰触或穿越线段 A(ax,ay)-B(bx,by) 的参数 t ∈ [0, 1]；未命中返回 null。
 * 通过「两端圆扫掠 + 两侧偏移线段求交」解析求解，可避免高速目标单步穿过细线。
 */
export function sweepPointSegment(p0, p1, radius, ax, ay, bx, by) {
  const r = Math.max(0, Number(radius) || 0);
  if (segmentPointDistanceSq(ax, ay, bx, by, p0.x, p0.y) <= r * r + 1e-12) return 0;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return sweepPointCircle(p0, p1, { x: ax, y: ay }, r);

  let best = null;
  for (const endpoint of [{ x: ax, y: ay }, { x: bx, y: by }]) {
    const t = sweepPointCircle(p0, p1, endpoint, r);
    if (t !== null && (best === null || t < best)) best = t;
  }
  if (r > 0) {
    const nx = -dy / len;
    const ny = dx / len;
    for (const sign of [1, -1]) {
      const a = { x: ax + nx * r * sign, y: ay + ny * r * sign };
      const b = { x: bx + nx * r * sign, y: by + ny * r * sign };
      const t = segmentIntersectionT(p0, p1, a, b);
      if (t === null) continue;
      const hx = p0.x + (p1.x - p0.x) * t;
      const hy = p0.y + (p1.y - p0.y) * t;
      if (segmentPointDistanceSq(ax, ay, bx, by, hx, hy) > r * r + 1e-6) continue;
      if (best === null || t < best) best = t;
    }
  }
  if (best === null && segmentPointDistanceSq(ax, ay, bx, by, p1.x, p1.y) <= r * r + 1e-12) {
    return 1;
  }
  return best;
}
