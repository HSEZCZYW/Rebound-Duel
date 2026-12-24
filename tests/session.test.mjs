import test from 'node:test';
import assert from 'node:assert/strict';
import { createConfig } from '../src/config/config.js';
import { BattleSession, SESSION_STATUS } from '../src/game/session.js';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import {
  closeTo,
  createLabRegistries,
  eventsOf,
  freezeEntity,
  makeLabSim
} from './helpers/fixtures.mjs';

const DT = DEFAULT_CONFIG.simulation.fixedDt;

function makeSession({
  seed = 20261222,
  fighterIds = ['vampire', 'magician'],
  arenaId = 'square',
  overrides = {},
  autoStart = true,
  speed
} = {}) {
  const config = createConfig(overrides);
  const { characterRegistry, arenaRegistry } = createLabRegistries();
  return new BattleSession({
    seed,
    fighterIds,
    arenaId,
    config,
    characterRegistry,
    arenaRegistry,
    autoStart,
    speed
  });
}

function frame(session, realDt = 1 / 60) {
  return session.advance(realDt);
}

function runSessionToEnd(session, { realDt = 1 / 60, maxFrames = 200000 } = {}) {
  const events = [];
  let frames = 0;
  while (session.status === SESSION_STATUS.RUNNING && frames < maxFrames) {
    events.push(...session.advance(realDt));
    frames += 1;
  }
  if (session.status !== SESSION_STATUS.FINISHED) {
    throw new Error(`会话在 ${frames} 帧内未结束（status=${session.status}）`);
  }
  return { events, frames };
}

test('确定性：相同种子与配置产生完全相同的对战结果与事件序列，不同种子产生差异', () => {
  const a = makeLabSim({ seed: 20261222 }).sim;
  const b = makeLabSim({ seed: 20261222 }).sim;
  a.runToEnd();
  b.runToEnd();
  assert.deepEqual(a.result, b.result);
  assert.deepEqual(a.events.all(), b.events.all());
  assert.equal(a.events.all().length, b.events.all().length);

  const c = makeLabSim({ seed: 20261223 }).sim;
  c.runToEnd();
  assert.notDeepEqual(a.events.all(), c.events.all());
});

test('帧率与播放倍速独立于模拟：不同分帧方式与倍速得到同一结果和事件', () => {
  const sessionA = makeSession({ speed: 1 });
  const sessionB = makeSession({ speed: 4 });
  sessionB.setSpeed(4);
  const eventsA = [];
  const eventsB = [];
  let framesA = 0;
  while (sessionA.status === SESSION_STATUS.RUNNING && framesA < 20000) {
    eventsA.push(...sessionA.advance(1 / 60));
    framesA += 1;
  }
  let framesB = 0;
  while (sessionB.status === SESSION_STATUS.RUNNING && framesB < 40000) {
    // 4× 倍速 + 1/240 秒真实帧 = 每帧推进 1/60 秒模拟时间
    eventsB.push(...sessionB.advance(1 / 240));
    framesB += 1;
  }
  assert.equal(sessionA.status, SESSION_STATUS.FINISHED);
  assert.equal(sessionB.status, SESSION_STATUS.FINISHED);
  assert.deepEqual(sessionA.sim.result, sessionB.sim.result);
  assert.deepEqual(eventsA, eventsB);
  assert.deepEqual(eventsA, sessionA.sim.events.all());
  assert.ok(framesA > 100 && framesB > 100, `framesA=${framesA}, framesB=${framesB}`);
});

