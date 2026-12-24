import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import { createConfig } from '../src/config/config.js';
import { BattleSession } from '../src/game/session.js';
import { squareArena } from '../src/arenas/square.js';
import {
  closeTo,
  createLabRegistries,
  eventsOf,
  freezeEntity,
  makeLabSim
} from './helpers/fixtures.mjs';

const DT = DEFAULT_CONFIG.simulation.fixedDt;

function hunterSim({ seed = 21, fighterIds = ['web_hunter', 'dummy'], skill = {}, dummyHp = 500, maxMatchTime = 10 } = {}) {
  const { sim } = makeLabSim({
    seed,
    fighterIds,
    overrides: {
      battle: { steeringRate: 0 },
      simulation: { maxMatchTime },
      characters: {
        dummy: { maxHp: dummyHp },
        web_hunter: { skill }
      }
    }
  });
  for (const entity of sim.entities) freezeEntity(entity);
  return sim;
}

function bounceOffLeft(sim, hunter, y = 320) {
  hunter.x = hunter.radius + 1;
  hunter.y = y;
  hunter.vx = -240;
  hunter.vy = 0;
  sim.step();
  return sim.fields.find((f) => !f.dead && f.kind === 'webThread' && f.sourceId === hunter.id) ?? null;
}

/** 真实撞左墙创建一条水平丝线，并把猎手固定在 (300,320) 使其拉长到 x=300。 */
function makeHorizontalThread(extraSkill = {}) {
  const sim = hunterSim({
    seed: 21,
    skill: {
      maxLength: 320,
      lifetime: 5,
      maxThreads: 6,
      wallCooldown: 0.3,
      minLength: 24,
      damage: 1,
      slowMultiplier: 0.7,
      slowDuration: 1.2,
      hitCooldown: 0.8,
      threadWidth: 4,
      ...extraSkill
    }
  });
  const [hunter, dummy] = sim.entities;
  dummy.x = 200;
  dummy.y = 150;
  const field = bounceOffLeft(sim, hunter, 320);
  hunter.x = 300;
  hunter.y = 320;
  hunter.vx = 0;
  hunter.vy = 0;
  sim.step();
  return { sim, hunter, dummy, field };
}

test('集中默认参数：织网猎手改为墙壁牵丝，旧圆形陷阱参数已移除', () => {
  const skill = DEFAULT_CONFIG.characters.web_hunter.skill;
  assert.equal(skill.id, 'wallSnare');
  assert.equal(skill.name, '墙壁牵丝');
  assert.equal(skill.maxLength, 320);
  assert.equal(skill.lifetime, 6.5);
  assert.equal(skill.maxThreads, 6);
  assert.equal(skill.wallCooldown, 0.3);
  assert.equal(skill.minLength, 24);
  assert.equal(skill.damage, 1);
  assert.equal(skill.slowMultiplier, 0.7);
  assert.equal(skill.slowDuration, 1.2);
  assert.equal(skill.hitCooldown, 0.8);
  assert.equal(skill.threadWidth, 4);
  for (const oldKey of ['trapLifetime', 'trapRadius', 'maxTraps', 'placementDistance', 'armTime']) {
    assert.equal(oldKey in skill, false, `旧陷阱参数 ${oldKey} 应移除`);
  }
});

