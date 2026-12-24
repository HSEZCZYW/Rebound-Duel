import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import { computeCardDamage } from '../src/characters/magician.js';
import { getSkillHud } from '../src/ui/hud.js';
import {
  closeTo,
  eventsOf,
  freezeEntity,
  makeLabSim
} from './helpers/fixtures.mjs';

const DT = DEFAULT_CONFIG.simulation.fixedDt;
const DEFAULT_SKILL = DEFAULT_CONFIG.characters.magician.skill;

function setupMagicianLab(overrides = {}, { seed = 1234, targetHp } = {}) {
  const { sim, config } = makeLabSim({
    seed,
    fighterIds: ['magician', 'dummy'],
    overrides
  });
  const [magician, target] = sim.entities;
  freezeEntity(magician);
  freezeEntity(target);
  magician.x = 150;
  magician.y = 320;
  magician.facing = 0;
  target.x = 490;
  target.y = 320;
  if (targetHp !== undefined) target.hp = targetHp;
  // 本文件聚焦「命运之牌」技能：隔离通用普攻（魔术师现为远程定位，
  // 否则通用普攻投射物会与卡牌投射物同时出现在场上，影响技能计数断言）。
  magician.basicAttack.damage = 0;
  target.basicAttack.damage = 0;
  return { sim, config, magician, target };
}

function stepN(sim, n) {
  for (let i = 0; i < n; i += 1) sim.step();
}

test('伤害公式：基础 4 点，点数 10–13 额外 +2，边界可配置', () => {
  for (let rank = 1; rank <= 9; rank += 1) assert.equal(computeCardDamage(DEFAULT_SKILL, rank), 4);
  for (let rank = 10; rank <= 13; rank += 1) assert.equal(computeCardDamage(DEFAULT_SKILL, rank), 6);
  const custom = { ...DEFAULT_SKILL, baseDamage: 5, highRankThreshold: 12, highRankBonus: 3 };
  assert.equal(computeCardDamage(custom, 11), 5);
  assert.equal(computeCardDamage(custom, 12), 8);
  assert.equal(computeCardDamage(custom, 13), 8);
  assert.equal(computeCardDamage({ ...DEFAULT_SKILL, highRankBonus: 0 }, 13), 4);
});

test('施法周期：首次 0.8 秒，此后每 1.6 秒一次；冷却期间不施法', () => {
  const { sim, magician } = setupMagicianLab({
    characters: {
      dummy: { maxHp: 100000 },
      magician: { skill: { castInterval: 1.6, initialCooldown: 0.8 } }
    }
  });
  stepN(sim, 95);
  assert.equal(eventsOf(sim, 'cast').length, 0, '0.8 秒前不应施法');
  sim.step();
  assert.equal(sim.steps, 96);
  assert.equal(eventsOf(sim, 'cast').length, 1);
  closeTo(assert, eventsOf(sim, 'cast')[0].time, 0.8, 1e-9);
  closeTo(assert, magician.cooldown, 1.6, 1e-12);

  stepN(sim, 191);
  assert.equal(sim.steps, 287);
  assert.equal(eventsOf(sim, 'cast').length, 1, '第二次施法前冷却中');
  sim.step();
  assert.equal(sim.steps, 288);
  assert.equal(eventsOf(sim, 'cast').length, 2);
  closeTo(assert, eventsOf(sim, 'cast')[1].time, 2.4, 1e-9);

  stepN(sim, 191);
  assert.equal(eventsOf(sim, 'cast').length, 2);
  sim.step();
  assert.equal(sim.steps, 480);
  assert.equal(eventsOf(sim, 'cast').length, 3);
  closeTo(assert, eventsOf(sim, 'cast')[2].time, 4.0, 1e-9);
  const hud = getSkillHud(magician);
  assert.equal(hud.state, 'cooldown');
  assert.match(hud.label, /^冷却 1\.[0-9]s$/);
});

