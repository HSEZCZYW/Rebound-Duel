import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bounceCircleInRect,
  enforceSpeedBounds,
  resolveCircleCollision,
  segmentPointDistanceSq,
  turnToward
} from '../src/physics/circles.js';
import { sweepPointCircle } from '../src/physics/sweep.js';
import { bounceInRect } from '../src/physics/bounds.js';
import { squareArena } from '../src/arenas/square.js';
import { RNG } from '../src/core/rng.js';

const squareContext = { width: 640, height: 640, restitution: 1 };

test('四面墙反弹：左/右/上/下分别反射速度并纠正位置', () => {
  const left = { x: 10, y: 320, vx: -120, vy: 0 };
  assert.equal(squareArena.constrainBall(left, 24, squareContext), true);
  assert.equal(left.x, 24);
  assert.equal(left.vx, 120);

  const right = { x: 630, y: 320, vx: 120, vy: 0 };
  assert.equal(squareArena.constrainBall(right, 24, squareContext), true);
  assert.equal(right.x, 616);
  assert.equal(right.vx, -120);

  const top = { x: 320, y: 8, vx: 0, vy: -80 };
  assert.equal(squareArena.constrainBall(top, 24, squareContext), true);
  assert.equal(top.y, 24);
  assert.equal(top.vy, 80);

  const bottom = { x: 320, y: 635, vx: 0, vy: 90 };
  assert.equal(squareArena.constrainBall(bottom, 24, squareContext), true);
  assert.equal(bottom.y, 616);
  assert.equal(bottom.vy, -90);
});

test('角落同时碰两面墙：两轴分别反射，单次调用只算一次反弹', () => {
  const corner = { x: 2, y: 2, vx: -50, vy: -60 };
  const hit = bounceInRect(corner, 24, 640, 640, 1);
  assert.equal(hit.bounced, true);
  assert.deepEqual([corner.x, corner.y, corner.vx, corner.vy], [24, 24, 50, 60]);

  const inside = { x: 320, y: 320, vx: 50, vy: 60 };
  assert.equal(squareArena.constrainBall(inside, 24, squareContext), false);
  assert.deepEqual([inside.x, inside.y, inside.vx, inside.vy], [320, 320, 50, 60]);
});

test('恢复系数与重叠墙：球心在墙外时被拉回并反射，不产生 NaN', () => {
  const body = { x: -30, y: 700, vx: -10, vy: 20 };
  const hit = bounceCircleInRect(body, 24, 640, 640, 0.8);
  assert.equal(hit.bounced, true);
  assert.equal(body.x, 24);
  assert.equal(body.y, 616);
  assert.equal(body.vx, 8);
  assert.equal(body.vy, -16);
  assert.equal(Number.isFinite(body.x + body.y + body.vx + body.vy), true);
});

test('圆形弹性碰撞：等质量正碰交换速度，且不再重叠', () => {
  const a = { x: 300, y: 320, vx: 240, vy: 0, radius: 24, mass: 1, facing: 0 };
  const b = { x: 345, y: 320, vx: -240, vy: 0, radius: 24, mass: 1, facing: Math.PI };
  const hit = resolveCircleCollision(a, b, { restitution: 1 });
  assert.ok(hit);
  assert.ok(Math.abs(a.vx + 240) < 1e-9);
  assert.ok(Math.abs(b.vx - 240) < 1e-9);
  assert.ok(Math.abs(a.vy) < 1e-9 && Math.abs(b.vy) < 1e-9);
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= 48 - 1e-9);
  // 动量与动能守恒
  assert.ok(Math.abs(a.vx + b.vx - 0) < 1e-9);
  assert.ok(Math.abs(a.vx * a.vx + b.vx * b.vx - (240 * 240 * 2)) < 1e-6);
});

