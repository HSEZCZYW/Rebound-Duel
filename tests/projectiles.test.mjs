import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, freezeEntity, makeLabSim } from './helpers/fixtures.mjs';

function setupDummyBattle({ seed = 7, arenaId = 'square', fighterIds = ['dummy', 'dummy'] } = {}) {
  const { sim } = makeLabSim({ seed, fighterIds, arenaId });
  for (const entity of sim.entities) freezeEntity(entity);
  return sim;
}

test('快速投射物连续扫掠命中：单步位移远大于目标直径也不会穿透', () => {
  const sim = setupDummyBattle();
  const [p1, p2] = sim.entities;
  p1.x = 150;
  p1.y = 320;
  p2.x = 490;
  p2.y = 320;
  const projectile = sim.ctx.spawnProjectile({
    kind: 'fast',
    sourceId: p1.id,
    x: 150,
    y: 320,
    vx: 50000,
    vy: 0,
    speed: 50000,
    hitRadius: 4,
    offsets: [0],
    wallRadius: 4,
    lifetime: 2.5,
    maxBounces: 0,
    damage: 7
  });
  assert.ok(projectile);
  sim.step();
  assert.equal(p2.hp, 93, '高速投射物应在一步内命中并造成伤害');
  assert.equal(sim.projectiles.length, 0);
  assert.equal(eventsOf(sim, 'hit').length, 1);
  assert.equal(eventsOf(sim, 'hit')[0].amount, 7);
  assert.equal(eventsOf(sim, 'damage')[0].amount, 7);
});

test('胶囊近似碰撞：沿速度方向的采样圆扩展命中范围，横向不误伤', () => {
  const hitSim = setupDummyBattle({ arenaId: 'open', seed: 8 });
  const [hp1, hp2] = hitSim.entities;
  freezeEntity(hp1);
  hp2.x = 700;
  hp2.y = 500;
  // 从 (670,500) 只走一小步：只有靠 offsets 前端采样圆（+20）才够到目标
  hitSim.ctx.spawnProjectile({
    kind: 'capsule',
    sourceId: hp1.id,
    x: 670,
    y: 500,
    vx: 10,
    vy: 0,
    speed: 10,
    hitRadius: 5,
    offsets: [-20, 0, 20],
    lifetime: 2,
    maxBounces: 0,
    damage: 4
  });
  hitSim.step();
  assert.equal(hp2.hp, 96, '前端采样圆在 20 单位偏移处接触应命中');

  const missSim = setupDummyBattle({ arenaId: 'open', seed: 9 });
  const [mp1, mp2] = missSim.entities;
  mp2.x = 700;
  mp2.y = 530; // 横向偏移 30 > 目标半径 24 + 碰撞半径 5
  missSim.ctx.spawnProjectile({
    kind: 'capsule',
    sourceId: mp1.id,
    x: 600,
    y: 500,
    vx: 10,
    vy: 0,
    speed: 10,
    hitRadius: 5,
    offsets: [-20, 0, 20],
    lifetime: 2,
    maxBounces: 0,
    damage: 4
  });
  for (let i = 0; i < 30; i += 1) missSim.step();
  assert.equal(mp2.hp, 100, '横向偏离的投射物不应命中');
});

test('投射物寿命：到寿命前存活，超过设定寿命后销毁并记录 lifetime', () => {
  const sim = setupDummyBattle({ arenaId: 'open' });
  const [p1] = sim.entities;
  sim.ctx.spawnProjectile({
    kind: 'lifetimeProbe',
    sourceId: p1.id,
    x: 500,
    y: 500,
    vx: 100,
    vy: 0,
    speed: 100,
    hitRadius: 5,
    lifetime: 0.1,
    maxBounces: 5,
    damage: 3
  });
  for (let i = 0; i < 11; i += 1) sim.step();
  assert.equal(sim.projectiles.length, 1, '0.1 秒寿命的投射物在 11 步（约 0.0917 秒）时仍存活');
  sim.step();
  assert.equal(sim.projectiles.length, 0, '第 12 步达到寿命后应销毁');
  const expired = eventsOf(sim, 'projectileExpire');
  assert.equal(expired.length, 1);
  assert.equal(expired[0].reason, 'lifetime');
  assert.equal(expired[0].projectileId, 'proj-1');
  assert.equal(eventsOf(sim, 'hit').length, 0);
});