test('真实撞墙通知：接触点/法线/对象/时间，非反弹不触发，同一步与冷却内不重复建丝', () => {
  // 场景层回调：仅有位置纠正、没有速度反向时不算真实反弹
  const calls = [];
  const context = {
    width: 640,
    height: 640,
    restitution: 1,
    time: 0.5,
    onWallContact(object, contact) {
      calls.push({ object, contact });
    }
  };
  const overlapAway = { x: 10, y: 100, vx: 120, vy: 0 };
  assert.equal(squareArena.constrainBall(overlapAway, 24, context), true);
  assert.equal(calls.length, 0, '被拉回边界但未反弹不应通知');

  const hitBody = { x: 23, y: 100, vx: -240, vy: 0 };
  assert.equal(squareArena.constrainBall(hitBody, 24, context), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].object, hitBody);
  assert.equal(calls[0].contact.side, 'left');
  assert.equal(calls[0].contact.x, 0);
  assert.equal(calls[0].contact.y, 100);
  assert.equal(calls[0].contact.nx, 1);
  assert.equal(calls[0].contact.ny, 0);
  assert.equal(calls[0].contact.time, 0.5);

  const sim = hunterSim();
  const [hunter, dummy] = sim.entities;
  dummy.x = 560;
  dummy.y = 560;
  hunter.x = 25;
  hunter.y = 300;
  hunter.vx = -240;
  hunter.vy = 0;
  sim.step();

  const bounces = eventsOf(sim, 'wallBounce', { entityId: hunter.id });
  assert.equal(bounces.length, 1);
  assert.equal(bounces[0].x, 0);
  assert.equal(bounces[0].y, 300);
  assert.equal(bounces[0].nx, 1);
  assert.equal(bounces[0].ny, 0);
  assert.equal(bounces[0].side, 'left');
  closeTo(assert, bounces[0].time, DT, 1e-9);

  const threads = () => sim.fields.filter((f) => !f.dead && f.kind === 'webThread' && f.sourceId === hunter.id);
  assert.equal(threads().length, 1);
  const thread = threads()[0];
  assert.equal(thread.x, 0);
  assert.equal(thread.y, 300);
  assert.deepEqual(thread.data.anchor, { x: 0, y: 300 });
  assert.equal(thread.data.anchorX, 0);
  assert.equal(thread.data.anchorY, 300);
  assert.equal(thread.data.active, true);
  assert.equal(thread.radius, 2);
  assert.equal(thread.lifetime, 6.5);
  closeTo(assert, thread.data.endX, 24, 1e-9);
  closeTo(assert, thread.data.endY, 300, 1e-9);
  closeTo(assert, thread.data.length, 24, 1e-9);
  const casts = eventsOf(sim, 'cast', { entityId: hunter.id });
  assert.equal(casts.length, 1);
  assert.equal(casts[0].phase, 'anchor');
  assert.equal(casts[0].x, 0);
  assert.equal(casts[0].y, 300);
  assert.equal(casts[0].fieldId, thread.id);
  assert.equal(hunter.state.activeThreadId, thread.id);
  assert.equal(hunter.state.anchors.length, 1);

  // 同一步再次触发墙面约束（模拟碰撞迭代/子步），不应创建第二根
  hunter.x = hunter.radius - 1;
  hunter.y = 280;
  hunter.vx = -240;
  sim.arena.constrainBall(hunter, hunter.radius, sim.arenaContext);
  assert.equal(threads().length, 1, '同一步内重复碰墙只保留一根丝线');

  // 0.3 秒触发冷却内的真实反弹也不创建
  hunter.x = hunter.radius + 1;
  hunter.y = 260;
  hunter.vx = -240;
  hunter.vy = 0;
  sim.step();
  assert.equal(threads().length, 1, '撞墙触发冷却内不应新建丝线');
  assert.ok(eventsOf(sim, 'wallBounce', { entityId: hunter.id }).length >= 2);

  // 冷却结束后再次真实反弹：固定旧丝线并新建下一根
  hunter.vx = 0;
  hunter.vy = 0;
  while (sim.time + 1e-9 < DT + 0.3) sim.step();
  hunter.x = hunter.radius + 1;
  hunter.y = 250;
  hunter.vx = -240;
  hunter.vy = 0;
  sim.step();
  assert.equal(threads().length, 2, '冷却结束后应创建下一根丝线');
  assert.equal(thread.data.active, false, '旧丝线在碰到另一面墙时应固定');
  assert.equal(thread.data.fixed, true);
  const newest = threads().find((f) => f.id !== thread.id);
  assert.equal(newest.data.active, true);
  assert.equal(newest.data.anchorY, 250);
  assert.equal(hunter.state.anchors.length, 2);
});

test('拐角只创建一根丝线，锚点位于真实墙面接触点', () => {
  const sim = hunterSim({ seed: 22 });
  const [hunter, dummy] = sim.entities;
  dummy.x = 560;
  dummy.y = 560;
  hunter.x = hunter.radius + 1;
  hunter.y = hunter.radius + 1;
  hunter.vx = -240;
  hunter.vy = -240;
  sim.step();
  const threads = sim.fields.filter((f) => !f.dead && f.kind === 'webThread' && f.sourceId === hunter.id);
  assert.equal(threads.length, 1, '拐角同时碰两面墙只创建一根丝线');
  const thread = threads[0];
  assert.equal(thread.x, 0);
  assert.equal(thread.y, 24);
  assert.equal(thread.data.anchorX, 0);
  assert.equal(thread.data.anchorY, 24);
  assert.equal(eventsOf(sim, 'cast', { entityId: hunter.id, phase: 'anchor' }).length, 1);
  assert.equal(hunter.state.anchors.length, 1);
});