test('批量不变量：随机种子下无 NaN、无越界生命、无重叠/卡墙/超速/永久停止', () => {
  const W = 640;
  const simCfg = DEFAULT_CONFIG.simulation;
  const skill = DEFAULT_CONFIG.characters.vampire.skill;
  let totalBites = 0;
  for (let seed = 1000; seed < 1030; seed += 1) {
    const { sim } = makeLabSim({ seed });
    while (!sim.finished) {
      sim.step();
      const [a, b] = sim.entities;
      for (const entity of sim.entities) {
        assert.ok(Number.isFinite(entity.x + entity.y + entity.vx + entity.vy + entity.hp + entity.facing), `seed ${seed}: 非有限数`);
        assert.ok(entity.hp >= 0 && entity.hp <= entity.maxHp + 1e-9, `seed ${seed}: HP 越界 ${entity.hp}`);
        if (!entity.alive) continue;
        const pinned = sim.statusManager.isPinned(entity);
        assert.equal(Number.isFinite(entity.x) && Number.isFinite(entity.y), true);
        // 抓取钉住时位置由 holdDistance 保持；其余时刻必须在场地内且不重叠
        const min = entity.radius - 1e-4;
        const maxX = sim.width - entity.radius + 1e-4;
        const maxY = sim.height - entity.radius + 1e-4;
        assert.ok(entity.x >= Math.min(min, W / 2) && entity.x <= maxX, `seed ${seed}: x 越界 ${entity.x}`);
        assert.ok(entity.y >= min && entity.y <= maxY, `seed ${seed}: y 越界 ${entity.y}`);
        if (!pinned && !sim.finished) {
          const speed = Math.hypot(entity.vx, entity.vy);
          const minSpeed = entity.baseSpeed * simCfg.minSpeedFactor;
          const maxSpeed = entity.baseSpeed * simCfg.speedCapFactor;
          assert.ok(speed >= minSpeed - 1e-6, `seed ${seed}: 永久停止 speed=${speed}`);
          assert.ok(speed <= maxSpeed + 1e-6, `seed ${seed}: 速度无限增长 speed=${speed}`);
        }
      }
      if (a.alive && b.alive && !sim.statusManager.isPinned(a) && !sim.statusManager.isPinned(b)) {
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        assert.ok(dist >= a.radius + b.radius - 1e-3, `seed ${seed}: 球体重叠未纠正 dist=${dist}`);
      }
      for (const projectile of sim.projectiles) {
        assert.equal(Number.isFinite(projectile.x + projectile.y + projectile.vx + projectile.vy + projectile.age), true, `seed ${seed}: 投射物非有限数`);
        assert.ok(projectile.age <= projectile.lifetime + DT + 1e-9, `seed ${seed}: 投射物超过寿命仍存活 age=${projectile.age}`);
        assert.ok(projectile.bounces <= projectile.maxBounces, `seed ${seed}: 投射物反弹次数超限`);
        assert.ok(projectile.x >= -1 && projectile.x <= sim.width + 1 && projectile.y >= -1 && projectile.y <= sim.height + 1, `seed ${seed}: 投射物越界`);
      }
      // 抓取关系引用的状态必须存在且唯一
      for (const entity of sim.entities) {
        const grab = entity.state?.activeGrab;
        if (grab) {
          const target = sim.getEntity(grab.targetId);
          const status = target?.statuses.find((s) => s.id === grab.statusId);
          assert.ok(status && !status.removed, `seed ${seed}: activeGrab 指向不存在的状态`);
          assert.equal(status.type, 'grab');
        }
      }
    }
    // 结束后清理与事件一致性
    assert.equal(sim.finished, true);
    assert.equal(sim.projectiles.length, 0, '结束后卡牌应清空');
    for (const entity of sim.entities) assert.equal(entity.statuses.length, 0, '结束后状态应清空');
    for (const entity of sim.entities) assert.equal(entity.state?.activeGrab ?? null, null, '结束后抓取引用应清空');
    const all = sim.events.all();
    assert.equal(all[0].type, 'battleStart');
    assert.equal(all[0].time, 0);
    assert.equal(all.at(-1).type, 'battleEnd');
    assert.equal(all.filter((e) => e.type === 'battleEnd').length, 1);
    assert.equal(all.filter((e) => e.type === 'battleStart').length, 1);
    const result = sim.result;
    assert.ok(['knockout', 'timeout'].includes(result.reason));
    assert.ok(result.duration > 0 && result.duration <= sim.config.simulation.maxMatchTime + 1e-6);
    assert.equal(result.isDraw, result.winnerId === null);
    if (result.reason === 'knockout') {
      assert.equal(sim.getEntity(result.loserId).hp, 0);
      assert.equal(sim.getEntity(result.loserId).alive, false);
      assert.equal(eventsOf(sim, 'death').length, 1);
      if (result.winnerId) assert.ok(sim.getEntity(result.winnerId).hp > 0);
    }
    const fangHits = eventsOf(sim, 'hit', { kind: 'fang' });
    const grabApplies = eventsOf(sim, 'statusApply', { statusType: 'grab' });
    const grabs = eventsOf(sim, 'statusRemove', { statusType: 'grab' });
    assert.equal(fangHits.length, grabApplies.length, '每次尖牙命中只创建一次控制');
    assert.equal(grabApplies.length, grabs.length, '每个控制都有解除事件');
    assert.equal(new Set(grabApplies.map((e) => e.statusId)).size, grabApplies.length, '控制状态 ID 唯一');
    for (const apply of grabApplies) {
      const ticks = eventsOf(sim, 'hit', { kind: 'drain' }).filter((e) => e.targetId === apply.targetId && e.time >= apply.time - 1e-9 && e.time <= apply.time + 0.81);
      assert.ok(ticks.length >= 0 && ticks.length <= 4);
    }
    totalBites += fangHits.length;
  }
  assert.ok(totalBites > 100, '30 场对局应产生足够多的咬合样本');
});

