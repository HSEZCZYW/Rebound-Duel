import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import {
  findFangContact,
  getFangGeometry
} from '../src/characters/vampire.js';
import {
  approx,
  closeTo,
  eventsOf,
  freezeEntity,
  makeLabSim
} from './helpers/fixtures.mjs';

const DT = DEFAULT_CONFIG.simulation.fixedDt;

function setupVampireLab(overrides = {}, { vampireHp, targetHp, seed = 1234, basic = false } = {}) {
  const { sim, config } = makeLabSim({
    seed,
    fighterIds: ['vampire', 'dummy'],
    overrides
  });
  const [vampire, target] = sim.entities;
  freezeEntity(vampire);
  freezeEntity(target);
  // 把双方放到方便观察咬合的位置：吸血鬼在左、木桩在右、尖牙正对目标
  vampire.x = 240;
  vampire.y = 320;
  vampire.facing = 0;
  target.x = 300;
  target.y = 320;
  vampire.cooldown = 0;
  if (vampireHp !== undefined) vampire.hp = vampireHp;
  if (targetHp !== undefined) target.hp = targetHp;
  // 多数用例只验证血之咬合技能本身：默认隔离通用普攻，避免贴身/释放步的
  // 普攻伤害混入技能统计；需要同时验证贴身普攻的用例显式传入 basic: true。
  if (!basic) {
    vampire.basicAttack.damage = 0;
    target.basicAttack.damage = 0;
  }
  return { sim, config, vampire, target };
}

function stepN(sim, n) {
  for (let i = 0; i < n; i += 1) sim.step();
}

test('尖牙几何与命中区域：朝向同步旋转，有效范围随牙齿长度配置变化', () => {
  const skill = DEFAULT_CONFIG.characters.vampire.skill;
  const geometry = getFangGeometry(24, 0, skill);
  assert.equal(geometry.segments.length, 2);
  for (const seg of geometry.segments) {
    closeTo(assert, seg.bx, 24 + skill.fangLength, 1e-9, '牙尖应在球心前方 radius + fangLength');
    assert.ok(Math.abs(seg.by) <= skill.fangTipSpread + 1e-9);
  }
  const geometryTurned = getFangGeometry(24, Math.PI / 2, skill);
  for (const seg of geometryTurned.segments) {
    closeTo(assert, seg.ax, -seg.side * skill.fangSpread, 1e-9);
    closeTo(assert, seg.ay, skill.fangBaseOffset, 1e-9);
    closeTo(assert, seg.bx, -seg.side * skill.fangTipSpread, 1e-9);
    closeTo(assert, seg.by, 24 + skill.fangLength, 1e-9);
  }
  // 用纯几何验证上下/前后判定
  const entity = { x: 0, y: 0, radius: 24, facing: 0 };
  const front = { x: 24 + skill.fangLength + 24 + skill.fangHitRadius - 1, y: 0, radius: 24 };
  const behind = { x: -(24 + skill.fangLength + 24 + skill.fangHitRadius + 5), y: 0, radius: 24 };
  assert.ok(findFangContact(entity, front, skill));
  assert.equal(findFangContact(entity, behind, skill), null);

  const longer = { ...skill, fangLength: 50 };
  const farEnemy = { x: 24 + 50 + 24 + skill.fangHitRadius - 0.5, y: 8, radius: 24 };
  assert.ok(findFangContact(entity, farEnemy, longer));
  assert.equal(findFangContact(entity, farEnemy, skill), null, '默认牙齿长度不应命中更远目标');

  const upward = { x: 0, y: 24 + skill.fangLength + 24 + skill.fangHitRadius - 1, radius: 24 };
  assert.ok(findFangContact({ ...entity, facing: Math.PI / 2 }, upward, skill));
  assert.equal(findFangContact({ ...entity, facing: -Math.PI / 2 }, upward, skill), null);
});