test('丝线随织网猎手拉长，达到最大长度后末端固定在原地，并在寿命到期时清理', () => {
  const sim = hunterSim({
    seed: 23,
    skill: {
      maxLength: 100,
      lifetime: 1.2,
      maxThreads: 6,
      wallCooldown: 0,
      minLength: 24,
      damage: 1,
      slowMultiplier: 0.7,
      slowDuration: 1.2,
      hitCooldown: 0.8,
      threadWidth: 4
    }
  });
  const [hunter, dummy] = sim.entities;
  dummy.x = 580;
  dummy.y = 580;
  const first = bounceOffLeft(sim, hunter, 320);
  assert.ok(first);
  const cast = eventsOf(sim, 'cast', { entityId: hunter.id, phase: 'anchor' })[0];
  assert.ok(cast);
  // 反弹后继续向右移动，丝线逐渐拉长
  let maxSeen = first.data.length;
  let reachedMax = false;
  for (let i = 0; i < 200 && !reachedMax; i += 1) {
    sim.step();
    maxSeen = Math.max(maxSeen, first.data.length);
    assert.ok(first.data.length <= 100 + 1e-9, '丝线长度不得超过最大长度');
    assert.ok(first.data.length <= first.lifetime * 240 + 1, '长度不应离谱');
    if (first.data.maxReached) reachedMax = true;
  }
  assert.equal(reachedMax, true, '移动足够远后应达到最大长度');
  closeTo(assert, first.data.length, 100, 1e-9);
  assert.equal(first.data.active, false);
  assert.equal(first.data.fixed, true);
  closeTo(assert, first.data.endX, 100, 1e-9);
  closeTo(assert, first.data.endY, 320, 1e-9);
  assert.ok(first.data.endX >= 0 && first.data.endX <= 640);
  assert.ok(first.data.endY >= 0 && first.data.endY <= 640);
  const frozenX = first.data.endX;
  const frozenY = first.data.endY;
  for (let i = 0; i < 30; i += 1) sim.step();
  closeTo(assert, first.data.endX, frozenX, 1e-9, '达到最大长度后末端不应继续延伸');
  closeTo(assert, first.data.endY, frozenY, 1e-9);
  assert.equal(first.dead, false, '未到期前丝线应留在场上');

  // 跑到寿命结束
  let expired = null;
  for (let i = 0; i < 300 && !expired; i += 1) {
    sim.step();
    assert.ok(first.dead || first.age <= first.lifetime + DT + 1e-9);
    const expires = eventsOf(sim, 'fieldExpire', { fieldId: first.id });
    if (expires.length) expired = expires[0];
  }
  const expire = expired;
  assert.ok(expire, '丝线寿命到期应发出 fieldExpire');
  assert.equal(expire.reason, 'lifetime');
  closeTo(assert, expire.time - cast.time, 1.2, DT + 1e-9, '寿命从创建时开始计');
  assert.equal(hunter.state.activeThreadId, null);
  assert.equal(hunter.state.anchors.length, 0);
  assert.equal(hunter.state.lastAnchor, null);
  assert.equal(sim.fields.filter((f) => f.kind === 'webThread').length, 0);
});