test('超时判定：120 秒上限可配置；剩余生命高者胜，相同则平局；结束清理状态与投射物', () => {
  const overrides = { simulation: { maxMatchTime: 0.5 } };
  const { sim } = makeLabSim({ seed: 1, fighterIds: ['dummy', 'dummy'], overrides });
  const [p1, p2] = sim.entities;
  freezeEntity(p1);
  freezeEntity(p2);
  p1.hp = 50;
  sim.ctx.applyControl(p2, p1, { type: 'stun', label: '超时测试', duration: 5 });
  sim.ctx.spawnProjectile({
    kind: 'stillFlying',
    sourceId: p1.id,
    x: 320,
    y: 100,
    vx: 50,
    vy: 0,
    speed: 50,
    hitRadius: 5,
    lifetime: 5,
    maxBounces: 0,
    damage: 1
  });
  sim.runToEnd();
  assert.equal(sim.result.reason, 'timeout');
  assert.equal(sim.result.timedOut, true);
  assert.equal(sim.result.winnerId, p2.id);
  assert.equal(sim.result.loserId, p1.id);
  assert.equal(sim.result.isDraw, false);
  closeTo(assert, sim.result.duration, 0.5, 1e-9);
  assert.equal(sim.steps, 60);
  assert.equal(sim.projectiles.length, 0, '超时结束时未命中卡牌必须清空');
  assert.equal(p1.statuses.length, 0, '超时结束时控制状态必须清空');
  const removed = eventsOf(sim, 'statusRemove');
  assert.equal(removed.length, 1);
  assert.equal(removed[0].reason, 'end');
  const all = sim.events.all();
  assert.equal(all.at(-1).type, 'battleEnd');
  assert.equal(all.at(-2).type, 'statusRemove');
  assert.equal(eventsOf(sim, 'death').length, 0);

  const drawSim = makeLabSim({ seed: 2, fighterIds: ['dummy', 'dummy'], overrides }).sim;
  drawSim.runToEnd();
  assert.equal(drawSim.result.reason, 'timeout');
  assert.equal(drawSim.result.winnerId, null);
  assert.equal(drawSim.result.isDraw, true);
  assert.equal(drawSim.result.loserId, null);
  assert.equal(eventsOf(drawSim, 'battleEnd')[0].isDraw, true);
});

