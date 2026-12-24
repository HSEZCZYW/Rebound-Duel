import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfig, resolveCharacterConfig } from '../src/config/config.js';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import { BattleSimulation } from '../src/core/simulation.js';
import { createCharacterRegistry } from '../src/characters/registry.js';
import { createArenaRegistry } from '../src/arenas/registry.js';
import { ArenaApp } from '../src/ui/app.js';
import { installFakeDom, makeEvent } from './helpers/fake-dom.mjs';
import { closeTo, createLabRegistries, eventsOf, freezeEntity } from './helpers/fixtures.mjs';

const NEW_IDS = [
  'lancer', 'guardian', 'blade_dancer', 'demolitionist', 'poisoner',
  'frost_mage', 'stormcaller', 'boomeranger', 'engineer', 'phantom',
  'cannoneer', 'web_hunter', 'magnetist', 'swarmkeeper', 'counterpuncher'
];
const ALL_IDS = ['vampire', 'magician', ...NEW_IDS];
const DT = DEFAULT_CONFIG.simulation.fixedDt;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeSim({ seed = 101, fighterIds, overrides = {} } = {}) {
  const config = createConfig(overrides);
  const { characterRegistry, arenaRegistry } = createLabRegistries();
  const sim = new BattleSimulation({
    seed,
    fighterIds,
    arenaId: 'square',
    config,
    characterRegistry,
    arenaRegistry
  });
  return { sim, config };
}

function actionEvents(sim, entityId) {
  return sim.events.all().filter((event) => {
    if (event.sourceId !== entityId && event.entityId !== entityId) return false;
    return ['hit', 'cast', 'fieldSpawn', 'explosion', 'lightning', 'freeze', 'webTrigger', 'counterReady', 'evade', 'recoil', 'turretFire', 'projectileBlock'].includes(event.type);
  });
}

test('扩充注册表：共 17 名角色，ID/名称/技能与数值配置独立且可覆盖', () => {
  const registry = createCharacterRegistry();
  assert.equal(registry.list().length, 17);
  assert.deepEqual(registry.ids(), ALL_IDS);
  assert.equal(new Set(registry.ids()).size, 17);
  assert.equal(new Set(registry.list().map((d) => d.name)).size, 17);
  assert.equal(new Set(registry.list().map((d) => d.color)).size, 17);
  const skillIds = registry.list().map((d) => d.defaults.skill.id);
  assert.equal(new Set(skillIds).size, 17);
  for (const definition of registry.list()) {
    assert.equal(typeof definition.name, 'string');
    assert.match(definition.name, /[\u4e00-\u9fff]/);
    assert.ok(definition.description && definition.description.length > 6);
    assert.equal(typeof definition.update, 'function');
    assert.equal(typeof definition.draw, 'function');
    assert.equal(typeof definition.createState, 'function');
    assert.equal(typeof definition.getCooldownDuration, 'function');
    assert.ok(definition.defaults.maxHp > 0 && definition.defaults.speed > 0);
    assert.ok(definition.defaults.skill.name.length > 0);
    assert.equal(definition.defaults, DEFAULT_CONFIG.characters[definition.id]);
  }
  const lancer = registry.get('lancer');
  const custom = createConfig({ characters: { lancer: { skill: { slashDamage: 99, cooldown: 4.2 } } } });
  const resolved = resolveCharacterConfig(lancer, custom);
  assert.equal(resolved.skill.slashDamage, 99);
  assert.equal(resolved.skill.cooldown, 4.2);
  assert.equal(resolved.skill.name, lancer.defaults.skill.name, '覆盖部分字段时保留其余默认值');
  assert.equal(lancer.defaults.skill.slashDamage, 9, '默认配置不被覆盖污染');
  assert.equal(lancer.defaults.skill.thrustDamage, 14);
});