test('最大同时存在数量：优先移除最旧丝线，并固定上一根仍在拉出的丝线', () => {
  const sim = hunterSim({
    seed: 24,
    skill: {
      maxLength: 200,
      lifetime: 10,
      maxThreads: 2,
      wallCooldown: 0,
      minLength: 24,
      damage: 1,
      slowMultiplier: 0.7,
      slowDuration: 1.2,
      hitCooldown: 0.8,
      threadWidth: 4
    }
  });
  const [hunter, dummy] = sim.entities;
  dummy.x = 560;
  dummy.y = 560;

  const first = bounceOffLeft(sim, hunter, 300);
  assert.ok(first);

  // 第二根：撞上墙
  hunter.x = 300;
  hunter.y = hunter.radius + 1;
  hunter.vx = 0;
  hunter.vy = -240;
  sim.step();
  const afterSecond = sim.fields.filter((f) => !f.dead && f.kind === 'webThread' && f.sourceId === hunter.id);
  assert.equal(afterSecond.length, 2);
  const second = afterSecond.find((f) => f.id !== first.id);
  assert.equal(second.data.anchorY, 0);
  assert.equal(first.data.active, false, '碰到新墙后旧丝线应固定');
  assert.ok(first.data.length <= 200 + 1e-9);
  assert.equal(second.data.active, true);

  // 第三根：撞下墙，数量达到上限 2，应移除最旧的 first
  hunter.x = 300;
  hunter.y = 640 - hunter.radius - 1;
  hunter.vx = 0;
  hunter.vy = 240;
  sim.step();
  const afterThird = sim.fields.filter((f) => !f.dead && f.kind === 'webThread' && f.sourceId === hunter.id);
  assert.equal(afterThird.length, 2, '同时存在的丝线不超过 maxThreads');
  assert.equal(afterThird.some((f) => f.id === first.id), false, '最旧丝线应被移除');
  assert.deepEqual(afterThird.map((f) => f.id), [second.id, afterThird[1].id]);
  const third = afterThird.find((f) => f.id !== second.id);
  assert.equal(third.data.anchorY, 640);
  assert.equal(second.data.active, false, '碰到第三面墙后第二根丝线应固定');
  assert.equal(third.data.active, true);
  assert.equal(eventsOf(sim, 'fieldRemove', { fieldId: first.id, reason: 'maxThreads' }).length, 1);
  assert.equal(hunter.state.anchors.length, 2);
  assert.equal(hunter.state.anchors.some((a) => a.fieldId === first.id), false);
  assert.equal(hunter.state.anchors.some((a) => a.fieldId === third.id), true);
});

test('穿过丝线：高速穿越受伤并施加减速，同一目标冷却 0.8s，命中后保留并可按冷却再次触发', () => {
  const { sim, hunter, dummy, field } = makeHorizontalThread();
  assert.ok(field);
  closeTo(assert, field.data.endX, 300, 1e-9);
  closeTo(assert, field.data.endY, 320, 1e-9);
  const hpBefore = dummy.hp;

  // 先放到丝线上方（不接触），更新轨迹起点
  dummy.x = 200;
  dummy.y = 280;
  sim.step();
  assert.equal(dummy.hp, hpBefore, '距丝线 40 > 半径24+半宽2 不应命中');

  // 单步穿越丝线
  dummy.y = 360;
  sim.step();
  assert.equal(dummy.hp, hpBefore - 1, '穿越丝线应受到 1 点技能伤害');
  const hits1 = eventsOf(sim, 'hit', { kind: 'web', targetId: dummy.id });
  assert.equal(hits1.length, 1);
  assert.equal(hits1[0].attackType, 'skill');
  assert.equal(hits1[0].amount, 1);
  assert.equal(hits1[0].sourceId, hunter.id);
  const dmg1 = eventsOf(sim, 'damage', { kind: 'web', targetId: dummy.id });
  assert.equal(dmg1.length, 1);
  assert.equal(dmg1[0].attackType, 'skill');
  assert.equal(eventsOf(sim, 'webTrigger', { targetId: dummy.id }).length, 1);
  const slow = sim.ctx.getStatuses(dummy, 'webSlow');
  assert.equal(slow.length, 1);
  assert.equal(slow[0].sourceId, hunter.id);
  closeTo(assert, slow[0].moveMultiplier, 0.7, 1e-9);
  closeTo(assert, slow[0].remaining, 1.2, 1e-9);
  assert.equal(sim.statusManager.getMoveFactor(dummy), 0.7);
  assert.equal(field.dead, false, '丝线命中后应保留');
  const firstHitTime = hits1[0].time;

  // 0.8 秒共享冷却内再次穿越不造成伤害
  dummy.y = 280;
  sim.step();
  assert.equal(eventsOf(sim, 'hit', { kind: 'web', targetId: dummy.id }).length, 1);
  assert.equal(dummy.hp, hpBefore - 1);

  while (sim.time + 1e-9 < firstHitTime + 0.8) {
    sim.step();
    assert.equal(eventsOf(sim, 'hit', { kind: 'web', targetId: dummy.id }).length, 1);
  }
  // 冷却结束后再次穿越：再次触发并刷新减速
  dummy.y = 360;
  sim.step();
  const hits2 = eventsOf(sim, 'hit', { kind: 'web', targetId: dummy.id });
  assert.equal(hits2.length, 2, '冷却后同一目标可再次被丝线命中');
  assert.ok(hits2[1].time - hits2[0].time >= 0.8 - 1e-9, '同一所有者对同一目标的丝线伤害共享 0.8s 冷却');
  assert.equal(dummy.hp, hpBefore - 2);
  const slowAfter = sim.ctx.getStatuses(dummy, 'webSlow');
  assert.equal(slowAfter.length, 1, '减速只刷新持续时间，不叠加成多层');
  closeTo(assert, slowAfter[0].moveMultiplier, 0.7, 1e-9);
  closeTo(assert, slowAfter[0].remaining, 1.2, 1e-9);
  assert.equal(sim.statusManager.getMoveFactor(dummy), 0.7);
  assert.equal(field.dead, false);

  // 高速穿越：单步位移远大于丝线宽度和目标直径也能命中
  const fast = makeHorizontalThread({ hitCooldown: 0.8 });
  fast.dummy.x = 200;
  fast.dummy.y = 100;
  fast.sim.step();
  fast.dummy.y = 600;
  fast.sim.step();
  assert.equal(fast.dummy.hp, 499, '单步高速穿过丝线应命中');
  assert.equal(eventsOf(fast.sim, 'hit', { kind: 'web', targetId: fast.dummy.id }).length, 1);
});

