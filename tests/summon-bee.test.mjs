import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import { createConfig } from '../src/config/config.js';
import { BattleSession } from '../src/game/session.js';
import {
  closeTo,
  createLabRegistries,
  eventsOf,
  freezeEntity,
  makeLabSim
} from './helpers/fixtures.mjs';

function makeSwarmSim({
  seed = 61,
  fighterIds = ['dummy', 'swarmkeeper'],
  skill = {},
  characters = {}
} = {}) {
  const overrides = {
    simulation: { maxMatchTime: 20 },
    characters: {
      ...characters,
      dummy: {
        maxHp: 100000,
        ...(characters.dummy ?? {})
      },
      swarmkeeper: {
        ...(characters.swarmkeeper ?? {}),
        skill: {
          cooldown: 999,
          initialCooldown: 0,
          spawnCount: 1,
          maxSwarm: 1,
          unitMaxHp: 6,
          unitLifetime: 10,
          unitRadius: 7,
          unitSpeed: 1,
          steerRate: 7,
          stingDamage: 1,
          stingInterval: 0.6,
          knockback: 0,
          ...skill,
          ...(characters.swarmkeeper?.skill ?? {})
        }
      }
    }
  };
  return makeLabSim({ seed, fighterIds, overrides });
}

test('可受击蜜蜂：唯一 ID/归属/半径/6 HP，敌方普攻两次击杀并清理，死亡不结束比赛', () => {
  assert.equal(DEFAULT_CONFIG.characters.swarmkeeper.skill.unitMaxHp, 6);
  const { sim } = makeSwarmSim({ seed: 61, fighterIds: ['dummy', 'swarmkeeper'] });
  const [dummy, keeper] = sim.entities;
  freezeEntity(dummy);
  freezeEntity(keeper);
  dummy.x = 300;
  dummy.y = 320;
  keeper.x = 100;
  keeper.y = 320;

  sim.step(); // 第 1 步：蜂群使召唤 1 只蜜蜂
  const bees = sim.ctx.fieldsOf(keeper.id, 'swarmUnit');
  assert.equal(bees.length, 1);
  const bee = bees[0];
  assert.ok(typeof bee.id === 'string' && bee.id.startsWith('field-'), '每只蜜蜂拥有唯一实例 ID');
  assert.equal(bee.sourceId, keeper.id);
  assert.equal(bee.ownerId, keeper.id);
  assert.equal(bee.team, keeper.slot);
  assert.equal(bee.radius, 7, '可视碰撞半径来自 unitRadius');
  assert.equal(bee.maxHp, 6);
  assert.equal(bee.hp, 6);
  assert.equal(bee.alive, true);
  assert.equal(bee.dead, false);
  assert.equal(bee.damageable, true);
  assert.equal(bee.isSummon, true);
  assert.equal(bee.lifetime, 10);
  assert.ok(Number.isFinite(bee.x) && Number.isFinite(bee.y));

  // 把蜜蜂移到敌方主球（dummy）接触范围内，等待主球普攻命中。
  bee.x = dummy.x + dummy.radius + bee.radius - 2;
  bee.y = dummy.y;
  sim.step(); // 第 2 步：dummy 普攻命中蜜蜂
  assert.equal(bee.hp, 2, '4 点普攻后 6 HP 蜜蜂剩 2');
  assert.equal(bee.alive, true);
  const firstHit = eventsOf(sim, 'hit', { kind: 'basic', sourceId: dummy.id });
  assert.equal(firstHit.length, 1);
  assert.equal(firstHit[0].targetId, bee.id);
  assert.equal(firstHit[0].targetType, 'summon');
  assert.equal(firstHit[0].ownerId, keeper.id);
  assert.equal(firstHit[0].attackType, 'basic');
  const firstDamage = eventsOf(sim, 'damage', { kind: 'basic', sourceId: dummy.id });
  assert.equal(firstDamage.length, 1);
  assert.equal(firstDamage[0].targetId, bee.id);
  assert.equal(firstDamage[0].ownerId, keeper.id);
  assert.equal(firstDamage[0].amount, 4);

  let guard = 0;
  while (bee.alive && guard < 200) {
    sim.step();
    guard += 1;
  }
  assert.equal(bee.alive, false, '第二次普攻应击杀蜜蜂');
  assert.equal(bee.dead, true);
  assert.equal(bee.hp, 0);
  assert.equal(sim.fields.some((field) => field.id === bee.id), false, '死亡蜜蜂立即从有效目标清理');
  assert.equal(sim.ctx.fieldsOf(keeper.id, 'swarmUnit').length, 0);

  const basicDamages = eventsOf(sim, 'damage', { kind: 'basic', sourceId: dummy.id });
  assert.equal(basicDamages.length, 2);
  assert.equal(basicDamages[0].amount, 4);
  assert.equal(basicDamages[1].amount, 2, '第二次普攻按剩余 2 点生命结算');

  const summonDeaths = eventsOf(sim, 'summonDeath');
  assert.equal(summonDeaths.length, 1);
  assert.equal(summonDeaths[0].fieldId, bee.id);
  assert.equal(summonDeaths[0].ownerId, keeper.id);
  assert.equal(summonDeaths[0].killerId, dummy.id);
  assert.equal(summonDeaths[0].attackType, 'basic');
  assert.equal(summonDeaths[0].kind, 'basic');
  assert.equal(eventsOf(sim, 'fieldRemove', { reason: 'killed' }).length, 1);

  // 蜜蜂死亡不结束比赛、不产生主战角色死亡、不增加主战小球或胜者。
  assert.equal(sim.finished, false);
  assert.equal(sim.result, null);
  assert.equal(eventsOf(sim, 'death').length, 0);
  assert.equal(eventsOf(sim, 'battleEnd').length, 0);
  assert.equal(sim.entities.length, 2);

  // 蜜蜂蜇刺伤害与命中归因给所有者，并区分 attackType=skill。
  const swarmHits = eventsOf(sim, 'hit', { kind: 'swarm' });
  assert.ok(swarmHits.length >= 1, '蜜蜂应保持原有追踪蜇刺');
  assert.ok(swarmHits.every((e) => (
    e.sourceId === keeper.id &&
    e.targetId === dummy.id &&
    e.attackType === 'skill'
  )));
  const swarmDamages = eventsOf(sim, 'damage', { kind: 'swarm' });
  assert.equal(swarmDamages.length, swarmHits.length);
  assert.ok(swarmDamages.every((e) => (
    e.sourceId === keeper.id &&
    e.targetId === dummy.id &&
    e.attackType === 'skill'
  )));

  // 重新召唤必须遵守原技能冷却，不能死亡后立即无限补充。
  assert.ok(keeper.cooldown > 900, '初始召唤后仍处于长冷却中');
  for (let i = 0; i < 5; i += 1) sim.step();
  assert.equal(sim.ctx.fieldsOf(keeper.id, 'swarmUnit').length, 0, '冷却期间不补充');
  keeper.cooldown = 0;
  sim.step();
  const respawned = sim.ctx.fieldsOf(keeper.id, 'swarmUnit');
  assert.equal(respawned.length, 1, '冷却归零后按原规则重新召唤');
  assert.notEqual(respawned[0].id, bee.id, '新蜜蜂使用新的唯一实例 ID');
  sim.step();
  assert.equal(sim.ctx.fieldsOf(keeper.id, 'swarmUnit').length, 1, '一次施法只补充到规则上限');
});