test('血之咬合：尖牙接触立即施加唯一控制，双方保持接触距离且不立刻掉血', () => {
  const { sim, vampire, target } = setupVampireLab();
  sim.step();
  assert.equal(sim.steps, 1);
  assert.equal(target.statuses.length, 1, '一次咬合只创建一个控制状态');
  const status = target.statuses[0];
  assert.equal(status.type, 'grab');
  assert.equal(status.sourceId, vampire.id);
  assert.equal(status.preventsMovement, true);
  assert.equal(status.preventsSkills, true);
  assert.equal(status.control, true);
  assert.equal(status.ticksTotal, 4);
  assert.ok(approx(status.remaining, 0.8, 1e-12));
  assert.equal(vampire.state.activeGrab?.statusId, status.id);
  assert.equal(vampire.state.activeGrab?.targetId, target.id);
  assert.equal(sim.ctx.isSkillBlocked(target), true);
  assert.equal(sim.ctx.isMovementBlocked(target), true);
  assert.equal(sim.ctx.isPinned(vampire), true);
  assert.equal(target.hp, 100, '控制生效瞬间尚未到吸血结算');
  assert.equal(vampire.hp, vampire.maxHp, '吸血鬼初始满血（120）');
  assert.equal(vampire.maxHp, 120);
  closeTo(assert, Math.hypot(target.x - vampire.x, target.y - vampire.y), DEFAULT_CONFIG.characters.vampire.skill.holdDistance, 1e-9, '应保持配置的接触距离');
  assert.equal(vampire.vx, 0);
  assert.equal(vampire.vy, 0);
  assert.equal(target.vx, 0);
  assert.equal(target.vy, 0);
  assert.equal(eventsOf(sim, 'hit', { kind: 'fang' }).length, 1);
  assert.equal(eventsOf(sim, 'statusApply', { statusType: 'grab' }).length, 1);
  assert.equal(eventsOf(sim, 'damage').length, 0);
});

test('血之咬合：每 0.2 秒吸取最大生命 3%，共 4 次 12%；治疗等于实际伤害并在 0.8 秒后释放进入 2.4 秒冷却', () => {
  const { sim, vampire, target } = setupVampireLab({}, { vampireHp: 50 });
  sim.step(); // 第 1 步触发咬合
  const biteStart = sim.time;
  const fangEvent = eventsOf(sim, 'hit', { kind: 'fang' })[0];
  closeTo(assert, fangEvent.time, biteStart, 1e-12);

  for (let tick = 1; tick <= 4; tick += 1) {
    const targetStep = 1 + tick * 24; // 每 0.2 秒 = 24 步
    stepN(sim, targetStep - sim.steps - 1);
    assert.equal(eventsOf(sim, 'damage').length, tick - 1, `第 ${tick} 次吸血前不应提前结算`);
    assert.equal(target.statuses.length, 1);
    sim.step();
    assert.equal(sim.steps, targetStep);

    const damages = eventsOf(sim, 'damage');
    const heals = eventsOf(sim, 'heal');
    assert.equal(damages.length, tick);
    assert.equal(heals.length, tick);
    closeTo(assert, damages[tick - 1].amount, 3, 1e-12, '每次吸取 100 × 3% = 3');
    closeTo(assert, damages[tick - 1].time - biteStart, tick * 0.2, 1e-9, '吸血间隔 0.2 秒');
    closeTo(assert, heals[tick - 1].amount, 3, 1e-12, '100% 实际伤害转化为治疗');
    assert.equal(heals[tick - 1].sourceId, vampire.id);
    assert.equal(heals[tick - 1].targetId, vampire.id);
    assert.equal(damages[tick - 1].kind, 'drain');
    assert.equal(target.hp, 100 - 3 * tick);
    assert.equal(vampire.hp, 50 + 3 * tick);
    assert.equal(target.statuses[0]?.ticksDone ?? 4, tick);
  }

  dataFinalAssertions(sim, vampire, target, biteStart);
});

// 辅助断言：默认参数咬合结束后的释放速度、冷却、清理与总伤害
function dataFinalAssertions(sim, vampire, target, biteStart) {
  const damages = eventsOf(sim, 'damage');
  const heals = eventsOf(sim, 'heal');
  const drains = eventsOf(sim, 'hit', { kind: 'drain' });
  assert.equal(damages.length, 4);
  assert.equal(heals.length, 4);
  assert.equal(drains.length, 4);
  closeTo(assert, damages.reduce((sum, e) => sum + e.amount, 0), 12, 1e-9, '完整咬合应消耗 12% 最大生命');
  closeTo(assert, heals.reduce((sum, e) => sum + e.amount, 0), 12, 1e-9);
  assert.equal(target.hp, 88);
  assert.equal(vampire.hp, 62);
  assert.equal(target.statuses.length, 0);
  assert.equal(vampire.state.activeGrab, null);
  assert.equal(sim.ctx.isPinned(vampire), false);
  const releases = eventsOf(sim, 'statusRemove', { reason: 'expired' });
  assert.equal(releases.length, 1);
  closeTo(assert, releases[0].time - biteStart, 0.8, 1e-9, '控制在 0.8 秒时解除');
  closeTo(assert, vampire.cooldown, 2.4, 1e-12, '咬合结束后进入 2.4 秒冷却');
  // 释放后同一模拟步会立即受到轻微转向（steeringRate=0.6 rad/s），故检查速度大小与分离方向
  closeTo(assert, Math.hypot(target.vx, target.vy), 240, 1e-9, '目标应获得 240 的向外分离速度');
  closeTo(assert, Math.hypot(vampire.vx, vampire.vy), 240, 1e-9, '吸血鬼应获得 240 的反向分离速度');
  assert.ok(target.vx > 239 && vampire.vx < -239, '双方应沿连线向相反方向分离');
  assert.ok(Math.abs(target.vy) < 2 && Math.abs(vampire.vy) < 2);
  assert.equal(sim.finished, false);
  assert.equal(eventsOf(sim, 'statusRemove', { statusType: 'grab' }).length, 1);
}