test('多根丝线对同一目标共享所有者级冷却，不会同帧叠加伤害', () => {
  const sim = hunterSim({
    seed: 25,
    skill: {
      maxLength: 320,
      lifetime: 5,
      maxThreads: 6,
      wallCooldown: 0,
      minLength: 24,
      damage: 1,
      slowMultiplier: 0.7,
      slowDuration: 1.2,
      hitCooldown: 0.8,
      threadWidth: 4
    }
  });
  const [hunter, dummy] = sim.entities;
  dummy.x = 500;
  dummy.y = 500;

  // 丝线 A：左墙 (0,320) 水平延伸到上限 (320,320) 后固定
  const threadA = bounceOffLeft(sim, hunter, 320);
  hunter.x = 320;
  hunter.y = 320;
  hunter.vx = 0;
  hunter.vy = 0;
  sim.step();
  assert.equal(threadA.data.maxReached, true);
  closeTo(assert, threadA.data.endX, 320, 1e-9);

  // 丝线 B：上墙 (50,0) 垂直延伸到上限 (50,320) 后固定，与 A 在 (50,320) 相交
  hunter.x = 50;
  hunter.y = hunter.radius + 1;
  hunter.vx = 0;
  hunter.vy = -240;
  sim.step();
  const threadB = sim.fields.find(
    (f) => !f.dead && f.kind === 'webThread' && f.sourceId === hunter.id && f.id !== threadA.id
  );
  assert.ok(threadB);
  hunter.x = 50;
  hunter.y = 400;
  hunter.vx = 0;
  hunter.vy = 0;
  sim.step();
  assert.equal(threadB.data.maxReached, true);
  closeTo(assert, threadB.data.endX, 50, 1e-9);
  closeTo(assert, threadB.data.endY, 320, 1e-9);

  dummy.x = 200;
  dummy.y = 200;
  sim.step();
  dummy.x = 50;
  dummy.y = 320;
  sim.step();
  const hitsAtIntersection = eventsOf(sim, 'hit', { kind: 'web', targetId: dummy.id });
  assert.equal(hitsAtIntersection.length, 1, '两根丝线同帧覆盖同一目标只结算一次');
  assert.equal(dummy.hp, 499);
  assert.equal(sim.ctx.getStatuses(dummy, 'webSlow').length, 1);

  // 目标停在交点，0.8s 后只应由其中一根再次触发一次
  for (let i = 0; i < 110; i += 1) sim.step();
  const allHits = eventsOf(sim, 'hit', { kind: 'web', targetId: dummy.id });
  assert.equal(allHits.length, 2, '共享冷却下每 0.8s 最多一次丝线伤害');
  for (let i = 1; i < allHits.length; i += 1) {
    assert.ok(allHits[i].time - allHits[i - 1].time >= 0.8 - 1e-9);
  }
});