test('蜜蜂寿命到期清理：fieldExpire reason=lifetime，数量统计释放且仍按冷却重召', () => {
  const { sim } = makeSwarmSim({
    seed: 62,
    fighterIds: ['swarmkeeper', 'dummy'],
    skill: { unitLifetime: 0.1, unitSpeed: 1 }
  });
  const [keeper, dummy] = sim.entities;
  freezeEntity(keeper);
  freezeEntity(dummy);
  keeper.x = 150;
  keeper.y = 320;
  dummy.x = 600;
  dummy.y = 600;

  sim.step();
  const bee = sim.ctx.fieldsOf(keeper.id, 'swarmUnit')[0];
  assert.ok(bee);
  for (let i = 0; i < 40 && bee.alive; i += 1) sim.step();
  assert.equal(bee.alive, false);
  assert.equal(bee.dead, true);
  assert.equal(sim.fields.some((field) => field.id === bee.id), false);
  assert.equal(sim.ctx.fieldsOf(keeper.id, 'swarmUnit').length, 0);
  const expired = eventsOf(sim, 'fieldExpire', { fieldId: bee.id });
  assert.equal(expired.length, 1);
  assert.equal(expired[0].reason, 'lifetime');
  assert.equal(eventsOf(sim, 'summonDeath').length, 0, '寿命到期不是被击杀');
  assert.equal(sim.finished, false);

  for (let i = 0; i < 5; i += 1) sim.step();
  assert.equal(sim.ctx.fieldsOf(keeper.id, 'swarmUnit').length, 0);
  keeper.cooldown = 0;
  sim.step();
  const next = sim.ctx.fieldsOf(keeper.id, 'swarmUnit');
  assert.equal(next.length, 1);
  assert.notEqual(next[0].id, bee.id);
});