test('血之咬合：按目标最大生命百分比计算（120 最大生命 → 每跳 3.6，共 14.4）', () => {
  const overrides = { characters: { dummy: { maxHp: 120 } } };
  const { sim, vampire, target } = setupVampireLab(overrides, { vampireHp: 40 });
  assert.equal(target.maxHp, 120);
  assert.equal(target.hp, 120);
  sim.step(); // 咬合
  stepN(sim, 96); // 直到第 4 次吸血并释放
  const damages = eventsOf(sim, 'damage');
  const heals = eventsOf(sim, 'heal');
  assert.equal(damages.length, 4);
  assert.equal(heals.length, 4);
  for (const event of damages) closeTo(assert, event.amount, 3.6, 1e-9);
  for (const event of heals) closeTo(assert, event.amount, 3.6, 1e-9);
  closeTo(assert, target.hp, 105.6, 1e-9);
  closeTo(assert, vampire.hp, 54.4, 1e-9);
  closeTo(assert, damages.reduce((s, e) => s + e.amount, 0), 14.4, 1e-9);
});

test('血之咬合：恢复不超过最大生命，满血后不产生多余治疗事件', () => {
  const { sim, vampire, target } = setupVampireLab({}, { vampireHp: 118 });
  sim.step();
  stepN(sim, 96);
  const heals = eventsOf(sim, 'heal');
  assert.equal(heals.length, 1, '第一次吸血仅恢复 2 点后已满血，后续 0 点治疗不记事件');
  closeTo(assert, heals[0].amount, 2, 1e-12);
  closeTo(assert, heals[0].requested, 3, 1e-12);
  assert.equal(heals[0].hpAfter, vampire.maxHp);
  assert.equal(vampire.hp, vampire.maxHp);
  assert.equal(vampire.maxHp, 120);
  assert.equal(target.hp, 88);
  assert.ok(vampire.hp <= vampire.maxHp);
});

test('血之咬合：目标剩余生命不足时只按实际伤害治疗，死亡立即清理抓取与后续计时', () => {
  const { sim, vampire, target } = setupVampireLab({}, { vampireHp: 50 });
  sim.step(); // 咬合
  stepN(sim, 72); // 前三次吸血完成：step 1 + 72 = 73
  assert.equal(sim.steps, 73);
  assert.equal(eventsOf(sim, 'damage').length, 3);
  assert.equal(target.hp, 91);
  assert.equal(vampire.hp, 59);
  target.hp = 2; // 模拟只剩 2 点生命，第 4 跳原计划 3 点但实际只造成 2 点后死亡
  stepN(sim, 24); // 第 4 跳并释放的时点
  assert.equal(sim.steps, 97);

  const damages = eventsOf(sim, 'damage');
  const heals = eventsOf(sim, 'heal');
  assert.equal(damages.length, 4);
  const lastDamage = damages[3];
  closeTo(assert, lastDamage.requested, 3, 1e-12);
  closeTo(assert, lastDamage.amount, 2, 1e-12, '实际伤害 = 剩余生命 2');
  closeTo(assert, lastDamage.hpAfter, 0, 1e-12);
  assert.equal(heals.length, 4);
  closeTo(assert, heals[3].amount, 2, 1e-12, '治疗按实际伤害 2 点结算，而不是 3 点');
  assert.equal(vampire.hp, 61);
  assert.equal(target.hp, 0);
  assert.equal(target.alive, false);

  assert.equal(sim.finished, true);
  assert.equal(sim.result.reason, 'knockout');
  assert.equal(sim.result.winnerId, vampire.id);
  assert.equal(sim.result.loserId, target.id);
  assert.equal(sim.result.isDraw, false);
  assert.equal(target.statuses.length, 0, '死亡后抓取状态必须清空');
  assert.equal(vampire.state.activeGrab, null, '死亡后吸血鬼的抓取引用必须清空');
  assert.equal(sim.projectiles.length, 0);
  const removed = eventsOf(sim, 'statusRemove');
  assert.equal(removed.length, 1);
  assert.equal(removed[0].reason, 'death');
  assert.equal(removed[0].statusType, 'grab');

  // 事件顺序：伤害 → 死亡 → 治疗 → 解除状态(死亡) → 结束；challenge 结束前无后续吸血
  const types = sim.events.all().map((e) => `${e.type}:${e.kind ?? e.reason ?? e.statusType ?? ''}`);
  const iDamage = types.lastIndexOf('damage:drain');
  const iDeath = types.indexOf('death:');
  const iHeal = types.lastIndexOf('heal:drainHeal');
  const iRemove = types.lastIndexOf('statusRemove:death');
  const iEnd = types.lastIndexOf('battleEnd:knockout');
  assert.ok(iDamage >= 0 && iDamage < iDeath && iDeath < iHeal && iHeal < iRemove && iRemove < iEnd, types.join(' | '));
  assert.equal(types.at(-1), 'battleEnd:knockout');

  const countBefore = sim.events.all().length;
  const timeBefore = sim.time;
  assert.equal(sim.step(), false);
  assert.equal(sim.events.all().length, countBefore);
  assert.equal(sim.time, timeBefore);
  assert.equal(vampire.hp, 61);
  assert.equal(eventsOf(sim, 'heal').length, 4);
});