test('敌我识别：敌方主球与敌方召唤物受伤，自身/己方召唤物不受伤害和减速', () => {
  const { sim, hunter, dummy, field } = makeHorizontalThread();
  const ally = sim.ctx.spawnField({
    kind: 'allyProbe',
    sourceId: hunter.id,
    x: 100,
    y: 320,
    radius: 10,
    maxHp: 20,
    lifetime: 3
  });
  const enemySummon = sim.ctx.spawnField({
    kind: 'enemyProbe',
    sourceId: dummy.id,
    x: 160,
    y: 320,
    radius: 10,
    maxHp: 20,
    lifetime: 3
  });
  assert.ok(ally && enemySummon);
  const hunterHp = hunter.hp;
  const dummyHp = dummy.hp;
  sim.step();
  assert.equal(enemySummon.hp, 19, '敌方召唤物穿越/接触丝线应受到技能伤害');
  assert.equal(ally.hp, 20, '己方召唤物不应受到丝线敌对效果');
  assert.equal(hunter.hp, hunterHp, '自身不受自身丝线伤害');
  assert.equal(dummy.hp, dummyHp, '未接触丝线的主球不受伤害');
  assert.equal(hunter.statuses.length, 0);
  const summonHits = eventsOf(sim, 'hit', { kind: 'web', targetId: enemySummon.id });
  assert.equal(summonHits.length, 1);
  assert.equal(summonHits[0].targetType, 'summon');
  assert.equal(summonHits[0].ownerId, dummy.id);
  assert.equal(eventsOf(sim, 'damage', { kind: 'web', targetId: enemySummon.id }).length, 1);
  assert.equal(eventsOf(sim, 'hit', { kind: 'web', targetId: ally.id }).length, 0);

  // 不同目标拥有独立冷却：敌方主球随后穿越立刻受伤并减速
  dummy.y = 360;
  sim.step();
  assert.equal(dummy.hp, dummyHp - 1);
  const slow = sim.ctx.getStatuses(dummy, 'webSlow');
  assert.equal(slow.length, 1);
  assert.equal(slow[0].sourceId, hunter.id);
  assert.equal(field.dead, false);
});

test('控制期间暂停新建丝线，但已创建丝线继续生效', () => {
  // 强制控制中撞墙不创建
  const paused = hunterSim({ seed: 26 });
  const [hunterP, dummyP] = paused.entities;
  dummyP.x = 560;
  dummyP.y = 560;
  paused.ctx.applyStatus(hunterP, {
    type: 'webTestControl',
    label: '测试控制',
    duration: 2,
    control: true,
    preventsSkills: true
  });
  hunterP.x = hunterP.radius + 1;
  hunterP.y = 300;
  hunterP.vx = -240;
  hunterP.vy = 0;
  paused.step();
  assert.equal(eventsOf(paused, 'wallBounce', { entityId: hunterP.id }).length, 1, '仍发生真实物理反弹');
  assert.equal(paused.fields.filter((f) => f.kind === 'webThread').length, 0, '受控时不应主动创建丝线');
  assert.equal(hunterP.state.activeThreadId, null);
  assert.equal(hunterP.state.anchors.length, 0);

  // 已创建丝线在猎手被控制后仍可命中敌人
  const { sim, hunter, dummy, field } = makeHorizontalThread();
  sim.ctx.applyControl(dummy, hunter, { type: 'stun', label: '眩晕', duration: 2 });
  assert.equal(sim.ctx.isPinned(hunter), true);
  dummy.y = 360;
  sim.step();
  assert.equal(dummy.hp, 499, '猎手受控时既有丝线仍应造成伤害');
  assert.equal(sim.ctx.getStatuses(dummy, 'webSlow').length, 1);
  assert.equal(field.dead, false);
});