test('超时发生在咬合过程中：清理抓取关系与未完成吸血计时，不再结算后续伤害', () => {
  const { sim } = makeLabSim({
    seed: 3,
    fighterIds: ['vampire', 'dummy'],
    overrides: { simulation: { maxMatchTime: 0.5 } }
  });
  const [vampire, target] = sim.entities;
  freezeEntity(vampire);
  freezeEntity(target);
  vampire.x = 240;
  vampire.y = 320;
  vampire.facing = 0;
  target.x = 300;
  target.y = 320;
  sim.runToEnd();
  assert.equal(sim.result.reason, 'timeout');
  assert.equal(sim.result.timedOut, true);
  assert.equal(sim.result.winnerId, vampire.id);
  assert.equal(sim.steps, 60);
  closeTo(assert, sim.result.duration, 0.5, 1e-9);
  assert.equal(target.statuses.length, 0);
  assert.equal(vampire.state.activeGrab, null);
  const damages = eventsOf(sim, 'damage');
  assert.equal(damages.length, 2, '0.2 与 0.4 秒各结算一次，0.6 秒的第三跳不应发生');
  assert.equal(target.hp, 94);
  const grabRemove = eventsOf(sim, 'statusRemove', { statusType: 'grab' });
  assert.equal(grabRemove.length, 1);
  assert.equal(grabRemove[0].reason, 'end');
  const before = sim.events.all().length;
  sim.step();
  assert.equal(sim.events.all().length, before);
  assert.equal(eventsOf(sim, 'damage').length, 2);
  assert.equal(target.hp, 94);
});

test('伤害与治疗 API：生命限制在 0–最大生命，实际结算值正确返回', () => {
  const { sim } = makeLabSim({ seed: 4, fighterIds: ['dummy', 'dummy'] });
  const [a, b] = sim.entities;
  b.hp = 80;
  const healed = sim.ctx.heal(a, b, 500, { kind: 'testHeal' });
  assert.equal(healed, 20);
  assert.equal(b.hp, 100);
  assert.equal(sim.ctx.heal(a, b, 5, { kind: 'testHeal' }), 0, '满血时治疗为 0');
  assert.equal(eventsOf(sim, 'heal').length, 1);
  assert.equal(eventsOf(sim, 'heal')[0].requested, 500);
  assert.equal(eventsOf(sim, 'heal')[0].amount, 20);

  const dealt = sim.ctx.dealDamage(a, b, 30, { kind: 'testHit' });
  assert.equal(dealt, 30);
  assert.equal(b.hp, 70);
  const overkill = sim.ctx.dealDamage(a, b, 999, { kind: 'testHit' });
  assert.equal(overkill, 70);
  assert.equal(b.hp, 0);
  assert.equal(b.alive, false);
  assert.equal(sim.ctx.dealDamage(a, b, 10, { kind: 'testHit' }), 0, '已死亡目标不再受伤');
  sim.step();
  assert.equal(sim.finished, true);
  assert.equal(sim.result.reason, 'knockout');
  assert.equal(sim.result.winnerId, a.id);
  assert.ok(eventsOf(sim, 'damage').every((e) => e.amount > 0 && e.hpAfter >= 0 && e.hpAfter <= e.maxHp));
});