test('卡牌等投射物通过共享目标接口命中敌方召唤物，己方召唤物不被误伤且主球优先瞄准保留', () => {
  const { sim } = makeLabSim({
    seed: 63,
    fighterIds: ['magician', 'dummy'],
    arenaId: 'open',
    overrides: {
      simulation: { maxMatchTime: 20 },
      characters: {
        dummy: { maxHp: 100000 },
        magician: {
          // 本用例只验证卡牌投射物与共享目标接口，隔离魔术师的远程普攻。
          basicAttack: { damage: 0 },
          skill: {
            initialCooldown: 0,
            castInterval: 999,
            countMin: 1,
            countMax: 1,
            fanAngleDeg: 0,
            cardSpeed: 600,
            cardLifetime: 2,
            baseDamage: 4,
            highRankBonus: 0
          }
        }
      }
    }
  });
  const [mage, dummy] = sim.entities;
  freezeEntity(mage);
  freezeEntity(dummy);
  mage.x = 150;
  mage.y = 320;
  dummy.x = 700;
  dummy.y = 320;
  const ownSummon = sim.ctx.spawnField({
    kind: 'probeSummon',
    sourceId: mage.id,
    x: 250,
    y: 320,
    radius: 12,
    maxHp: 6,
    hp: 6,
    lifetime: 10
  });
  const enemySummon = sim.ctx.spawnField({
    kind: 'probeSummon',
    sourceId: dummy.id,
    x: 400,
    y: 320,
    radius: 10,
    maxHp: 6,
    hp: 6,
    lifetime: 10
  });

  sim.step(); // 魔术师按主球方向施法（主动瞄准仍是主球）
  for (let i = 0; i < 90 && enemySummon.alive; i += 1) sim.step();
  assert.equal(ownSummon.hp, 6, '己方召唤物不会阻挡或受到己方卡牌伤害');
  assert.equal(enemySummon.hp, 2, '敌方卡牌沿途命中召唤物造成 4 点伤害');
  assert.equal(dummy.hp, 100000, '卡牌命中召唤物后销毁，不会继续伤害后方主球');
  const cardHits = eventsOf(sim, 'hit', { kind: 'card' });
  assert.ok(cardHits.some((e) => (
    e.targetId === enemySummon.id &&
    e.targetType === 'summon' &&
    e.ownerId === dummy.id &&
    e.attackType === 'skill'
  )));
  const cardDamages = eventsOf(sim, 'damage', { kind: 'card' });
  assert.ok(cardDamages.some((e) => (
    e.targetId === enemySummon.id &&
    e.ownerId === dummy.id &&
    e.attackType === 'skill' &&
    e.amount === 4
  )));

  // 移除敌方召唤物后再施法：卡牌穿过己方召唤物，命中后方主球。
  sim.ctx.removeField(enemySummon, 'test');
  mage.cooldown = 0;
  for (let i = 0; i < 200 && dummy.hp === 100000; i += 1) sim.step();
  assert.equal(ownSummon.hp, 6, '穿过己方召唤物也不造成友伤');
  assert.ok(dummy.hp < 100000, '无敌方召唤物阻挡时卡牌应命中主球');
  assert.ok(eventsOf(sim, 'damage', { kind: 'card' }).some((e) => (
    e.targetId === dummy.id && e.attackType === 'skill'
  )));
});