test('镜像对战：双方丝线按所有者隔离，各自命中敌方且不误伤自己', () => {
  const { sim } = makeLabSim({
    seed: 27,
    fighterIds: ['web_hunter', 'web_hunter'],
    overrides: {
      battle: { steeringRate: 0 },
      simulation: { maxMatchTime: 10 },
      characters: {
        web_hunter: {
          skill: {
            maxLength: 320,
            lifetime: 5,
            maxThreads: 6,
            wallCooldown: 0,
            minLength: 24,
            damage: 1,
            slowMultiplier: 0.7,
            slowDuration: 1.2,
            hitCooldown: 0.8,
            threadWidth: 4
          }
        }
      }
    }
  });
  const [p1, p2] = sim.entities;
  freezeEntity(p1);
  freezeEntity(p2);
  assert.notEqual(p1.state, p2.state);

  // P1 左墙丝线 A：y=200, x=0..200
  p1.x = 25;
  p1.y = 200;
  p1.vx = -240;
  p1.vy = 0;
  p2.x = 500;
  p2.y = 500;
  sim.step();
  const threadA = sim.fields.find((f) => !f.dead && f.kind === 'webThread' && f.sourceId === p1.id);
  p1.x = 200;
  p1.y = 200;
  p1.vx = 0;
  p1.vy = 0;
  sim.step();
  assert.ok(threadA);

  // P2 右墙丝线 B：y=450, x=440..640
  p2.x = 615;
  p2.y = 450;
  p2.vx = 240;
  p2.vy = 0;
  sim.step();
  const threadB = sim.fields.find((f) => !f.dead && f.kind === 'webThread' && f.sourceId === p2.id);
  p2.x = 440;
  p2.y = 450;
  p2.vx = 0;
  p2.vy = 0;
  sim.step();
  assert.ok(threadB);
  assert.notEqual(threadA.id, threadB.id);
  assert.equal(p1.state.activeThreadId, threadA.id);
  assert.equal(p2.state.activeThreadId, threadB.id);
  assert.equal(p1.state.anchors.length, 1);
  assert.equal(p2.state.anchors.length, 1);
  assert.equal(threadA.data.anchorX, 0);
  assert.equal(threadB.data.anchorX, 640);
  assert.equal(sim.fields.filter((f) => f.kind === 'webThread').length, 2);

  // P1 穿过自己的丝线 A 不受伤
  p1.x = 100;
  p1.y = 260;
  sim.step();
  p1.y = 140;
  sim.step();
  assert.equal(p1.hp, p1.maxHp, '自身丝线不伤害自己');
  assert.equal(p1.statuses.length, 0);

  // 把 P1 挪到安全位置，避免与随后测试的 P2 重叠触发普攻
  p1.x = 300;
  p1.y = 100;
  sim.step();

  // P2 穿过 P1 的丝线 A：受伤并减速，来源为 P1
  p2.x = 100;
  p2.y = 260;
  sim.step();
  p2.y = 140;
  sim.step();
  assert.equal(p2.hp, p2.maxHp - 1);
  assert.equal(p1.hp, p1.maxHp);
  const p2Slow = sim.ctx.getStatuses(p2, 'webSlow');
  assert.equal(p2Slow.length, 1);
  assert.equal(p2Slow[0].sourceId, p1.id);
  assert.equal(eventsOf(sim, 'hit', { kind: 'web', sourceId: p1.id, targetId: p2.id }).length, 1);

  // P1 穿过 P2 的丝线 B：受伤并减速，来源为 P2
  p1.x = 500;
  p1.y = 400;
  sim.step();
  p1.y = 500;
  sim.step();
  assert.equal(p1.hp, p1.maxHp - 1);
  assert.equal(p2.hp, p2.maxHp - 1);
  const p1Slow = sim.ctx.getStatuses(p1, 'webSlow');
  assert.equal(p1Slow.length, 1);
  assert.equal(p1Slow[0].sourceId, p2.id);
  assert.equal(eventsOf(sim, 'hit', { kind: 'web', sourceId: p2.id, targetId: p1.id }).length, 1);
  // 命中冷却按所有者隔离
  assert.ok(p1.state.hitCooldowns[p2.id] > 0);
  assert.ok(p2.state.hitCooldowns[p1.id] > 0);
  assert.equal(eventsOf(sim, 'hit', { kind: 'web', sourceId: p2.id, targetId: p2.id }).length, 0);
  assert.equal(eventsOf(sim, 'hit', { kind: 'web', sourceId: p1.id, targetId: p1.id }).length, 0);
});