test('冷却期间无法再次咬合，冷却归零后重新满足接触才可再次触发', () => {
  const { sim, vampire, target } = setupVampireLab();
  sim.step(); // 第一次咬合
  stepN(sim, 96); // 完成 4 次吸血并释放
  assert.equal(eventsOf(sim, 'hit', { kind: 'fang' }).length, 1);
  closeTo(assert, vampire.cooldown, 2.4, 1e-12);

  // 人为把双方重新放回尖牙接触位置并保持静止
  vampire.x = 240;
  vampire.y = 320;
  vampire.facing = 0;
  vampire.vx = 0;
  vampire.vy = 0;
  target.x = 300;
  target.y = 320;
  target.vx = 0;
  target.vy = 0;
  target.facing = Math.PI;
  stepN(sim, 8);
  assert.equal(eventsOf(sim, 'statusApply', { statusType: 'grab' }).length, 1, '冷却期间即使尖牙接触也不得重咬');
  assert.equal(eventsOf(sim, 'hit', { kind: 'fang' }).length, 1);
  assert.equal(vampire.state.activeGrab, null);
  closeTo(assert, target.hp, 88, 1e-9);

  // 冷却还剩 1.5 步时：下一步结算后仍为 0.5 步，不能咬；再下一步归零后才可再次咬合
  vampire.cooldown = DT * 1.5;
  vampire.x = 240;
  vampire.facing = 0;
  vampire.vx = 0;
  vampire.vy = 0;
  target.x = 300;
  target.vx = 0;
  target.vy = 0;
  sim.step(); // 第 106 步：步首扣减后冷却还剩 0.5 步
  assert.equal(sim.steps, 97 + 9, '步数应连续增加');
  closeTo(assert, vampire.cooldown, DT * 0.5, 1e-12);
  assert.equal(eventsOf(sim, 'statusApply', { statusType: 'grab' }).length, 1, '冷却未归零时仍不得重咬');
  assert.equal(eventsOf(sim, 'hit', { kind: 'fang' }).length, 1);
  sim.step(); // 第 107 步：步首扣减至 0，本步允许重新咬合
  assert.equal(sim.steps, 97 + 10);
  assert.equal(eventsOf(sim, 'statusApply', { statusType: 'grab' }).length, 2, '冷却归零后接触应重新咬合');
  assert.equal(eventsOf(sim, 'hit', { kind: 'fang' }).length, 2);
  assert.ok(vampire.state.activeGrab);
  assert.equal(target.statuses.length, 1);
  assert.equal(eventsOf(sim, 'hit', { kind: 'fang' })[1].ticksTotal, 4);
});

