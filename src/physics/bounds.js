import { bounceCircleInRect } from './circles.js';

/**
 * 通用矩形边界反弹：给正方形或矩形场景复用。
 * 返回 { bounced, nx, ny }，其中 n 为最后一次碰墙的法线方向。
 */
export function bounceInRect(body, radius, width, height, restitution = 1) {
  const x = body.x;
  const y = body.y;
  const vx = body.vx;
  const vy = body.vy;
  const hit = bounceCircleInRect(body, radius, width, height, restitution);
  if (!hit.bounced) return hit;
  // 记录反弹前后的速度变化，方便场景/调试使用。
  hit.vxBefore = vx;
  hit.vyBefore = vy;
  hit.xBefore = x;
  hit.yBefore = y;
  return hit;
}