test('15 名新角色对木桩与镜像都能完赛：技能生效、实体数量受控、结束后彻底清理', () => {
  for (const id of NEW_IDS) {
    for (const mode of ['dummy', 'mirror']) {
      const fighterIds = mode === 'dummy' ? [id, 'dummy'] : [id, id];
      const { sim } = makeSim({
        seed: mode === 'dummy' ? 101 : 202,
        fighterIds,
        overrides: { simulation: { maxMatchTime: 8 } }
      });
      assert.notEqual(sim.entities[0].state, sim.entities[1].state, `${id} 镜像应拥有独立状态`);
      let steps = 0;
      while (!sim.finished && steps < 1200) {
        sim.step();
        steps += 1;
        const activeFields = sim.fields.filter((f) => !f.dead);
        assert.ok(activeFields.length <= 12, `${id}/${mode}: 场地实体失控 ${activeFields.length}`);
        for (const field of activeFields) {
          assert.ok(field.age <= field.lifetime + DT + 1e-6, `${id}/${mode}: 场地实体超寿命`);
          assert.ok(Number.isFinite(field.x + field.y + field.radius), `${id}/${mode}: 场地实体非有限数`);
        }
        for (const entity of sim.entities) {
          assert.ok(Number.isFinite(entity.x + entity.y + entity.vx + entity.vy + entity.hp + entity.facing), `${id}/${mode}: 非有限数`);
          assert.ok(entity.hp >= 0 && entity.hp <= entity.maxHp + 1e-9, `${id}/${mode}: 生命越界`);
          assert.ok(entity.statuses.length <= 12, `${id}/${mode}: 状态异常堆积`);
          for (const status of entity.statuses) {
            assert.ok(!status.removed, `${id}/${mode}: 残留已移除状态`);
            if (status.control) {
              assert.ok(status.duration <= 1.0 + 1e-9, `${id}/${mode}: 控制时长过长 ${status.duration}`);
              assert.ok(status.remaining <= 1.0 + 1e-9, `${id}/${mode}: 控制剩余过长`);
            }
          }
        }
      }
      assert.equal(sim.finished, true, `${id}/${mode}: 未在安全步数内结束`);
      assert.ok(['knockout', 'timeout'].includes(sim.result.reason));
      assert.ok(sim.result.duration <= 8 + 1e-6);
      assert.equal(sim.fields.length, 0, `${id}/${mode}: 结束后未清理场地实体`);
      assert.equal(sim.projectiles.length, 0, `${id}/${mode}: 结束后未清理投射物`);
      for (const entity of sim.entities) {
        assert.equal(entity.statuses.length, 0, `${id}/${mode}: 结束后未清理状态`);
      }
      assert.ok(actionEvents(sim, 'p1').length > 0, `${id}/${mode}: 技能未产生任何动作或命中事件`);
      if (mode === 'mirror') {
        assert.ok(actionEvents(sim, 'p2').length > 0, `${id}/mirror: 镜像对手未产生动作或命中`);
      }
    }
  }
});