test('枪刃弧斩、双刃弧斩、回旋镖等按各自规则伤害敌方蜜蜂，主战目标仍优先', () => {
  // 枪骑士近身弧斩：真实弧形判定同时可命中范围内的敌方蜜蜂。
  {
    const { sim } = makeSwarmSim({
      seed: 64,
      fighterIds: ['lancer', 'swarmkeeper'],
      skill: { unitSpeed: 1, steerRate: 0.05 },
      characters: {
        lancer: {
          basicAttack: { damage: 0 },
          skill: {
            initialCooldown: 0,
            cooldown: 999,
            slashGap: 45,
            slashReach: 68,
            slashArcDeg: 145,
            slashDuration: 0.22,
            slashDamage: 4,
            slashKnockback: 0,
            windupDuration: 0.16,
            thrustDuration: 0.2,
            thrustDamage: 4,
            thrustKnockback: 0
          }
        }
      }
    });
    const [lancer, keeper] = sim.entities;
    freezeEntity(lancer);
    freezeEntity(keeper);
    lancer.x = 200;
    lancer.y = 320;
    lancer.facing = 0;
    keeper.x = 500;
    keeper.y = 320;
    sim.step();
    const bee = sim.ctx.fieldsOf(keeper.id, 'swarmUnit')[0];
    assert.ok(bee);
    bee.x = lancer.x + lancer.radius + bee.radius + 12;
    bee.y = lancer.y;
    for (let i = 0; i < 60 && eventsOf(sim, 'hit', { kind: 'lance', targetId: bee.id }).length === 0; i += 1) {
      sim.step();
    }
    const hit = eventsOf(sim, 'hit', { kind: 'lance', targetId: bee.id });
    assert.equal(hit.length, 1);
    assert.equal(hit[0].mode, 'slash');
    assert.equal(hit[0].targetType, 'summon');
    assert.equal(hit[0].ownerId, keeper.id);
    assert.equal(hit[0].attackType, 'skill');
    const damage = eventsOf(sim, 'damage', { kind: 'lance', targetId: bee.id });
    assert.equal(damage.length, 1);
    assert.equal(damage[0].amount, 4);
    assert.equal(damage[0].ownerId, keeper.id);
    assert.equal(bee.hp, 2);
    assert.equal(keeper.hp, keeper.maxHp, '弧斩范围外的敌方主球不受伤害');
    assert.equal(sim.finished, false);
  }

  // 双刃舞者进入攻击范围后主动挥出弧形刀刃，可命中范围内的敌方蜜蜂。
  {
    const { sim } = makeSwarmSim({
      seed: 65,
      fighterIds: ['blade_dancer', 'swarmkeeper'],
      skill: { unitSpeed: 1, steerRate: 0.05 },
      characters: {
        blade_dancer: {
          skill: {
            bladeCount: 2,
            triggerGap: 55,
            slashReach: 62,
            slashArcDeg: 150,
            swingInterval: 0.05,
            swingDuration: 0.12,
            recoveryDuration: 0.05,
            damage: 5,
            cooldown: 5,
            knockback: 0
          }
        }
      }
    });
    const [dancer, keeper] = sim.entities;
    freezeEntity(dancer);
    freezeEntity(keeper);
    dancer.x = 200;
    dancer.y = 320;
    dancer.facing = 0;
    keeper.x = 500;
    keeper.y = 320;
    sim.step();
    const bee = sim.ctx.fieldsOf(keeper.id, 'swarmUnit')[0];
    assert.ok(bee);
    bee.x = dancer.x + dancer.radius + bee.radius + 20;
    bee.y = dancer.y;
    for (let i = 0; i < 120 && eventsOf(sim, 'hit', { kind: 'blade', targetId: bee.id }).length === 0; i += 1) {
      sim.step();
    }
    const hits = eventsOf(sim, 'hit', { kind: 'blade', targetId: bee.id });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].ownerId, keeper.id);
    assert.equal(hits[0].attackType, 'skill');
    assert.equal(bee.hp, 1);
    assert.equal(eventsOf(sim, 'damage', { kind: 'blade', targetId: bee.id })[0].amount, 5);
    assert.equal(sim.finished, false);
  }

  // 回旋镖去程可命中路径上的敌方蜜蜂。
  {
    const { sim } = makeSwarmSim({
      seed: 66,
      fighterIds: ['boomeranger', 'swarmkeeper'],
      skill: { unitSpeed: 1, steerRate: 0.05 },
      characters: {
        boomeranger: {
          basicAttack: { damage: 0 },
          skill: {
            initialCooldown: 0,
            cooldown: 999,
            outSpeed: 300,
            returnSpeed: 300,
            outDuration: 0.4,
            lifetime: 1.5,
            hitRadius: 13,
            damage: 4,
            knockback: 0,
            maxActive: 1
          }
        }
      }
    });
    const [ranger, keeper] = sim.entities;
    freezeEntity(ranger);
    freezeEntity(keeper);
    ranger.x = 200;
    ranger.y = 320;
    keeper.x = 500;
    keeper.y = 320;
    sim.step();
    const bee = sim.ctx.fieldsOf(keeper.id, 'swarmUnit')[0];
    assert.ok(bee);
    bee.x = 320;
    bee.y = 320;
    for (let i = 0; i < 60 && eventsOf(sim, 'hit', { kind: 'boomerang', targetId: bee.id }).length === 0; i += 1) {
      sim.step();
    }
    const hits = eventsOf(sim, 'hit', { kind: 'boomerang', targetId: bee.id });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].ownerId, keeper.id);
    assert.equal(hits[0].attackType, 'skill');
    const damage = eventsOf(sim, 'damage', { kind: 'boomerang', targetId: bee.id });
    assert.equal(damage.length, 1);
    assert.equal(damage[0].amount, 4);
    assert.equal(bee.hp, 2);
    assert.equal(sim.finished, false);
  }
});