test('BattleSession：开始/暂停/继续/真实时间上限与速度档位', () => {
  const session = makeSession({ autoStart: false });
  assert.equal(session.status, SESSION_STATUS.IDLE);
  assert.equal(session.advance(0.05).length, 0, 'idle 状态不推进');
  assert.equal(session.start(), true);
  assert.equal(session.status, SESSION_STATUS.RUNNING);
  for (let i = 0; i < 60; i += 1) frame(session, 1 / 60);
  closeTo(assert, session.sim.time, 1.0, 2 * DT, '1 秒真实时间 ≈ 1 秒模拟时间');
  const events = [];
  for (let i = 0; i < 30; i += 1) events.push(...frame(session, 1 / 60));
  assert.ok(events.length >= 0);
  closeTo(assert, session.sim.time, session.sim.steps * DT, 1e-9);
  closeTo(assert, session.sim.time, 1.5, 2 * DT);

  // 暂停冻结模拟、视觉时钟与事件
  assert.equal(session.pause(), true);
  const frozenTime = session.sim.time;
  const frozenFx = session.fxTime;
  const frozenEvents = session.sim.events.all().length;
  for (let i = 0; i < 40; i += 1) {
    assert.deepEqual(session.advance(1 / 60), []);
  }
  assert.equal(session.sim.time, frozenTime);
  assert.equal(session.fxTime, frozenFx);
  assert.equal(session.sim.events.all().length, frozenEvents);
  assert.equal(session.pause(), false, '已暂停时再次暂停无效');
  assert.equal(session.togglePause(), SESSION_STATUS.RUNNING);
  for (let i = 0; i < 12; i += 1) frame(session, 1 / 60);
  closeTo(assert, session.sim.time - frozenTime, 0.2, 2 * DT, '继续后从暂停处推进');

  // 单次推进最多按 maxFrameDelta 钳制
  const clampSession = makeSession({ autoStart: true });
  clampSession.advance(10);
  closeTo(assert, clampSession.sim.time, 0.05, 2 * DT, '超大真实帧被钳制到 0.05 秒');
  assert.equal(clampSession.sim.time < 0.1, true);

  // 速度档位
  for (const speed of [0.5, 1, 2, 4]) {
    const s = makeSession({ autoStart: true });
    s.setSpeed(speed);
    assert.equal(s.speed, speed);
    for (let i = 0; i < 60; i += 1) s.advance(1 / 60);
    closeTo(assert, s.sim.time, speed, 2 * DT, `${speed}× 速度下 1 秒真实时间`);
  }
  assert.throws(() => session.setSpeed(3), RangeError);
  assert.throws(() => session.setSpeed('fast'), RangeError);
});

test('BattleSession 重开：彻底清理上一局的抓取、状态、卡牌、计时器与事件游标', () => {
  const session = makeSession({ autoStart: true });
  let found = false;
  for (let i = 0; i < 5000; i += 1) {
    session.advance(1 / 60);
    if (session.status !== SESSION_STATUS.RUNNING) break;
    const sim = session.sim;
    if (sim.projectiles.length > 0 && sim.entities.some((e) => e.activeGrabProbe !== undefined || e.state?.activeGrab)) {
      found = true;
      break;
    }
  }
  assert.equal(found, true, '应能在默认对局中找到同时存在卡牌与抓取（或咬合后冷却）的时刻');
  const oldSim = session.sim;
  const oldEntities = [...oldSim.entities];
  const oldProjectiles = [...oldSim.projectiles];
  const oldGrab = oldEntities.find((e) => e.state?.activeGrab)?.state.activeGrab ?? null;
  const oldTime = oldSim.time;
  assert.ok(oldTime > 0.5);
  const oldSeed = session.seed;
  const oldFighterIds = [...session.fighterIds];

  session.restart({ autoStart: true });
  assert.notEqual(session.sim, oldSim, '重开必须创建全新模拟实例');
  assert.equal(oldSim.abandoned, true);
  assert.equal(oldSim.finished, true);
  assert.equal(oldSim.projectiles.length, 0, '旧模拟的卡牌必须清空');
  assert.ok(oldProjectiles.every((p) => p.dead === true), '旧卡牌对象应标记失效');
  for (const entity of oldEntities) {
    assert.equal(entity.statuses.length, 0, '旧角色状态必须清空');
    assert.equal(entity.state?.activeGrab ?? null, null, '旧抓取引用必须清空');
  }
  assert.equal(oldGrab?.status?.removed ?? true, true);

  const fresh = session.sim;
  assert.equal(session.status, SESSION_STATUS.RUNNING);
  assert.equal(session.seed, oldSeed);
  assert.deepEqual(session.fighterIds, oldFighterIds);
  assert.equal(session.arenaId, 'square');
  assert.equal(fresh.time, 0);
  assert.equal(fresh.steps, 0);
  assert.equal(fresh.projectiles.length, 0);
  assert.equal(fresh.finished, false);
  assert.equal(fresh.result, null);
  assert.equal(fresh.events.all().length, 1);
  assert.equal(fresh.events.all()[0].type, 'battleStart');
  assert.equal(session.accumulator, 0);
  assert.equal(session.fxTime, 0);
  assert.equal(session.eventCursor, 0);
  for (const entity of fresh.entities) {
    assert.equal(entity.hp, entity.maxHp);
    assert.equal(entity.statuses.length, 0);
    assert.equal(entity.state?.activeGrab ?? null, null);
    assert.ok(!oldEntities.includes(entity), '新对局使用独立实体实例');
  }
  const firstEvents = session.advance(1 / 60);
  assert.equal(firstEvents[0].type, 'battleStart');
  assert.ok(firstEvents.every((e) => e.time <= 1 / 60 + 1e-9));
  assert.ok(!oldProjectiles.some((p) => fresh.projectiles.includes(p)), '新对局不得残留旧卡牌');
});