test('抽牌：数量 1–4、点数 1–13 使用对局 RNG；施法时确定并短暂显示', () => {
  const overrides = {
    simulation: { maxMatchTime: 1000 },
    characters: {
      dummy: { maxHp: 1000000000 },
      magician: {
        skill: {
          countMin: 1,
          countMax: 4,
          rankMin: 1,
          rankMax: 13,
          castInterval: 0.05,
          initialCooldown: DT,
          cardLifetime: 0.02,
          cardBounces: 0
        }
      }
    }
  };
  const { sim, magician } = setupMagicianLab(overrides, { seed: 2026 });
  let guard = 0;
  while (eventsOf(sim, 'cast').length < 260 && guard < 5000) {
    sim.step();
    guard += 1;
  }
  const casts = eventsOf(sim, 'cast');
  assert.ok(casts.length >= 260);
  const counts = new Set();
  const ranks = new Set();
  for (const cast of casts) {
    assert.ok(Number.isInteger(cast.count) && cast.count >= 1 && cast.count <= 4);
    assert.equal(cast.cards.length, cast.count);
    assert.equal(cast.ranks.length, cast.count);
    counts.add(cast.count);
    for (let i = 0; i < cast.count; i += 1) {
      const card = cast.cards[i];
      const rank = cast.ranks[i];
      assert.ok(Number.isInteger(rank) && rank >= 1 && rank <= 13);
      assert.equal(card.rank, rank);
      assert.equal(card.high, rank >= 10);
      assert.equal(card.damage, rank >= 10 ? 6 : 4);
      ranks.add(rank);
    }
  }
  assert.deepEqual([...counts].sort((a, b) => a - b), [1, 2, 3, 4], '随机数量应覆盖 1–4');
  assert.deepEqual([...ranks].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], '随机点数应覆盖 1–13');
  // 同一模拟种子产生完全相同的抽牌序列
  const second = setupMagicianLab(overrides, { seed: 2026 }).sim;
  let guard2 = 0;
  while (eventsOf(second, 'cast').length < 30 && guard2 < 1000) {
    second.step();
    guard2 += 1;
  }
  assert.deepEqual(
    eventsOf(second, 'cast').slice(0, 30).map((c) => c.ranks),
    casts.slice(0, 30).map((c) => c.ranks)
  );
});

test('数量/点数范围与伤害参数可配置', () => {
  const overrides = {
    simulation: { maxMatchTime: 100 },
    characters: {
      dummy: { maxHp: 1000000 },
      magician: {
        skill: {
          countMin: 2,
          countMax: 2,
          rankMin: 10,
          rankMax: 12,
          highRankThreshold: 11,
          baseDamage: 5,
          highRankBonus: 3,
          castInterval: 0.1,
          initialCooldown: DT,
          cardLifetime: 0.02,
          cardBounces: 0
        }
      }
    }
  };
  const { sim, magician } = setupMagicianLab(overrides, { seed: 77 });
  let guard = 0;
  while (eventsOf(sim, 'cast').length < 20 && guard < 2000) {
    sim.step();
    guard += 1;
  }
  const casts = eventsOf(sim, 'cast');
  assert.equal(magician.config.skill.countMin, 2);
  const seen = new Set();
  for (const cast of casts) {
    assert.equal(cast.count, 2);
    for (const card of cast.cards) {
      assert.ok(card.rank >= 10 && card.rank <= 12);
      seen.add(card.rank);
      assert.equal(card.high, card.rank >= 11);
      assert.equal(card.damage, card.rank >= 11 ? 8 : 5);
    }
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [10, 11, 12]);
});