test('机制冒烟：护盾拦截、虚化闪避、受击瞬移反击、毒层上限与冻结冷却', () => {
  // 铁卫：旋转护盾拦截敌方投射物
  {
    const { sim } = makeSim({
      seed: 7,
      fighterIds: ['guardian', 'dummy'],
      overrides: { simulation: { maxMatchTime: 3 } }
    });
    const [guardian, dummy] = sim.entities;
    freezeEntity(guardian);
    freezeEntity(dummy);
    guardian.x = 200;
    guardian.y = 320;
    dummy.x = 520;
    dummy.y = 320;
    guardian.cooldown = 0;
    sim.step();
    assert.equal(sim.fields.filter((f) => f.kind === 'shield' && !f.dead).length, 1);
    assert.equal(guardian.state.shieldActive, true);
    sim.step();
    const hpBefore = guardian.hp;
    sim.ctx.spawnProjectile({
      kind: 'blockProbe',
      sourceId: dummy.id,
      x: 260,
      y: 320,
      vx: -300,
      vy: 0,
      speed: 300,
      hitRadius: 5,
      lifetime: 1,
      maxBounces: 0,
      damage: 20
    });
    sim.step();
    assert.ok(eventsOf(sim, 'projectileBlock').length >= 1, '护盾应拦截敌方投射物');
    assert.equal(guardian.hp, hpBefore, '被护盾挡住的投射物不应造成伤害');
    sim.runToEnd();
    assert.equal(guardian.state.shieldActive, false);
    assert.equal(sim.fields.length, 0);
  }

  // 幻影刺客：虚化期间免疫伤害
  {
    const { sim } = makeSim({
      seed: 8,
      fighterIds: ['phantom', 'dummy'],
      overrides: { simulation: { maxMatchTime: 3 } }
    });
    const [phantom, dummy] = sim.entities;
    freezeEntity(phantom);
    freezeEntity(dummy);
    phantom.x = 200;
    phantom.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    phantom.cooldown = 0;
    sim.step();
    assert.equal(phantom.state.phase, 'evade');
    assert.equal(sim.ctx.getStatuses(phantom, 'phantomEvade').length, 1);
    const hpBefore = phantom.hp;
    const dealt = sim.ctx.dealDamage(dummy, phantom, 30, { kind: 'probe' });
    assert.equal(dealt, 0);
    assert.equal(phantom.hp, hpBefore);
    assert.equal(eventsOf(sim, 'evade').length, 1);
    sim.runToEnd();
    assert.equal(phantom.statuses.length, 0);
  }

  // 反击武者：冷却完成后进入 1 秒反击就绪窗口，受击瞬移背后反击并保留通用普攻
  {
    const { sim } = makeSim({
      seed: 9,
      fighterIds: ['counterpuncher', 'dummy'],
      overrides: {
        simulation: { maxMatchTime: 4 },
        characters: {
          dummy: { maxHp: 500 },
          counterpuncher: { basicAttack: { knockback: 0, damage: 1 } }
        }
      }
    });
    const [fighter, dummy] = sim.entities;
    freezeEntity(fighter);
    freezeEntity(dummy);
    fighter.x = 300;
    fighter.y = 320;
    dummy.x = 440;
    dummy.y = 320;
    dummy.facing = Math.PI;
    fighter.cooldown = 0;
    sim.step();
    assert.equal(fighter.state.ready, true, '冷却完成后应进入反击就绪状态');
    assert.equal(eventsOf(sim, 'counterReady').length, 1);
    const hpBefore = fighter.hp;
    const startX = fighter.x;
    const startY = fighter.y;
    const dealt = sim.ctx.dealDamage(dummy, fighter, 20, { kind: 'probe' });
    closeTo(assert, dealt, 20, 1e-6, '先承受本次伤害，不再有旧的架势减伤');
    closeTo(assert, fighter.hp, hpBefore - 20, 1e-6);
    assert.equal(fighter.state.ready, false, '受击后立即消耗就绪状态');
    assert.ok(eventsOf(sim, 'counterBlink').length === 1, '应瞬移到攻击者背后');
    assert.ok(Math.hypot(fighter.x - startX, fighter.y - startY) >= 40, '应离开原位');
    const counterHit = eventsOf(sim, 'hit', { kind: 'counterStrike' })[0];
    assert.ok(counterHit, '应立刻进行背后近战反击');
    assert.equal(counterHit.sourceId, fighter.id);
    assert.equal(counterHit.targetId, dummy.id);
    assert.equal(counterHit.amount, 12);
    assert.equal(dummy.hp, 500 - 12);
    let basicHit = null;
    for (let i = 0; i < 240 && !basicHit; i += 1) {
      sim.step();
      basicHit = eventsOf(sim, 'hit', { kind: 'basic' }).find((e) => e.sourceId === fighter.id) ?? null;
    }
    assert.ok(basicHit, '应通过通用普攻机制保留贴身拳击');
    const basicHits = eventsOf(sim, 'hit', { kind: 'basic' }).filter((e) => e.sourceId === fighter.id);
    assert.ok(basicHits.every((e) => e.attackType === 'basic' && e.amount === 1), '角色 basicAttack 覆盖应生效');
    sim.runToEnd();
    assert.equal(sim.ctx.getStatuses(fighter, 'counterGuard').length, 0);
    assert.equal(fighter.statuses.length, 0);
  }

  // 毒药师：持续毒伤叠层不超过上限
  {
    const { sim } = makeSim({
      seed: 10,
      fighterIds: ['poisoner', 'dummy'],
      overrides: {
        simulation: { maxMatchTime: 3 },
        characters: {
          dummy: { maxHp: 800 },
          poisoner: {
            skill: {
              cooldown: 0.12,
              initialCooldown: 0,
              projectileSpeed: 800,
              impactDamage: 1,
              poisonDamagePerStack: 0.2,
              maxStacks: 3,
              poisonDuration: 10,
              poisonInterval: 0.5
            }
          }
        }
      }
    });
    const [poisoner, dummy] = sim.entities;
    freezeEntity(poisoner);
    freezeEntity(dummy);
    poisoner.x = 150;
    poisoner.y = 320;
    dummy.x = 320;
    dummy.y = 320;
    let maxStacks = 0;
    for (let i = 0; i < 240; i += 1) {
      sim.step();
      const poison = dummy.statuses.find((s) => !s.removed && s.type === 'poison');
      if (poison) maxStacks = Math.max(maxStacks, Number(poison.data.stacks) || 0);
      assert.ok((Number(poison?.data?.stacks) || 0) <= 3, '毒层不应超过上限');
    }
    assert.equal(maxStacks, 3, '应能叠满 3 层');
    assert.ok(eventsOf(sim, 'hit', { kind: 'poisonTick' }).length >= 1, '应结算持续毒伤');
    sim.runToEnd();
    assert.equal(dummy.statuses.length, 0);
  }

  // 冰术师：减速与冻结均生效，冻结间隔受内置冷却限制
  {
    const { sim } = makeSim({
      seed: 11,
      fighterIds: ['frost_mage', 'dummy'],
      overrides: {
        simulation: { maxMatchTime: 3.2 },
        characters: {
          dummy: { maxHp: 800 },
          frost_mage: {
            skill: {
              cooldown: 0.1,
              initialCooldown: 0,
              projectileSpeed: 900,
              projectileRadius: 8,
              damage: 1,
              freezeHits: 2,
              freezeDuration: 0.4,
              freezeCooldown: 2,
              slowDuration: 1,
              slowMultiplier: 0.55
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
    dummy.x = 320;
    dummy.y = 320;
    let sawSlow = false;
    for (let i = 0; i < 360; i += 1) {
      sim.step();
      if (sim.ctx.getStatuses(dummy, 'frostSlow').length > 0) sawSlow = true;
      for (const status of sim.ctx.getStatuses(dummy, 'freeze')) {
        assert.ok(status.remaining <= 0.4 + 1e-9);
      }
    }
    assert.equal(sawSlow, true, '冰晶命中应施加减速');
    const freezes = eventsOf(sim, 'freeze');
    assert.ok(freezes.length >= 2, `冻结应可再次触发，实际 ${freezes.length}`);
    for (let i = 1; i < freezes.length; i += 1) {
      assert.ok(freezes[i].time - freezes[i - 1].time >= 2 - DT * 2 - 1e-6, '冻结触发间隔应遵守内置冷却');
    }
    sim.runToEnd();
    assert.equal(dummy.statuses.length, 0);
  }
});

test('机制冒烟：炮塔/蜂群/牵丝上限与寿命，回旋镖双段命中，磁极交替与落雷预警', () => {
  // 工程师：强制射击塔时的共享塔数量上限、寿命、开火与命中
  {
    const { sim } = makeSim({
      seed: 12,
      fighterIds: ['engineer', 'dummy'],
      overrides: {
        simulation: { maxMatchTime: 2.6 },
        characters: {
          dummy: { maxHp: 800 },
          engineer: {
            skill: {
              cooldown: 0.1,
              initialCooldown: 0,
              maxTowers: 2,
              towerLifetime: 0.9,
              towerWeights: { shoot: 1, heal: 0, trap: 0 },
              shoot: {
                fireInterval: 0.2,
                fireRange: 400,
                projectileSpeed: 700,
                damage: 1
              }
            }
          }
        }
      }
    });
    const [engineer, dummy] = sim.entities;
    freezeEntity(engineer);
    freezeEntity(dummy);
    engineer.x = 150;
    engineer.y = 320;
    dummy.x = 360;
    dummy.y = 320;
    let maxTurrets = 0;
    for (let i = 0; i < 300; i += 1) {
      sim.step();
      const own = sim.fields.filter((f) => !f.dead && f.kind === 'tower' && f.sourceId === engineer.id);
      maxTurrets = Math.max(maxTurrets, own.length);
      assert.ok(own.length <= 2, '塔数量不应超过共享上限');
      for (const f of own) assert.ok(f.age <= f.lifetime + DT + 1e-6);
    }
    assert.equal(maxTurrets, 2, '应能部署到上限 2 座');
    assert.ok(eventsOf(sim, 'turretFire').length > 0, '炮塔应自动开火');
    assert.ok(eventsOf(sim, 'hit', { kind: 'turret' }).length > 0, '炮塔炮弹应命中');
    sim.runToEnd();
    assert.equal(sim.fields.length, 0);
  }

  // 蜂群使：蜂群数量上限与到期清理
  {
    const { sim } = makeSim({
      seed: 13,
      fighterIds: ['swarmkeeper', 'dummy'],
      overrides: {
        simulation: { maxMatchTime: 2.4 },
        characters: {
          dummy: { maxHp: 800 },
          swarmkeeper: {
            skill: {
              cooldown: 0.1,
              initialCooldown: 0,
              maxSwarm: 3,
              spawnCount: 2,
              unitLifetime: 1.0,
              stingDamage: 1,
              unitSpeed: 260
            }
          }
        }
      }
    });
    const [keeper, dummy] = sim.entities;
    freezeEntity(keeper);
    freezeEntity(dummy);
    keeper.x = 200;
    keeper.y = 320;
    dummy.x = 420;
    dummy.y = 320;
    let maxSwarm = 0;
    for (let i = 0; i < 280; i += 1) {
      sim.step();
      const own = sim.fields.filter((f) => !f.dead && f.kind === 'swarmUnit' && f.sourceId === keeper.id);
      maxSwarm = Math.max(maxSwarm, own.length);
      assert.ok(own.length <= 3, '蜂群数量不应超过上限');
      for (const f of own) assert.ok(f.age <= f.lifetime + DT + 1e-6);
    }
    assert.equal(maxSwarm, 3);
    assert.ok(eventsOf(sim, 'hit', { kind: 'swarm' }).length > 0);
    sim.runToEnd();
    assert.equal(sim.fields.length, 0);
  }

  // 织网猎手：真实撞墙牵丝、数量上限、寿命、伤害与减速
  {
    const { sim } = makeSim({
      seed: 14,
      fighterIds: ['web_hunter', 'dummy'],
      overrides: {
        battle: { steeringRate: 0 },
        simulation: { maxMatchTime: 2.4 },
        characters: {
          dummy: { maxHp: 800 },
          web_hunter: {
            skill: {
              wallCooldown: 0,
              maxThreads: 2,
              maxLength: 120,
              lifetime: 0.8,
              minLength: 24,
              damage: 1,
              slowDuration: 1.2,
              slowMultiplier: 0.7,
              hitCooldown: 0.8,
              threadWidth: 4
            }
          }
        }
      }
    });
    const [hunter, dummy] = sim.entities;
    freezeEntity(hunter);
    freezeEntity(dummy);
    dummy.x = 600;
    dummy.y = 540;
    // 连续真实撞墙：左 -> 上 -> 下
    hunter.x = 25;
    hunter.y = 320;
    hunter.vx = -240;
    hunter.vy = 0;
    sim.step();
    hunter.x = 300;
    hunter.y = 25;
    hunter.vx = 0;
    hunter.vy = -240;
    sim.step();
    hunter.x = 300;
    hunter.y = 615;
    hunter.vx = 0;
    hunter.vy = 240;
    sim.step();
    let maxThreads = 0;
    let sawExpire = false;
    for (let i = 0; i < 160; i += 1) {
      sim.step();
      const own = sim.fields.filter((f) => !f.dead && f.kind === 'webThread' && f.sourceId === hunter.id);
      maxThreads = Math.max(maxThreads, own.length);
      assert.ok(own.length <= 2, '丝线数量不应超过上限');
      for (const f of own) {
        assert.ok(f.age <= f.lifetime + DT + 1e-6, '丝线不应超过寿命');
        assert.ok(f.x >= 0 && f.x <= 640 && f.y >= 0 && f.y <= 640, '锚点应在场地内');
        assert.ok(f.data.endX >= 0 && f.data.endX <= 640 && f.data.endY >= 0 && f.data.endY <= 640);
      }
    }
    assert.equal(maxThreads, 2, '应能创建到上限 2 根');
    sawExpire = eventsOf(sim, 'fieldExpire', { fieldKind: 'webThread', reason: 'lifetime' }).length > 0;
    assert.equal(sawExpire, true, '丝线应在寿命到期后清理');
    assert.ok(eventsOf(sim, 'wallBounce', { entityId: hunter.id }).length >= 3);
    assert.ok(eventsOf(sim, 'cast', { entityId: hunter.id, phase: 'anchor' }).length >= 3);
    sim.runToEnd();
    assert.equal(sim.fields.length, 0);
    assert.equal(hunter.state.activeThreadId, null);
    assert.deepEqual(hunter.state.anchors, []);
    assert.deepEqual(hunter.state.hitCooldowns, {});
  }

  // 织网猎手：丝线命中造成技能伤害并减速，结束后清理状态与冷却
  {
    const { sim: triggerSim } = makeSim({
      seed: 15,
      fighterIds: ['web_hunter', 'dummy'],
      overrides: {
        battle: { steeringRate: 0 },
        simulation: { maxMatchTime: 1.5 },
        characters: {
          web_hunter: {
            skill: {
              wallCooldown: 0.3,
              maxThreads: 1,
              maxLength: 280,
              lifetime: 2,
              minLength: 24,
              damage: 5,
              slowDuration: 1.2,
              slowMultiplier: 0.7,
              hitCooldown: 0.8,
              threadWidth: 4
            }
          }
        }
      }
    });
    const [hunter2, dummy2] = triggerSim.entities;
    freezeEntity(hunter2);
    freezeEntity(dummy2);
    dummy2.x = 200;
    dummy2.y = 150;
    hunter2.x = 25;
    hunter2.y = 320;
    hunter2.vx = -240;
    hunter2.vy = 0;
    triggerSim.step();
    hunter2.x = 280;
    hunter2.y = 320;
    hunter2.vx = 0;
    hunter2.vy = 0;
    triggerSim.step();
    dummy2.y = 360;
    let sawSlow = false;
    for (let i = 0; i < 90; i += 1) {
      triggerSim.step();
      const slow = triggerSim.ctx.getStatuses(dummy2, 'webSlow')[0];
      if (slow) {
        sawSlow = true;
        closeTo(assert, slow.moveMultiplier, 0.7, 1e-9);
      }
    }
    assert.equal(sawSlow, true, '敌人穿越丝线后应被减速');
    assert.ok(eventsOf(triggerSim, 'hit', { kind: 'web' }).length >= 1);
    assert.ok(eventsOf(triggerSim, 'webTrigger').length >= 1);
    triggerSim.runToEnd();
    assert.equal(dummy2.statuses.length, 0);
    assert.equal(hunter2.state.activeThreadId, null);
    assert.deepEqual(hunter2.state.hitCooldowns, {});
  }

  // 回旋猎手：去程与回程各命中一次
  {
    const { sim } = makeSim({
      seed: 16,
      fighterIds: ['boomeranger', 'dummy'],
      overrides: {
        simulation: { maxMatchTime: 2 },
        characters: {
          dummy: { maxHp: 800 },
          boomeranger: {
            skill: {
              cooldown: 0.2,
              initialCooldown: 0,
              outSpeed: 500,
              returnSpeed: 500,
              outDuration: 0.5,
              lifetime: 2,
              damage: 2,
              maxActive: 1
            }
          }
        }
      }
    });
    const [ranger, dummy] = sim.entities;
    freezeEntity(ranger);
    freezeEntity(dummy);
    ranger.x = 150;
    ranger.y = 320;
    dummy.x = 350;
    dummy.y = 320;
    let hit = false;
    for (let i = 0; i < 180 && !hit; i += 1) {
      sim.step();
      const hits = eventsOf(sim, 'hit', { kind: 'boomerang', targetId: dummy.id });
      if (hits.some((e) => e.phase === 'out') && hits.some((e) => e.phase === 'back')) hit = true;
    }
    assert.equal(hit, true, '回旋镖去程与回程应各命中一次');
    const hits = eventsOf(sim, 'hit', { kind: 'boomerang', targetId: dummy.id });
    assert.ok(hits.filter((e) => e.phase === 'out').length <= 1);
    assert.ok(hits.filter((e) => e.phase === 'back').length <= 1);
    assert.equal(hits.length, 2);
    sim.runToEnd();
    assert.equal(sim.fields.length, 0);
  }

  // 磁力师：吸引/排斥交替并产生两类命中
  {
    const { sim } = makeSim({
      seed: 17,
      fighterIds: ['magnetist', 'dummy'],
      overrides: {
        simulation: { maxMatchTime: 3.2 },
        characters: {
          dummy: { maxHp: 800 },
          magnetist: {
            skill: {
              cooldown: 0.45,
              initialCooldown: 0,
              fieldDuration: 0.25,
              fieldRadius: 300,
              damage: 1
            }
          }
        }
      }
    });
    const [magnet, dummy] = sim.entities;
    freezeEntity(magnet);
    freezeEntity(dummy);
    magnet.x = 150;
    magnet.y = 320;
    dummy.x = 350;
    dummy.y = 320;
    for (let i = 0; i < 220; i += 1) sim.step();
    const casts = eventsOf(sim, 'cast').filter((e) => e.skillId === 'magnetPulse');
    assert.ok(casts.length >= 3);
    for (let i = 1; i < casts.length; i += 1) {
      assert.notEqual(casts[i].polarity, casts[i - 1].polarity, '磁极应交替变化');
    }
    assert.ok(eventsOf(sim, 'hit', { kind: 'magnetAttract' }).length > 0);
    assert.ok(eventsOf(sim, 'hit', { kind: 'magnetRepel' }).length > 0);
    sim.runToEnd();
    assert.equal(sim.fields.length, 0);
  }

  // 雷术师：冷却就绪时受到实际非致命伤害触发受伤闪电瞬移并消耗冷却
  {
    const { sim } = makeSim({
      seed: 18,
      fighterIds: ['stormcaller', 'dummy'],
      overrides: {
        simulation: { maxMatchTime: 2 },
        characters: {
          stormcaller: {
            skill: { initialCooldown: 0, cooldown: 3, blinkDistance: 160, minLandingRatio: 0.55 }
          }
        }
      }
    });
    const [storm, dummy] = sim.entities;
    freezeEntity(storm);
    freezeEntity(dummy);
    storm.x = 250;
    storm.y = 320;
    dummy.x = 450;
    dummy.y = 320;
    storm.cooldown = 0;
    sim.step();
    const hpBefore = storm.hp;
    sim.ctx.dealDamage(dummy, storm, 5, { kind: 'probe' });
    assert.equal(storm.hp, hpBefore - 5, '先承受本次伤害');
    const blink = eventsOf(sim, 'lightningBlink')[0];
    assert.ok(blink, '受伤后应触发闪电瞬移');
    assert.ok(blink.distance >= 140 && blink.distance <= 180, `瞬移距离应约 160，实际 ${blink.distance}`);
    assert.equal(storm.cooldown, 3, '瞬移消耗独立技能冷却');
    assert.ok(storm.x < 250, '应向远离攻击者的方向瞬移');
    assert.ok(eventsOf(sim, 'cast', { phase: 'blink' }).length === 1);
    sim.runToEnd();
    assert.equal(sim.fields.length, 0);
  }
});

test('界面冒烟：在真实页面结构中逐个切换 15 名新角色镜像并渲染技能与场地实体', (t) => {
  const fake = installFakeDom({ htmlPath: path.join(ROOT, 'index.html') });
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame
  };
  globalThis.window = fake.window;
  globalThis.document = fake.document;
  globalThis.requestAnimationFrame = fake.window.requestAnimationFrame;
  globalThis.cancelAnimationFrame = fake.window.cancelAnimationFrame;
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const registry = createCharacterRegistry();
  const arenaRegistry = createArenaRegistry();
  const app = new ArenaApp({
    config: createConfig(),
    characterRegistry: registry,
    arenaRegistry
  });
  app.init();
  const doc = fake.document;
  const selectA = doc.getElementById('fighter-a');
  const selectB = doc.getElementById('fighter-b');
  const canvas = doc.getElementById('arena-canvas');
  app.session.setSpeed(4);
  let timestamp = 0;
  const stepFrames = (count, stepMs = 50) => {
    for (let i = 0; i < count; i += 1) {
      timestamp += stepMs;
      fake.runAnimationFrame(timestamp);
    }
  };
  for (const id of NEW_IDS) {
    selectB.value = id;
    selectA.value = id;
    selectA.dispatchEvent(makeEvent('change', { bubbles: true, target: selectA }));
    assert.deepEqual(app.session.fighterIds, [id, id], `${id}: 应可切换为镜像对战`);
    assert.deepEqual(
      app.hudRefs.map((h) => h.nameEl.textContent),
      [registry.get(id).name, registry.get(id).name]
    );
    stepFrames(50);
    const stats = canvas._stats.calls;
    assert.ok((stats.fillText ?? 0) > 20, `${id}: 应绘制名称/生命/伤害文本`);
    assert.equal(stats.save, stats.restore, `${id}: Canvas save/restore 必须配对`);
    assert.ok(app.effects.seq > 0, `${id}: 应产生技能/命中特效`);
  }
});