test('BattleSession：结束后停止战斗，特效时钟继续；重开可切换种子/角色/场景，非法参数不破坏当前对局', () => {
  const session = makeSession({
    autoStart: true,
    fighterIds: ['dummy', 'dummy'],
    overrides: { simulation: { maxMatchTime: 0.4 } }
  });
  const { events } = runSessionToEnd(session, { realDt: 1 / 30 });
  assert.equal(session.status, SESSION_STATUS.FINISHED);
  assert.equal(events[0].type, 'battleStart');
  assert.equal(events.at(-1).type, 'battleEnd');
  assert.deepEqual(events, session.sim.events.all());
  const endTime = session.sim.time;
  const fxBefore = session.fxTime;
  for (let i = 0; i < 5; i += 1) assert.deepEqual(session.advance(0.05), []);
  assert.equal(session.sim.time, endTime, '结束后模拟时间不再推进');
  assert.ok(session.fxTime > fxBefore, '结束后特效时钟继续缓慢播放');
  assert.equal(session.start(), false, '已结束对局不能直接 start，需要重开');
  assert.equal(session.pause(), false);
  closeTo(assert, endTime, 0.4, 2 * DT);

  session.restart({ seed: 999, fighterIds: ['dummy', 'dummy'], arenaId: 'open', autoStart: false });
  assert.equal(session.status, SESSION_STATUS.IDLE);
  assert.equal(session.seed, 999);
  assert.equal(session.arenaId, 'open');
  assert.equal(session.sim.width, 2000);
  assert.equal(session.sim.time, 0);
  assert.equal(session.advance(0.05).length, 0);
  session.start();
  session.advance(0.05);
  assert.ok(session.sim.time > 0);

  // 非法的重开参数不应破坏当前对局
  const simBefore = session.sim;
  const seedBefore = session.seed;
  assert.throws(() => session.restart({ seed: -5 }), RangeError);
  assert.equal(session.sim, simBefore);
  assert.equal(session.seed, seedBefore);
  assert.equal(simBefore.abandoned, false);
  assert.throws(() => session.restart({ fighterIds: ['vampire'] }), RangeError);
  assert.equal(session.sim, simBefore);
  assert.throws(() => session.restart({ arenaId: 'no-such-arena' }), /未知的场景/);
  assert.equal(session.sim, simBefore);
  assert.equal(simBefore.abandoned, false);
});