test('圆形碰撞：斜碰保持动量/动能，位置纠正消除重叠', () => {
  const rng = new RNG(99);
  for (let i = 0; i < 500; i += 1) {
    const a = { x: 320, y: 320, vx: rng.range(-240, 240), vy: rng.range(-240, 240), radius: rng.range(18, 28), mass: rng.range(0.5, 2), facing: 0 };
    const angle = rng.range(0, Math.PI * 2);
    const dist = rng.range(0, 100);
    const b = {
      x: a.x + Math.cos(angle) * dist,
      y: a.y + Math.sin(angle) * dist,
      vx: rng.range(-240, 240),
      vy: rng.range(-240, 240),
      radius: rng.range(18, 28),
      mass: rng.range(0.5, 2),
      facing: 0
    };
    const p0x = a.mass * a.vx + b.mass * b.vx;
    const p0y = a.mass * a.vy + b.mass * b.vy;
    const e0 = 0.5 * a.mass * (a.vx ** 2 + a.vy ** 2) + 0.5 * b.mass * (b.vx ** 2 + b.vy ** 2);
    const hit = resolveCircleCollision(a, b, { restitution: 1 });
    if (!hit) continue;
    const p1x = a.mass * a.vx + b.mass * b.vx;
    const p1y = a.mass * a.vy + b.mass * b.vy;
    const e1 = 0.5 * a.mass * (a.vx ** 2 + a.vy ** 2) + 0.5 * b.mass * (b.vx ** 2 + b.vy ** 2);
    assert.ok(Math.abs(p1x - p0x) < 1e-7, 'x 动量守恒');
    assert.ok(Math.abs(p1y - p0y) < 1e-7, 'y 动量守恒');
    assert.ok(Math.abs(e1 - e0) < 1e-6, '动能守恒');
    assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= a.radius + b.radius - 1e-9, '碰撞后不重叠');
    assert.ok([a.x, a.y, a.vx, a.vy, b.x, b.y, b.vx, b.vy].every(Number.isFinite));
  }
});

test('圆形碰撞：完全重合时确定性分离，不产生 NaN', () => {
  const a = { x: 100, y: 100, vx: 10, vy: 0, radius: 24, mass: 1 };
  const b = { x: 100, y: 100, vx: -10, vy: 0, radius: 24, mass: 1 };
  const hit = resolveCircleCollision(a, b);
  assert.ok(hit);
  assert.ok([a.x, a.y, a.vx, a.vy, b.x, b.y, b.vx, b.vy].every(Number.isFinite));
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= 48 - 1e-9);
});

test('连续碰撞扫掠：快速点命中圆、未命中返回 null、起点重叠返回 0', () => {
  const target = { x: 500, y: 320 };
  const hit = sweepPointCircle({ x: 100, y: 320 }, { x: 900, y: 320 }, target, 24);
  assert.ok(hit !== null && hit > 0 && hit < 1);
  const hitPoint = { x: 100 + 800 * hit, y: 320 };
  assert.ok(Math.abs(Math.hypot(hitPoint.x - target.x, hitPoint.y - target.y) - 24) < 1e-9);

  assert.equal(sweepPointCircle({ x: 100, y: 100 }, { x: 900, y: 100 }, target, 24), null);
  assert.equal(sweepPointCircle({ x: 100, y: 320 }, { x: 150, y: 320 }, target, 24), null);
  assert.equal(sweepPointCircle({ x: 490, y: 320 }, { x: 600, y: 320 }, target, 24), 0);
});

test('辅助几何：点到线段距离、角度转向', () => {
  assert.ok(Math.abs(segmentPointDistanceSq(0, 0, 10, 0, 5, 3) - 9) < 1e-12);
  assert.ok(Math.abs(segmentPointDistanceSq(0, 0, 10, 0, 14, 0) - 16) < 1e-12);
  assert.ok(Math.abs(segmentPointDistanceSq(2, 2, 2, 2, 5, 6) - 25) < 1e-12);
  assert.ok(Math.abs(turnToward(0, Math.PI / 2, 0.2) - 0.2) < 1e-12);
  assert.ok(Math.abs(turnToward(0, Math.PI / 2, 2) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(turnToward(Math.PI - 0.1, -Math.PI + 0.1, 0.05) - (Math.PI - 0.05)) < 1e-12);
});

test('速度边界：超速被限制、低速被补足、零速沿朝向恢复运动', () => {
  const body = { vx: 1000, vy: 0, facing: 0 };
  enforceSpeedBounds(body, 90, 360);
  assert.ok(Math.abs(Math.hypot(body.vx, body.vy) - 360) < 1e-9);

  const slow = { vx: 10, vy: 0, facing: 0 };
  enforceSpeedBounds(slow, 90, 360);
  assert.ok(Math.abs(Math.hypot(slow.vx, slow.vy) - 90) < 1e-9);

  const stopped = { vx: 0, vy: 0, facing: Math.PI / 2 };
  enforceSpeedBounds(stopped, 84, 360);
  assert.ok(Math.abs(stopped.vx) < 1e-9);
  assert.ok(Math.abs(stopped.vy - 84) < 1e-9);

  const broken = { vx: Number.NaN, vy: 5, facing: 0 };
  enforceSpeedBounds(broken, 84, 360);
  assert.equal(Number.isFinite(broken.vx + broken.vy), true);
});