test('清理：角色死亡、对战结束与重新开始时清空丝线、锚点、命中冷却和减速状态', () => {
  // 角色死亡 / 对战结束（击倒）
  {
    const { sim, hunter, dummy, field } = makeHorizontalThread();
    dummy.y = 360;
    sim.step();
    assert.equal(dummy.hp, 499);
    assert.equal(sim.ctx.getStatuses(dummy, 'webSlow').length, 1);
    assert.ok(Object.keys(hunter.state.hitCooldowns).length >= 1);
    assert.ok(field && !field.dead);
    sim.ctx.dealDamage(dummy, hunter, 999, { kind: 'probe' });
    sim.step();
    assert.equal(sim.finished, true);
    assert.equal(sim.result.reason, 'knockout');
    assert.equal(sim.fields.length, 0);
    assert.equal(hunter.state.activeThreadId, null);
    assert.deepEqual(hunter.state.anchors, []);
    assert.equal(hunter.state.lastAnchor, null);
    assert.deepEqual(hunter.state.hitCooldowns, {});
    assert.equal(dummy.statuses.length, 0);
  }

  // 超时结束
  {
    const sim = hunterSim({
      seed: 28,
      maxMatchTime: 0.6,
      skill: { wallCooldown: 0.3, lifetime: 6.5, maxThreads: 6, maxLength: 320, minLength: 24 }
    });
    const [hunter, dummy] = sim.entities;
    dummy.x = 200;
    dummy.y = 150;
    const field = bounceOffLeft(sim, hunter, 320);
    hunter.x = 300;
    hunter.y = 320;
    hunter.vx = 0;
    hunter.vy = 0;
    sim.step();
    dummy.y = 360;
    sim.step();
    assert.ok(field && dummy.hp === dummy.maxHp - 1);
    sim.runToEnd();
    assert.equal(sim.result.reason, 'timeout');
    assert.equal(sim.fields.length, 0);
    assert.equal(hunter.state.activeThreadId, null);
    assert.deepEqual(hunter.state.anchors, []);
    assert.deepEqual(hunter.state.hitCooldowns, {});
    assert.equal(dummy.statuses.length, 0);
  }

  // 会话重开：旧模拟彻底清理，新模拟状态全新
  {
    const config = createConfig({
      battle: { steeringRate: 0 },
      simulation: { maxMatchTime: 10 }
    });
    const { characterRegistry, arenaRegistry } = createLabRegistries();
    const session = new BattleSession({
      seed: 29,
      fighterIds: ['web_hunter', 'dummy'],
      arenaId: 'square',
      config,
      characterRegistry,
      arenaRegistry,
      autoStart: false
    });
    const oldSim = session.sim;
    const [oldHunter, oldDummy] = oldSim.entities;
    freezeEntity(oldHunter);
    freezeEntity(oldDummy);
    oldDummy.x = 200;
    oldDummy.y = 150;
    bounceOffLeft(oldSim, oldHunter, 320);
    oldHunter.x = 300;
    oldHunter.y = 320;
    oldHunter.vx = 0;
    oldHunter.vy = 0;
    oldSim.step();
    oldDummy.y = 360;
    oldSim.step();
    assert.equal(oldDummy.hp, 99);
    assert.ok(oldSim.fields.length >= 1);
    assert.ok(Object.keys(oldHunter.state.hitCooldowns).length >= 1);
    assert.equal(oldSim.ctx.getStatuses(oldDummy, 'webSlow').length, 1);

    session.restart({ autoStart: true });
    assert.equal(oldSim.abandoned, true);
    assert.equal(oldSim.fields.length, 0);
    assert.equal(oldHunter.state.activeThreadId, null);
    assert.deepEqual(oldHunter.state.anchors, []);
    assert.equal(oldHunter.state.lastAnchor, null);
    assert.deepEqual(oldHunter.state.hitCooldowns, {});
    assert.equal(oldDummy.statuses.length, 0);
    const newHunter = session.sim.entities[0];
    assert.notEqual(newHunter.state, oldHunter.state);
    assert.equal(newHunter.state.activeThreadId, null);
    assert.deepEqual(newHunter.state.anchors, []);
    assert.equal(newHunter.state.lastAnchor, null);
    assert.deepEqual(newHunter.state.hitCooldowns, {});
    assert.equal(session.sim.fields.length, 0);
  }
});