test('普通球体接触：未面向目标不触发咬合，冷却未好不咬合；贴身碰撞按通用普攻结算', () => {
  // 情况 A：冷却未好，尖牙正对且接触
  const a = setupVampireLab({}, { basic: true });
  a.vampire.cooldown = 1;
  a.sim.step();
  assert.equal(a.target.statuses.length, 0);
  assert.equal(a.target.hp, 100);
  assert.equal(eventsOf(a.sim, 'damage').length, 0);
  assert.equal(eventsOf(a.sim, 'statusApply').length, 0);

  // 情况 B：冷却已好但背对目标，球体重叠不触发咬合；弹性碰撞之外触发通用普攻
  const b = setupVampireLab({}, { basic: true });
  b.vampire.x = 320;
  b.vampire.y = 320;
  b.vampire.facing = Math.PI; // 尖牙朝左，目标在右侧
  b.target.x = 346; // 与吸血鬼重叠 2 单位：普通球体接触
  b.target.y = 320;
  b.vampire.vx = 80;
  b.vampire.vy = 0;
  b.target.vx = -80;
  b.target.vy = 0;
  b.sim.step();
  assert.equal(b.target.statuses.length, 0, '未面向目标不应触发咬合');
  assert.equal(b.target.hp, 96, '贴身接触应触发一次 4 点通用普攻');
  assert.equal(b.vampire.hp, b.vampire.maxHp - 4, '双方同时贴身，木桩也应普攻一次');
  const basicHits = eventsOf(b.sim, 'hit', { kind: 'basic' });
  assert.equal(basicHits.length, 2);
  assert.ok(basicHits.every((e) => e.attackType === 'basic'));
  assert.equal(eventsOf(b.sim, 'statusApply').length, 0);
  const distance = Math.hypot(b.target.x - b.vampire.x, b.target.y - b.vampire.y);
  assert.ok(distance >= b.vampire.radius + b.target.radius - 1e-6, `重叠球体应被分开，距离=${distance}`);
  assert.ok(b.vampire.vx < 0 && b.target.vx > 0, '普通球体接触只产生弹性反弹');
});

test('咬合全部参数可配置：控制时间、吸血比例、间隔、恢复倍率、冷却、分离速度与接触距离', () => {
  const overrides = {
    characters: {
      vampire: {
        skill: {
          cooldown: 1.5,
          controlTime: 0.6,
          drainRatio: 0.05,
          drainInterval: 0.15,
          healMultiplier: 0.5,
          holdDistance: 40,
          releaseSpeed: 180,
          fangLength: 50
        }
      }
    }
  };
  const { sim, vampire, target } = setupVampireLab(overrides, { vampireHp: 50, basic: true });
  sim.step();
  const biteStart = sim.time;
  assert.equal(target.statuses[0].duration, 0.6);
  assert.equal(target.statuses[0].ticksTotal, 4);
  closeTo(assert, Math.hypot(target.x - vampire.x, target.y - vampire.y), 40, 1e-9, '自定义接触距离');

  // 0.15 秒 = 18 步；第 1 次吸血在触发后第 18 步（总第 19 步）
  stepN(sim, 18 - 1);
  assert.equal(eventsOf(sim, 'damage').length, 0);
  sim.step();
  assert.equal(sim.steps, 19);
  assert.equal(eventsOf(sim, 'damage').length, 1);
  closeTo(assert, eventsOf(sim, 'damage')[0].amount, 5, 1e-12);
  closeTo(assert, eventsOf(sim, 'heal')[0].amount, 2.5, 1e-12, '自定义 50% 恢复倍率');
  assert.equal(target.hp, 95);
  assert.equal(vampire.hp, 52.5);

  stepN(sim, 72 - 18); // 到总第 73 步：0.6 秒 = 72 步后的到期步
  assert.equal(sim.steps, 73);
  const damages = eventsOf(sim, 'damage', { kind: 'drain' });
  const heals = eventsOf(sim, 'heal');
  assert.equal(damages.length, 4);
  assert.equal(heals.length, 4);
  for (const event of damages) closeTo(assert, event.amount, 5, 1e-12);
  for (const event of heals) closeTo(assert, event.amount, 2.5, 1e-12);
  for (let k = 1; k <= 4; k += 1) {
    closeTo(assert, damages[k - 1].time - biteStart, k * 0.15, 1e-9);
  }
  // 释放当步双方仍处于贴身接触（holdDistance=40 < 24+24），各触发一次 4 点普攻。
  assert.equal(target.hp, 76);
  assert.equal(vampire.hp, 56);
  assert.equal(eventsOf(sim, 'damage', { kind: 'basic' }).length, 2);
  assert.equal(target.statuses.length, 0);
  closeTo(assert, vampire.cooldown, 1.5, 1e-12);
  closeTo(assert, Math.hypot(target.vx, target.vy), 180, 1e-9, '自定义分离速度应作用于目标');
  closeTo(assert, Math.hypot(vampire.vx, vampire.vy), 180, 1e-9, '自定义分离速度应作用于吸血鬼');
  assert.ok(target.vx > 179 && vampire.vx < -179);
  closeTo(assert, eventsOf(sim, 'statusRemove')[0].time - biteStart, 0.6, 1e-9);
});