test('镜像蜂群使：所有权/阵营隔离、友伤禁止、蜜蜂死亡不判胜、主球死亡清理召唤物与重开清理', () => {
  const { sim } = makeSwarmSim({
    seed: 67,
    fighterIds: ['swarmkeeper', 'swarmkeeper'],
    skill: { unitSpeed: 1, steerRate: 0.05 }
  });
  const [p1, p2] = sim.entities;
  freezeEntity(p1);
  freezeEntity(p2);
  p1.x = 200;
  p1.y = 320;
  p2.x = 440;
  p2.y = 320;
  sim.step();
  const b1 = sim.ctx.fieldsOf(p1.id, 'swarmUnit')[0];
  const b2 = sim.ctx.fieldsOf(p2.id, 'swarmUnit')[0];
  assert.ok(b1 && b2);
  assert.notEqual(b1.id, b2.id);
  assert.equal(b1.sourceId, p1.id);
  assert.equal(b2.sourceId, p2.id);
  assert.equal(b1.ownerId, p1.id);
  assert.equal(b2.ownerId, p2.id);
  assert.equal(b1.team, p1.slot);
  assert.equal(b2.team, p2.slot);
  assert.notEqual(b1.team, b2.team);
  assert.deepEqual(
    sim.ctx.hostileTargets(p1).filter((t) => t.isSummon).map((t) => t.id),
    [b2.id]
  );
  assert.deepEqual(
    sim.ctx.hostileTargets(p2).filter((t) => t.isSummon).map((t) => t.id),
    [b1.id]
  );

  // 同阵营/所有者不能互相造成敌对伤害。
  assert.equal(sim.ctx.dealDamage(p1, b1, 999, { kind: 'probe' }), 0);
  assert.equal(sim.ctx.dealDamage(p2, b2, 999, { kind: 'probe' }), 0);
  assert.equal(b1.hp, 6);
  assert.equal(b2.hp, 6);

  // 蜂群使为远程定位：把各自蜜蜂放到敌方主球与对手的连线上，双方主球各发射
  // 一枚真实普攻投射物命中路径上的敌方召唤物；彼此主球不受伤。
  sim.projectileSystem.clear(); // 清理生成步骤中已发射的初始普攻弹道
  p1.basicCooldown = 0;
  p2.basicCooldown = 0;
  p1.stats.basicAttacks = 0;
  p2.stats.basicAttacks = 0;
  b1.x = p2.x - 40;
  b1.y = p2.y;
  b2.x = p1.x + 40;
  b2.y = p1.y;
  sim.step();
  sim.step();
  const basicDamage = p1.basicAttack.damage;
  assert.equal(basicDamage, 1, '蜂群使半伤规则：远程普攻精确为 1');
  assert.equal(b1.hp, b1.maxHp - basicDamage);
  assert.equal(b2.hp, b2.maxHp - basicDamage);
  assert.equal(p1.hp, p1.maxHp);
  assert.equal(p2.hp, p2.maxHp);
  const crossHits = eventsOf(sim, 'hit', { kind: 'basic' });
  assert.equal(crossHits.length, 2);
  assert.ok(crossHits.some((e) => e.sourceId === p1.id && e.targetId === b2.id && e.ownerId === p2.id && e.projectileId));
  assert.ok(crossHits.some((e) => e.sourceId === p2.id && e.targetId === b1.id && e.ownerId === p1.id && e.projectileId));
  assert.equal(p1.stats.basicAttacks, 1);
  assert.equal(p1.stats.basicHits, 1);
  assert.equal(p1.stats.basicDamage, basicDamage);

  // 击杀一只蜜蜂不结束比赛，也不影响主球生命。
  const remainingHp = b2.hp;
  const dealt = sim.ctx.dealDamage(p1, b2, 999, { kind: 'probe', attackType: 'skill' });
  assert.equal(dealt, remainingHp);
  assert.equal(b2.alive, false);
  assert.equal(sim.finished, false);
  assert.equal(sim.result, null);
  assert.equal(sim.ctx.fieldsOf(p2.id, 'swarmUnit').length, 0);
  assert.equal(sim.ctx.fieldsOf(p1.id, 'swarmUnit').length, 1);
  const deathEvent = eventsOf(sim, 'summonDeath').at(-1);
  assert.equal(deathEvent.fieldId, b2.id);
  assert.equal(deathEvent.ownerId, p2.id);
  assert.equal(deathEvent.killerId, p1.id);
  assert.equal(deathEvent.attackType, 'skill');

  // 原胜负逻辑：主球死亡才结算，并清理其所有剩余召唤物。
  sim.ctx.dealDamage(p2, p1, 999, { kind: 'probe', attackType: 'skill' });
  sim.step();
  assert.equal(sim.finished, true);
  assert.equal(sim.result.reason, 'knockout');
  assert.equal(sim.result.winnerId, p2.id);
  assert.equal(sim.result.loserId, p1.id);
  assert.equal(sim.fields.length, 0);
  assert.equal(sim.projectiles.length, 0);

  // 重开清理：旧模拟的蜂群实体、计时状态与状态全部清空。
  const config = createConfig({
    characters: {
      swarmkeeper: {
        skill: {
          cooldown: 999,
          initialCooldown: 0,
          spawnCount: 1,
          maxSwarm: 1,
          unitLifetime: 10,
          unitMaxHp: 6
        }
      }
    }
  });
  const { characterRegistry, arenaRegistry } = createLabRegistries();
  const session = new BattleSession({
    seed: 68,
    fighterIds: ['swarmkeeper', 'dummy'],
    arenaId: 'square',
    config,
    characterRegistry,
    arenaRegistry,
    autoStart: true,
    speed: 1
  });
  session.advance(0.05);
  const oldSim = session.sim;
  assert.ok(oldSim.fields.some((field) => field.kind === 'swarmUnit'));
  session.restart({ autoStart: true });
  assert.equal(oldSim.abandoned, true);
  assert.equal(oldSim.fields.length, 0);
  assert.equal(oldSim.projectiles.length, 0);
  assert.ok(oldSim.entities.every((e) => e.statuses.length === 0));
  assert.equal(session.sim.fields.length, 0);
  assert.equal(session.sim.time, 0);
  closeTo(assert, session.sim.time, 0, 1e-9);
});