test('施法瞬间：卡牌从角色前方扇形射出，速度约 440，牌面数据写入投射物', () => {
  const skill = DEFAULT_SKILL;
  let checked = false;
  for (let seed = 1; seed <= 60 && !checked; seed += 1) {
    const { sim, magician, target } = setupMagicianLab({
      characters: { dummy: { maxHp: 100000 } }
    }, { seed });
    stepN(sim, 96);
    const cast = eventsOf(sim, 'cast')[0];
    assert.ok(cast);
    assert.equal(cast.count, cast.cards.length);
    assert.equal(sim.projectiles.length, cast.count, '施法步应生成与抽牌数相同的投射物');
    const fan = (skill.fanAngleDeg * Math.PI) / 180;
    const angles = sim.projectiles.map((p) => Math.atan2(p.vy, p.vx));
    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const p = sim.projectiles[i];
      const data = p.data;
      const card = cast.cards[i];
      assert.equal(p.kind, 'card');
      assert.equal(p.sourceId, magician.id);
      assert.equal(p.data.rank, card.rank);
      assert.equal(p.data.high, card.high);
      assert.equal(p.data.damage, computeCardDamage(skill, card.rank));
      closeTo(assert, Math.hypot(p.vx, p.vy), skill.cardSpeed, 1e-9);
      assert.equal(p.lifetime, skill.cardLifetime);
      assert.equal(p.maxBounces, skill.cardBounces);
      const expectedAngle = cast.count === 1 ? 0 : -fan / 2 + (fan * i) / (cast.count - 1);
      closeTo(assert, angles[i], expectedAngle, 1e-9, `第 ${i} 张牌散射角`);
      closeTo(assert, p.x, magician.x + Math.cos(angles[i]) * (magician.radius + 5), 1e-9);
      closeTo(assert, p.y, magician.y + Math.sin(angles[i]) * (magician.radius + 5), 1e-9);
      assert.equal(p.age, 0, '施法步不提前推进/老化投射物');
      assert.ok(p.offsets.length === 3 && p.offsets[0] < 0 && p.offsets.at(-1) > 0, '卡牌使用胶囊采样碰撞形状');
    }
    if (cast.count >= 3) {
      checked = true;
      assert.ok(angles[0] < 0 && angles.at(-1) > 0, '多张牌应朝目标方向左右散射');
    }
  }
  assert.equal(checked, true, '应能在若干种子内观察到 3 张以上的扇形散射');
});

test('控制期间暂停主动施法，已发射卡牌继续飞行；解除后按剩余冷却恢复施法', () => {
  const overrides = {
    characters: {
      dummy: { maxHp: 100000 },
      magician: {
        skill: {
          countMin: 2,
          countMax: 2,
          fanAngleDeg: 0,
          cardSpeed: 100,
          cardLifetime: 2.5,
          initialCooldown: 0.8,
          castInterval: 1.6
        }
      }
    }
  };
  const { sim, magician, target } = setupMagicianLab(overrides, { seed: 1234 });
  stepN(sim, 96); // 第一次施法 t=0.8
  stepN(sim, 24); // t=1.0
  assert.equal(eventsOf(sim, 'cast').length, 1);
  const firstIds = sim.projectiles.map((p) => p.id);
  assert.equal(firstIds.length, 2);

  const status = sim.ctx.applyControl(target, magician, {
    type: 'stun',
    label: '测试禁锢',
    duration: 1.0,
    preventsSkills: true,
    preventsMovement: false,
    pinsSource: false
  });
  assert.ok(status);
  assert.equal(sim.ctx.isSkillBlocked(magician), true);
  const hudControlled = getSkillHud(magician);
  assert.equal(hudControlled.state, 'controlled');
  assert.match(hudControlled.label, /受控/);

  stepN(sim, 60); // t=1.5，仍在控制中
  assert.equal(sim.ctx.isSkillBlocked(magician), true);
  assert.equal(eventsOf(sim, 'cast').length, 1, '控制期间不得开始新的施法');
  assert.deepEqual(sim.projectiles.map((p) => p.id), firstIds, '已发射卡牌应继续存在');
  const agesAt150 = sim.projectiles.map((p) => p.age);
  assert.ok(sim.projectiles.every((p) => p.x > 179), '控制期间卡牌继续沿物理轨迹飞行');
  stepN(sim, 16); // t≈1.633
  assert.ok(sim.projectiles.every((p, i) => p.age > agesAt150[i]), '卡牌年龄持续推进');

  stepN(sim, 44); // t=2.0：控制到期
  assert.equal(sim.steps, 240);
  assert.equal(sim.ctx.isSkillBlocked(magician), false);
  const controlRemoved = eventsOf(sim, 'statusRemove', { statusType: 'stun' });
  assert.equal(controlRemoved.length, 1);
  closeTo(assert, controlRemoved[0].time, 2.0, 1e-9);
  assert.equal(eventsOf(sim, 'cast').length, 1, '解除控制时冷却尚余 0.4 秒，不应立刻施法');
  closeTo(assert, magician.cooldown, 0.4, 1e-9, '控制期间冷却继续计时，剩余 0.4 秒');
  assert.deepEqual(sim.projectiles.map((p) => p.id), firstIds, '解除控制时旧卡牌仍在飞行');
  assert.equal(getSkillHud(magician).state, 'cooldown');

  stepN(sim, 47); // t≈2.392
  assert.equal(eventsOf(sim, 'cast').length, 1);
  sim.step(); // t=2.4：按剩余冷却恢复施法
  assert.equal(sim.steps, 288);
  const casts = eventsOf(sim, 'cast');
  assert.equal(casts.length, 2);
  closeTo(assert, casts[1].time, 2.4, 1e-9, '首次施法 0.8 + 周期 1.6 = 2.4，不因控制重置');
  stepN(sim, 192);
  assert.equal(eventsOf(sim, 'cast').length, 3);
  closeTo(assert, eventsOf(sim, 'cast')[2].time, 4.0, 1e-9);
});