test('墙壁反弹次数：maxBounces=1 时反弹一次后存活，第二次碰墙销毁', () => {
  const sim = setupDummyBattle();
  const [p1, p2] = sim.entities;
  p2.x = 150;
  p2.y = 560;
  sim.ctx.spawnProjectile({
    kind: 'bounceProbe',
    sourceId: p1.id,
    x: 610,
    y: 120,
    vx: 600,
    vy: 0,
    speed: 600,
    hitRadius: 5,
    wallRadius: 8,
    lifetime: 5,
    maxBounces: 1,
    damage: 3
  });
  let bouncedWhileAlive = false;
  let steps = 0;
  while (sim.projectiles.length > 0 && steps < 600) {
    sim.step();
    steps += 1;
    if (sim.projectiles.length > 0 && sim.projectiles[0].bounces === 1) bouncedWhileAlive = true;
    if (steps === 3) {
      assert.equal(sim.projectiles.length, 1, '第一次碰墙后仍应存活');
    }
  }
  assert.equal(sim.projectiles.length, 0);
  assert.ok(steps < 600);
  assert.equal(bouncedWhileAlive, true, '应能观察到反弹后仍存活的状态');
  const bounceEvents = eventsOf(sim, 'projectileBounce');
  assert.equal(bounceEvents.length, 1, '整张牌最多反弹一次');
  assert.equal(bounceEvents[0].remainingBounces, 0);
  assert.equal(bounceEvents[0].bounces, 1);
  const expired = eventsOf(sim, 'projectileExpire');
  assert.equal(expired.length, 1);
  assert.equal(expired[0].reason, 'wall');
});

test('墙壁反弹次数：maxBounces=0 时首次触墙即销毁且不产生反弹事件', () => {
  const sim = setupDummyBattle();
  const [p1, p2] = sim.entities;
  p2.x = 150;
  p2.y = 560;
  sim.ctx.spawnProjectile({
    kind: 'noBounceProbe',
    sourceId: p1.id,
    x: 610,
    y: 120,
    vx: 600,
    vy: 0,
    speed: 600,
    hitRadius: 5,
    wallRadius: 8,
    lifetime: 5,
    maxBounces: 0,
    damage: 3
  });
  for (let i = 0; i < 8; i += 1) sim.step();
  assert.equal(sim.projectiles.length, 0);
  assert.equal(eventsOf(sim, 'projectileBounce').length, 0);
  const expired = eventsOf(sim, 'projectileExpire');
  assert.equal(expired.length, 1);
  assert.equal(expired[0].reason, 'wall');
});

test('单张投射物最多造成一次伤害，即使目标一直停在路径上', () => {
  const sim = setupDummyBattle();
  const [p1, p2] = sim.entities;
  p1.x = 150;
  p1.y = 320;
  p2.x = 490;
  p2.y = 320;
  sim.ctx.spawnProjectile({
    kind: 'onceProbe',
    sourceId: p1.id,
    x: 400,
    y: 320,
    vx: 500,
    vy: 0,
    speed: 500,
    hitRadius: 5,
    offsets: [-5, 0, 5],
    lifetime: 5,
    maxBounces: 1,
    damage: 5
  });
  for (let i = 0; i < 200; i += 1) sim.step();
  assert.equal(p2.hp, 95, '只应扣除一次 5 点伤害');
  assert.equal(eventsOf(sim, 'hit').length, 1);
  assert.equal(eventsOf(sim, 'damage').length, 1);
  assert.equal(sim.projectiles.length, 0);
});

test('场景边界：正方形场景投射物反弹，无边界场景不反弹', () => {
  const sim = setupDummyBattle();
  const [p1, p2] = sim.entities;
  p2.x = 150;
  p2.y = 560;
  sim.ctx.spawnProjectile({
    kind: 'arenaBounce',
    sourceId: p1.id,
    x: 610,
    y: 120,
    vx: 600,
    vy: 0,
    speed: 600,
    hitRadius: 5,
    wallRadius: 8,
    lifetime: 5,
    maxBounces: 3
  });
  for (let i = 0; i < 20; i += 1) sim.step();
  assert.ok(eventsOf(sim, 'projectileBounce').length >= 1);
  assert.ok(sim.projectiles.length === 1);
  assert.ok(sim.projectiles[0].vx < 0, '碰右墙后水平速度应反向');

  const openSim = setupDummyBattle({ arenaId: 'open' });
  const [op1, op2] = openSim.entities;
  op2.x = 1600;
  op2.y = 100;
  openSim.ctx.spawnProjectile({
    kind: 'noWall',
    sourceId: op1.id,
    x: 1990,
    y: 500,
    vx: 300,
    vy: 0,
    speed: 300,
    hitRadius: 5,
    wallRadius: 8,
    lifetime: 2,
    maxBounces: 2
  });
  for (let i = 0; i < 30; i += 1) openSim.step();
  assert.equal(eventsOf(openSim, 'projectileBounce').length, 0);
  assert.equal(openSim.projectiles.length, 1);
  assert.ok(openSim.projectiles[0].x > 2000, '无边界场景不应约束投射物');
});