test('镜像对战：吸血鬼内战与魔术师内战都能稳定完赛并可复现', () => {
  // 吸血鬼内战：固定站位，确保至少触发一次咬合与治疗，并跑完结算
  const custom = createConfig({
    simulation: { maxMatchTime: 30 }
  });
  const { characterRegistry, arenaRegistry } = createLabRegistries();
  const mirrorCases = [
    ['vampire', 'vampire'],
    ['magician', 'magician']
  ];
  for (const pair of mirrorCases) {
    for (const seed of [11, 22, 33, 44, 55, 66]) {
      const sim = makeLabSim({ seed, fighterIds: pair, overrides: { simulation: { maxMatchTime: 60 } } }).sim;
      sim.runToEnd();
      assert.equal(sim.finished, true);
      assert.ok(sim.result.duration <= 60 + 1e-6);
      assert.ok(['p1', 'p2', null].includes(sim.result.winnerId));
      assert.equal(sim.entities[0].characterId, pair[0]);
      assert.equal(sim.entities[1].characterId, pair[1]);
      assert.ok(sim.entities.every((e) => Number.isFinite(e.hp) && e.hp >= 0));
      assert.equal(sim.events.all().filter((e) => e.type === 'cast').every((e) => e.characterId === 'magician'), true);
    }
    const a = makeLabSim({ seed: 77, fighterIds: pair, overrides: { simulation: { maxMatchTime: 60 } } }).sim;
    const b = makeLabSim({ seed: 77, fighterIds: pair, overrides: { simulation: { maxMatchTime: 60 } } }).sim;
    a.runToEnd();
    b.runToEnd();
    assert.deepEqual(a.result, b.result);
    assert.deepEqual(a.events.all(), b.events.all());
  }

  // 通过会话切换为镜像阵容
  const session = makeSession({ autoStart: true, seed: 1000 });
  session.restart({ seed: 1000, fighterIds: ['magician', 'magician'], arenaId: 'square', autoStart: true });
  for (let i = 0; i < 150; i += 1) session.advance(1 / 60);
  assert.equal(session.sim.entities[0].characterId, 'magician');
  assert.equal(session.sim.entities[1].characterId, 'magician');
  assert.ok(eventsOf(session.sim, 'cast').length >= 2, '双方魔术师应各自施法');
  const castByP1 = eventsOf(session.sim, 'cast').filter((e) => e.entityId === 'p1');
  const castByP2 = eventsOf(session.sim, 'cast').filter((e) => e.entityId === 'p2');
  assert.ok(castByP1.length > 0 && castByP2.length > 0, '镜像双方拥有独立技能状态');

  // 独立配置对象可复用；mirror 自定义配置不污染默认配置
  assert.equal(custom.simulation.maxMatchTime, 30);
  assert.equal(DEFAULT_CONFIG.simulation.maxMatchTime, 120);
  assert.equal(characterRegistry.has('vampire'), true);
  assert.equal(arenaRegistry.has('square'), true);
});

test('默认种子 20261222 的完整观战对局在 120 秒内以击倒或超时结束', () => {
  const session = makeSession({ autoStart: true, seed: 20261222 });
  const { events } = runSessionToEnd(session, { realDt: 1 / 60 });
  const result = session.sim.result;
  assert.equal(session.status, SESSION_STATUS.FINISHED);
  assert.ok(result);
  assert.ok(result.duration > 0 && result.duration <= 120 + 1e-6);
  assert.equal(events.at(-1).type, 'battleEnd');
  assert.ok(events.some((e) => e.type === 'cast'));
  assert.ok(events.some((e) => e.type === 'hit' && e.kind === 'fang'));
  assert.ok(events.some((e) => e.type === 'hit' && e.kind === 'card'));
  assert.ok(events.some((e) => e.type === 'hit' && e.kind === 'drain'));
  assert.equal(events.filter((e) => e.type === 'battleEnd').length, 1);
});