test('若冷却在控制期间归零，解除控制当步立即恢复施法', () => {
  const overrides = {
    characters: {
      dummy: { maxHp: 100000 },
      magician: {
        skill: {
          countMin: 2,
          countMax: 2,
          fanAngleDeg: 0,
          cardSpeed: 100,
          cardLifetime: 2.5,
          initialCooldown: 0.8,
          castInterval: 1.6
        }
      }
    }
  };
  const { sim, magician, target } = setupMagicianLab(overrides, { seed: 4321 });
  stepN(sim, 96); // 第一次施法 t=0.8
  assert.equal(eventsOf(sim, 'cast').length, 1);
  const firstIds = sim.projectiles.map((p) => p.id);
  sim.ctx.applyControl(target, magician, {
    type: 'stun',
    label: '长禁锢',
    duration: 2.0,
    preventsSkills: true,
    preventsMovement: false,
    pinsSource: false
  });
  stepN(sim, 192); // t=2.4：冷却已归零，但仍在控制中（到期于 2.8）
  assert.equal(sim.steps, 288);
  assert.equal(sim.ctx.isSkillBlocked(magician), true);
  closeTo(assert, magician.cooldown, 0, 1e-12);
  assert.equal(eventsOf(sim, 'cast').length, 1, '冷却归零但受控时仍不能施法');
  assert.deepEqual(sim.projectiles.map((p) => p.id), firstIds, '首轮两张牌仍存活在场上');
  assert.equal(sim.projectiles.length, 2);

  stepN(sim, 48); // t=2.8：控制到期，当步立即施法
  assert.equal(sim.steps, 336);
  const casts = eventsOf(sim, 'cast');
  assert.equal(casts.length, 2, '解除控制当步应立即恢复施法');
  closeTo(assert, casts[1].time, 2.8, 1e-9);
  closeTo(assert, eventsOf(sim, 'statusRemove', { statusType: 'stun' })[0].time, 2.8, 1e-9);
  const idsNow = sim.projectiles.map((p) => p.id);
  assert.ok(firstIds.every((id) => idsNow.includes(id)), '首轮卡牌在第二次施法时仍未消失');
  assert.equal(idsNow.length, 4, '首轮 2 张 + 新施法 2 张');
  stepN(sim, 192);
  assert.equal(eventsOf(sim, 'cast').length, 3);
  closeTo(assert, eventsOf(sim, 'cast')[2].time, 4.4, 1e-9);
});

