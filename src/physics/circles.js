export const EPS = 1e-9;

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** 把角度归一化到 (-π, π]。 */
export function normalizeAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/** 以最大角速度 maxStep 朝 desired 转向。 */
export function turnToward(current, desired, maxStep) {
  const diff = normalizeAngle(desired - current);
  if (Math.abs(diff) <= maxStep) return normalizeAngle(desired);
  return normalizeAngle(current + Math.sign(diff) * maxStep);
}

/**
 * 圆形与矩形内壁的反弹。body 只需有 x/y/vx/vy。
 * 在每个轴上独立反射；同时碰到两面墙只算一次反弹。
 */
export function bounceCircleInRect(body, radius, width, height, restitution = 1) {
  let bounced = false;
  let nx = 0;
  let ny = 0;
  const rawContacts = [];
  const incomingVx = body.vx;
  const incomingVy = body.vy;
  if (body.x < radius) {
    body.x = radius;
    if (body.vx < 0) {
      body.vx = -body.vx * restitution;
      rawContacts.push({ side: 'left', nx: 1, ny: 0, speed: -incomingVx });
    }
    bounced = true;
    nx = 1;
  } else if (body.x > width - radius) {
    body.x = width - radius;
    if (body.vx > 0) {
      body.vx = -body.vx * restitution;
      rawContacts.push({ side: 'right', nx: -1, ny: 0, speed: incomingVx });
    }
    bounced = true;
    nx = -1;
  }
  if (body.y < radius) {
    body.y = radius;
    if (body.vy < 0) {
      body.vy = -body.vy * restitution;
      rawContacts.push({ side: 'top', nx: 0, ny: 1, speed: -incomingVy });
    }
    bounced = true;
    ny = 1;
  } else if (body.y > height - radius) {
    body.y = height - radius;
    if (body.vy > 0) {
      body.vy = -body.vy * restitution;
      rawContacts.push({ side: 'bottom', nx: 0, ny: -1, speed: incomingVy });
    }
    bounced = true;
    ny = -1;
  }
  // contacts 只记录「确实因撞墙而反向」的接触；单纯被位置纠正回边界不算反弹。
  // 接触点取墙面上与球心相切的真实点，供场景/物理层向上通知（含法线、对象等）。
  const contacts = rawContacts.map((contact) => {
    if (contact.side === 'left') {
      return { ...contact, x: 0, y: clamp(body.y, 0, height) };
    }
    if (contact.side === 'right') {
      return { ...contact, x: width, y: clamp(body.y, 0, height) };
    }
    if (contact.side === 'top') {
      return { ...contact, x: clamp(body.x, 0, width), y: 0 };
    }
    return { ...contact, x: clamp(body.x, 0, width), y: height };
  });
  return { bounced, nx, ny, rebounded: contacts.length > 0, contacts };
}

/**
 * 圆形之间的弹性碰撞 + 位置纠正。直接修改 a/b 的位置与速度。
 * 质量通过 1/m 分配冲量与位置修正；默认恢复系数 1（完全弹性）。
 * 返回碰撞信息；未接触时返回 null。
 */
export function resolveCircleCollision(a, b, { restitution = 1, correction = 1 } = {}) {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  const minDist = a.radius + b.radius;
  let distSq = dx * dx + dy * dy;
  if (distSq >= minDist * minDist) return null;

  const trueDist = Math.sqrt(distSq);
  let nx;
  let ny;
  if (trueDist < 1e-9) {
    // 完全重合：用确定性方向分开，避免除零。
    nx = 1;
    ny = 0;
  } else {
    nx = dx / trueDist;
    ny = dy / trueDist;
  }
  const penetration = minDist - trueDist;
  const invA = 1 / (a.mass > 0 ? a.mass : 1);
  const invB = 1 / (b.mass > 0 ? b.mass : 1);
  const invSum = invA + invB;

  // 位置纠正：按逆质量分配，彻底消除重叠。
  const push = (penetration * correction) / invSum;
  a.x -= nx * push * invA;
  a.y -= ny * push * invA;
  b.x += nx * push * invB;
  b.y += ny * push * invB;

  // 沿法线的相对速度；只有相互接近时才施加冲量。
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const vn = rvx * nx + rvy * ny;
  let impulse = 0;
  if (vn < 0) {
    impulse = (-(1 + restitution) * vn) / invSum;
    a.vx -= impulse * invA * nx;
    a.vy -= impulse * invA * ny;
    b.vx += impulse * invB * nx;
    b.vy += impulse * invB * ny;
  }

  return { nx, ny, penetration, impulse, vn };
}

/**
 * 速度安全边界：防止速度无限增长，也防止状态结束后永久停住。
 * 仅在速度非有限、超过上限或低于下限时介入。
 */
export function enforceSpeedBounds(body, minSpeed, maxSpeed) {
  let vx = Number.isFinite(body.vx) ? body.vx : 0;
  let vy = Number.isFinite(body.vy) ? body.vy : 0;
  let speed = Math.hypot(vx, vy);
  if (!Number.isFinite(speed) || speed < 1e-9) {
    const angle = Number.isFinite(body.facing) ? body.facing : 0;
    const kick = Math.max(minSpeed, 0);
    body.vx = Math.cos(angle) * kick;
    body.vy = Math.sin(angle) * kick;
    return;
  }
  if (speed > maxSpeed && maxSpeed > 0) {
    const scale = maxSpeed / speed;
    vx *= scale;
    vy *= scale;
  } else if (speed < minSpeed) {
    const scale = minSpeed / speed;
    vx *= scale;
    vy *= scale;
  }
  body.vx = vx;
  body.vy = vy;
}

export function distanceSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/** 点到线段的最近距离平方。 */
export function segmentPointDistanceSq(ax, ay, bx, by, px, py) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-12) return distanceSq(ax, ay, px, py);
  let t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
  t = clamp(t, 0, 1);
  return distanceSq(ax + abx * t, ay + aby * t, px, py);
}