test('卡牌寿命可配置（默认 2.5 秒）：未命中的卡牌到期销毁，reason=lifetime，时间准确', () => {
  const overrides = {
    characters: {
      dummy: { maxHp: 100000 },
      magician: {
        skill: {
          countMin: 1,
          countMax: 1,
          fanAngleDeg: 0,
          cardSpeed: 100,
          cardLifetime: 0.3,
          initialCooldown: DT,
          cardBounces: 2
        }
      }
    }
  };
  const { sim, target } = setupMagicianLab(overrides, { seed: 5 });
  sim.step(); // 第 1 步施法
  const cast = eventsOf(sim, 'cast')[0];
  assert.equal(cast.count, 1);
  closeTo(assert, cast.time, DT, 1e-12);
  assert.equal(sim.projectiles.length, 1);
  stepN(sim, 35);
  assert.equal(sim.steps, 36);
  assert.equal(sim.projectiles.length, 1, '施法后 35/120 秒时仍应存活');
  sim.step();
  assert.equal(sim.steps, 37);
  assert.equal(sim.projectiles.length, 0, '施法后 0.3 秒到期');
  const expired = eventsOf(sim, 'projectileExpire');
  assert.equal(expired.length, 1);
  assert.equal(expired[0].reason, 'lifetime');
  closeTo(assert, expired[0].time - cast.time, 0.3, 1e-9, '寿命应准确等于配置的 0.3 秒');
  closeTo(assert, expired[0].time, 0.3 + DT, 1e-9);
  assert.equal(target.hp, 100000, '未命中的卡牌不造成伤害');
  assert.equal(eventsOf(sim, 'hit').length, 0);
});

test('实战统计：每张卡牌至多造成一次伤害、单张牌最多反弹一次、存在自然过期与撞墙销毁', () => {
  const { sim } = makeLabSim({ seed: 1000, fighterIds: ['vampire', 'magician'] });
  sim.runToEnd();
  const cardHits = eventsOf(sim, 'hit', { kind: 'card' });
  const cardDamages = eventsOf(sim, 'damage', { kind: 'card' });
  assert.ok(cardHits.length >= 5, `固定种子 1000 应有多次卡牌命中，实际 ${cardHits.length}`);
  assert.equal(cardHits.length, cardDamages.length);
  const hitIds = cardHits.map((e) => e.projectileId);
  assert.equal(new Set(hitIds).size, hitIds.length, '同一张牌不能命中多次');
  const damageIds = cardDamages.map((e) => e.projectileId);
  assert.equal(new Set(damageIds).size, damageIds.length, '同一张牌不能造成多次伤害');
  assert.deepEqual([...damageIds].sort(), [...hitIds].sort());
  for (let i = 0; i < cardHits.length; i += 1) {
    const hit = cardHits[i];
    const damage = cardDamages[i];
    assert.equal(hit.projectileId, damage.projectileId);
    assert.equal(hit.amount, hit.high ? 6 : 4);
    assert.equal(damage.amount, Math.min(hit.amount, damage.hpBefore));
    assert.equal(hit.rank >= 10, hit.high);
  }

  const bounceCounts = new Map();
  for (const event of eventsOf(sim, 'projectileBounce')) {
    assert.equal(event.kind, 'card');
    bounceCounts.set(event.projectileId, (bounceCounts.get(event.projectileId) ?? 0) + 1);
  }
  assert.ok(bounceCounts.size > 0, '默认对局应有卡牌发生墙壁反弹');
  for (const [id, count] of bounceCounts) {
    assert.ok(count <= DEFAULT_SKILL.cardBounces, `卡牌 ${id} 反弹 ${count} 次，超过上限`);
  }
  const expires = eventsOf(sim, 'projectileExpire', { kind: 'card' });
  const wallExpires = expires.filter((e) => e.reason === 'wall');
  const lifetimeExpires = expires.filter((e) => e.reason === 'lifetime');
  assert.ok(lifetimeExpires.length > 0, '应存在超过寿命自然销毁的卡牌');
  assert.ok(wallExpires.length > 0, '应存在第二次撞墙销毁的卡牌');
  for (const event of wallExpires) {
    assert.equal(bounceCounts.get(event.projectileId) ?? 0, DEFAULT_SKILL.cardBounces, '撞墙销毁前应已用完反弹次数');
  }
  for (const event of lifetimeExpires) {
    assert.ok((bounceCounts.get(event.projectileId) ?? 0) <= DEFAULT_SKILL.cardBounces);
  }
});
