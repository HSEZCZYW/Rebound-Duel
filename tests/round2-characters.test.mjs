import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import { createCharacterRegistry } from '../src/characters/registry.js';
import { formatAmount, formatHp } from '../src/ui/format.js';
import { getSkillHud } from '../src/ui/hud.js';
import { closeTo, eventsOf, freezeEntity, makeLabSim } from './helpers/fixtures.mjs';

const DT = DEFAULT_CONFIG.simulation.fixedDt;

function runSteps(sim, count) {
  for (let i = 0; i < count && !sim.finished; i += 1) sim.step();
}

function stepUntil(sim, predicate, maxSteps = 1200, message = '条件') {
  let steps = 0;
  while (steps < maxSteps && !sim.finished && !predicate()) {
    sim.step();
    steps += 1;
  }
  assert.ok(predicate(), `${maxSteps} 步内应满足：${message}`);
  return steps;
}

function baseOverrides(extra = {}) {
  const { characters: extraCharacters = {}, ...rest } = extra;
  return {
    battle: { steeringRate: 0 },
    simulation: { maxMatchTime: 20 },
    ...rest,
    characters: {
      ...extraCharacters,
      dummy: {
        maxHp: 1000,
        basicAttack: { damage: 0, cooldown: 99 },
        ...(extraCharacters.dummy ?? {})
      }
    }
  };
}

test('半伤规则：蜂群使与毒药师精确乘 0.5，小数伤害与显示不向上取整', () => {
  const cfg = DEFAULT_CONFIG.characters;
  assert.equal(cfg.swarmkeeper.basicAttack.damage, 1);
  assert.equal(cfg.swarmkeeper.skill.stingDamage, 1.5);
  assert.equal(cfg.swarmkeeper.skill.unitMaxHp, 6, '蜜蜂仍为 6 HP 可击杀召唤物');
  assert.equal(cfg.poisoner.basicAttack.damage, 1);
  assert.equal(cfg.poisoner.skill.impactDamage, 1.5);
  assert.equal(cfg.poisoner.skill.poisonDamagePerStack, 0.75);
  // 冷却与其他机制不变
  assert.equal(cfg.swarmkeeper.skill.cooldown, 1.8);
  assert.equal(cfg.poisoner.skill.cooldown, 1.05);
  assert.equal(cfg.poisoner.skill.poisonInterval, 0.5);
  assert.equal(formatAmount(1), '1');
  assert.equal(formatAmount(1.5), '1.5');
  assert.equal(formatAmount(0.75), '0.75');
  assert.equal(formatHp(88.5), '88.5');
  assert.equal(formatHp(89.25), '89.25');

  // 蜂群使普攻实际结算 1 点（非取整、非 2）
  {
    const { sim } = makeLabSim({
      seed: 301,
      fighterIds: ['swarmkeeper', 'dummy'],
      overrides: baseOverrides({
        characters: {
          swarmkeeper: { skill: { cooldown: 999, initialCooldown: 999 } }
        }
      })
    });
    const [keeper, dummy] = sim.entities;
    freezeEntity(keeper);
    freezeEntity(dummy);
    keeper.x = 150;
    keeper.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    keeper.basicCooldown = 0;
    sim.step();
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'basic', sourceId: keeper.id }).length === 1, 200, '蜂群使普攻命中');
    assert.equal(dummy.hp, 1000 - 1);
    assert.equal(keeper.stats.basicDamage, 1);
    assert.equal(keeper.stats.basicHits, 1);
  }

  // 蜂群蜇刺实际结算 1.5，蜜蜂仍可被击杀
  {
    const { sim } = makeLabSim({
      seed: 302,
      fighterIds: ['swarmkeeper', 'dummy'],
      overrides: baseOverrides({
        characters: {
          swarmkeeper: {
            basicAttack: { damage: 0 },
            skill: {
              cooldown: 999,
              initialCooldown: 0,
              spawnCount: 1,
              maxSwarm: 1,
              unitSpeed: 140,
              steerRate: 7,
              stingInterval: 0.6
            }
          }
        }
      })
    });
    const [keeper, dummy] = sim.entities;
    freezeEntity(keeper);
    freezeEntity(dummy);
    keeper.x = 150;
    keeper.y = 320;
    dummy.x = 300;
    dummy.y = 320;
    sim.step();
    const bee = sim.ctx.fieldsOf(keeper.id, 'swarmUnit')[0];
    assert.equal(bee.maxHp, 6);
    assert.equal(bee.hp, 6);
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'swarm' }).length >= 1, 400, '蜜蜂蜇刺');
    const hit = eventsOf(sim, 'hit', { kind: 'swarm' })[0];
    assert.equal(hit.attackType, 'skill');
    assert.equal(hit.amount, 1.5);
    const damage = eventsOf(sim, 'damage', { kind: 'swarm' })[0];
    assert.equal(damage.amount, 1.5);
    closeTo(assert, dummy.hp, 1000 - 1.5, 1e-9);
  }

  // 毒药师毒液冲击 1.5，每层每跳 0.75，普攻 1
  {
    const { sim } = makeLabSim({
      seed: 303,
      fighterIds: ['poisoner', 'dummy'],
      overrides: baseOverrides({
        characters: {
          poisoner: {
            basicAttack: { damage: 0 },
            skill: { cooldown: 999, initialCooldown: 0 }
          }
        }
      })
    });
    const [poisoner, dummy] = sim.entities;
    freezeEntity(poisoner);
    freezeEntity(dummy);
    poisoner.x = 150;
    poisoner.y = 320;
    dummy.x = 300;
    dummy.y = 320;
    sim.step();
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'poison' }).length >= 1, 200, '毒液弹命中');
    assert.equal(eventsOf(sim, 'hit', { kind: 'poison' })[0].amount, 1.5);
    closeTo(assert, dummy.hp, 1000 - 1.5, 1e-9);
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'poisonTick' }).length >= 1, 200, '毒发结算');
    const tick = eventsOf(sim, 'hit', { kind: 'poisonTick' })[0];
    assert.equal(tick.amount, 0.75);
    assert.equal(tick.stacks, 1);
    const tickDamage = eventsOf(sim, 'damage', { kind: 'poisonTick' })[0];
    assert.equal(tickDamage.amount, 0.75);
    closeTo(assert, dummy.hp, 1000 - 1.5 - 0.75, 1e-9);
  }
  {
    const { sim } = makeLabSim({
      seed: 304,
      fighterIds: ['poisoner', 'dummy'],
      overrides: baseOverrides({
        characters: {
          poisoner: { skill: { cooldown: 999, initialCooldown: 999 } }
        }
      })
    });
    const [poisoner, dummy] = sim.entities;
    freezeEntity(poisoner);
    freezeEntity(dummy);
    poisoner.x = 150;
    poisoner.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    poisoner.basicCooldown = 0;
    sim.step();
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'basic', sourceId: poisoner.id }).length === 1, 200, '毒药师普攻命中');
    assert.equal(dummy.hp, 1000 - 1);
    assert.equal(poisoner.stats.basicDamage, 1);
  }
});

test('枪骑士：近身弧斩一次伤害、中距蓄力突刺、射程外保持就绪不空放、未命中不扣血', () => {
  const skill = DEFAULT_CONFIG.characters.lancer.skill;
  assert.equal(skill.slashGap, 45);
  assert.equal(skill.thrustRange, 175);
  assert.ok(skill.slashDamage >= 8 && skill.slashDamage <= 12);
  assert.ok(skill.thrustDamage >= 12 && skill.thrustDamage <= 16);

  // 近身（表面间隙 32 ≤ 45）：大弧度挥砍 10，同一目标一次
  {
    const { sim } = makeLabSim({
      seed: 311,
      fighterIds: ['lancer', 'dummy'],
      overrides: baseOverrides({
        characters: { lancer: { basicAttack: { damage: 0 } } }
      })
    });
    const [lancer, dummy] = sim.entities;
    freezeEntity(lancer);
    freezeEntity(dummy);
    lancer.x = 200;
    lancer.y = 320;
    lancer.facing = 0;
    dummy.x = 280; // gap = 80 - 24 - 24 = 32
    dummy.y = 320;
    lancer.cooldown = 0;
    sim.step();
    assert.equal(lancer.state.phase, 'slash');
    assert.equal(eventsOf(sim, 'cast', { phase: 'slash' }).length, 1);
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'lance' }).length >= 1, 120, '近身弧斩命中');
    const hit = eventsOf(sim, 'hit', { kind: 'lance' })[0];
    assert.equal(hit.mode, 'slash');
    assert.equal(hit.amount, 9);
    assert.equal(hit.attackType, 'skill');
    assert.equal(dummy.hp, 1000 - 9);
    runSteps(sim, 80);
    const hits = eventsOf(sim, 'hit', { kind: 'lance', targetId: dummy.id });
    assert.equal(hits.length, 1, '同一挥砍对同一敌人最多一次伤害');
    assert.equal(dummy.hp, 1000 - 9);
    assert.equal(lancer.state.phase, 'idle');
    assert.ok(lancer.cooldown > 1.0 && lancer.cooldown <= 1.7, '收招后进入约 1.7 秒冷却');
  }

  // 中距（表面间隙 132 ∈ 45–175）：短暂蓄力后直线突刺 14，并小幅冲刺
  {
    const { sim } = makeLabSim({
      seed: 312,
      fighterIds: ['lancer', 'dummy'],
      overrides: baseOverrides({
        characters: { lancer: { basicAttack: { damage: 0 } } }
      })
    });
    const [lancer, dummy] = sim.entities;
    freezeEntity(lancer);
    freezeEntity(dummy);
    lancer.x = 150;
    lancer.y = 320;
    lancer.facing = 0;
    dummy.x = 330; // gap = 180 - 48 = 132
    dummy.y = 320;
    lancer.cooldown = 0;
    sim.step();
    assert.equal(lancer.state.phase, 'windup');
    assert.equal(eventsOf(sim, 'cast', { phase: 'windup' }).length, 1);
    const startX = lancer.x;
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'lance' }).length >= 1, 120, '突刺命中');
    const hit = eventsOf(sim, 'hit', { kind: 'lance' })[0];
    assert.equal(hit.mode, 'thrust');
    assert.equal(hit.amount, 14);
    assert.equal(dummy.hp, 1000 - 14);
    assert.ok(lancer.x > startX + 40, '突刺期间应实际向前冲刺');
    runSteps(sim, 80);
    assert.equal(eventsOf(sim, 'hit', { kind: 'lance', targetId: dummy.id }).length, 1, '一次突刺只结算一次');
    assert.equal(dummy.hp, 1000 - 14);
    assert.equal(lancer.state.phase, 'idle');
    assert.ok(lancer.cooldown > 0.7 && lancer.cooldown <= 1.7, '突刺收招后进入冷却');
  }

  // 射程外（表面间隙 > 175）：不施放、不消耗冷却，继续移动追近
  {
    const { sim } = makeLabSim({
      seed: 313,
      fighterIds: ['lancer', 'dummy'],
      overrides: baseOverrides({
        characters: { lancer: { basicAttack: { damage: 0 } } }
      })
    });
    const [lancer, dummy] = sim.entities;
    freezeEntity(dummy);
    lancer.x = 100;
    lancer.y = 320;
    lancer.vx = 300;
    lancer.vy = 0;
    lancer.facing = 0;
    lancer.baseSpeed = 300;
    lancer.cooldown = 0;
    dummy.x = 380; // center 280, gap = 232 > 175
    dummy.y = 320;
    const startX = lancer.x;
    runSteps(sim, 12);
    assert.equal(eventsOf(sim, 'cast').length, 0, '射程外不得空放技能');
    assert.equal(lancer.state.phase, 'idle');
    assert.equal(lancer.cooldown, 0, '射程外技能维持就绪');
    assert.equal(dummy.hp, 1000);
    assert.ok(lancer.x > startX + 10, '射程外应继续移动追近');
  }

  // 突刺未实际命中（目标闪开）：不凭空扣血，但收招后进入冷却
  {
    const { sim } = makeLabSim({
      seed: 314,
      fighterIds: ['lancer', 'dummy'],
      overrides: baseOverrides({
        characters: { lancer: { basicAttack: { damage: 0 } } }
      })
    });
    const [lancer, dummy] = sim.entities;
    freezeEntity(lancer);
    freezeEntity(dummy);
    lancer.x = 150;
    lancer.y = 320;
    lancer.facing = 0;
    dummy.x = 300;
    dummy.y = 320; // gap 102 -> 蓄力突刺
    lancer.cooldown = 0;
    sim.step();
    assert.equal(lancer.state.phase, 'windup');
    dummy.x = 620;
    dummy.y = 600;
    runSteps(sim, 80);
    assert.equal(eventsOf(sim, 'hit', { kind: 'lance' }).length, 0);
    assert.equal(dummy.hp, 1000, '技能未命中不得凭空扣血');
    assert.equal(lancer.state.phase, 'idle');
    assert.ok(lancer.cooldown > 1.0);
  }

  // 冲刺期间被控制：中断并保留场景边界与控制处理
  {
    const { sim } = makeLabSim({
      seed: 315,
      fighterIds: ['lancer', 'dummy'],
      overrides: baseOverrides({
        characters: { lancer: { basicAttack: { damage: 0 } } }
      })
    });
    const [lancer, dummy] = sim.entities;
    freezeEntity(lancer);
    freezeEntity(dummy);
    lancer.x = 150;
    lancer.y = 320;
    lancer.facing = 0;
    dummy.x = 330;
    dummy.y = 320;
    lancer.cooldown = 0;
    sim.step();
    stepUntil(sim, () => lancer.state.phase === 'thrust', 60, '进入突刺');
    sim.ctx.applyControl(dummy, lancer, {
      type: 'stun',
      label: '眩晕',
      duration: 0.5
    });
    sim.step();
    assert.equal(lancer.state.phase, 'idle', '突刺被控制打断');
    assert.ok(lancer.cooldown >= 0.45 && lancer.cooldown <= 0.5, '中断进入 cancelCooldown');
    assert.equal(sim.ctx.getStatuses(lancer, 'lancerDash').length, 0);
    assert.equal(lancer.x >= lancer.radius && lancer.x <= sim.width - lancer.radius, true);
  }
});

test('铁卫：生命 150、旋盾期间全伤害 25% 减免并与既有状态叠加、盾失效立即结束、拦截投射物', () => {
  assert.equal(DEFAULT_CONFIG.characters.guardian.maxHp, 150);
  assert.equal(DEFAULT_CONFIG.characters.guardian.skill.damageTakenMultiplier, 0.75);
  const { sim } = makeLabSim({
    seed: 321,
    fighterIds: ['guardian', 'dummy'],
    overrides: baseOverrides({
      characters: { guardian: { basicAttack: { damage: 0 } } }
    })
  });
  const [guardian, dummy] = sim.entities;
  freezeEntity(guardian);
  freezeEntity(dummy);
  guardian.x = 200;
  guardian.y = 320;
  dummy.x = 520;
  dummy.y = 320;
  assert.equal(guardian.maxHp, 150);
  assert.equal(guardian.hp, 150);
  guardian.cooldown = 0;
  sim.step();
  const shield = sim.fields.find((f) => f.kind === 'shield' && !f.dead);
  assert.ok(shield, '应展开护盾场');
  assert.equal(guardian.state.shieldActive, true);
  const shieldStatus = sim.ctx.getStatuses(guardian, 'guardianShield')[0];
  assert.ok(shieldStatus);
  assert.equal(shieldStatus.damageTakenMultiplier, 0.75);
  closeTo(assert, sim.statusManager.getDamageTakenMultiplier(guardian), 0.75, 1e-9);
  assert.match(getSkillHud(guardian).label, /减伤 25%/);

  // 真实伤害统一按 0.75 结算（普攻/技能/范围/DOT 都走 dealDamage）
  closeTo(assert, sim.ctx.dealDamage(dummy, guardian, 20, { kind: 'probe', attackType: 'basic' }), 15, 1e-9);
  closeTo(assert, guardian.hp, 135, 1e-9);
  closeTo(assert, sim.ctx.dealDamage(dummy, guardian, 12, { kind: 'probeAoe', attackType: 'skill' }), 9, 1e-9);
  closeTo(assert, guardian.hp, 126, 1e-9);
  // 持续伤害（每跳 8）在盾内同样减免为 6
  const dotStatus = sim.ctx.applyStatus(guardian, {
    type: 'probeDot',
    label: '持续伤害',
    sourceId: dummy.id,
    duration: 0.6,
    tickInterval: 0.5,
    ticksTotal: 1,
    onTick(tickCtx, _status, victim, source) {
      tickCtx.dealDamage(source, victim, 8, { kind: 'probeDot', attackType: 'skill' });
    }
  });
  assert.ok(dotStatus);
  const beforeDot = guardian.hp;
  runSteps(sim, 61);
  closeTo(assert, guardian.hp, beforeDot - 6, 1e-9, 'DOT 伤害同样受 25% 减免');
  assert.equal(guardian.state.shieldActive, true, 'DOT 结算期间护盾仍生效');

  // 与既有减伤状态相乘叠加：20 × 0.75 × 0.5 = 7.5
  const half = sim.ctx.applyStatus(guardian, {
    type: 'probeHalf',
    label: '额外减伤',
    sourceId: guardian.id,
    duration: 5,
    damageTakenMultiplier: 0.5
  });
  const beforeStack = guardian.hp;
  closeTo(assert, sim.ctx.dealDamage(dummy, guardian, 20, { kind: 'probe' }), 7.5, 1e-9);
  closeTo(assert, guardian.hp, beforeStack - 7.5, 1e-9);
  sim.statusManager.remove(guardian, half, 'test');

  // 盾面拦截敌方投射物：不造成伤害、不残留
  const hpBeforeBlock = guardian.hp;
  const shot = sim.ctx.spawnProjectile({
    kind: 'probeShot',
    sourceId: dummy.id,
    x: guardian.x - 120,
    y: guardian.y,
    vx: 420,
    vy: 0,
    speed: 420,
    hitRadius: 5,
    lifetime: 1,
    maxBounces: 0,
    damage: 30
  });
  assert.ok(shot);
  stepUntil(sim, () => eventsOf(sim, 'projectileBlock').length >= 1, 60, '护盾拦截');
  assert.equal(eventsOf(sim, 'projectileBlock')[0].fieldKind, 'shield');
  assert.equal(guardian.hp, hpBeforeBlock, '被拦截的投射物不造成伤害');

  // 盾失效：减伤立即结束（不能永久无敌），且与护盾场同步清理
  stepUntil(sim, () => guardian.state.shieldActive === false, 400, '护盾到期');
  assert.equal(sim.ctx.getStatuses(guardian, 'guardianShield').length, 0);
  assert.equal(sim.fields.some((f) => f.kind === 'shield' && !f.dead), false);
  closeTo(assert, sim.statusManager.getDamageTakenMultiplier(guardian), 1, 1e-9);
  const beforeAfter = guardian.hp;
  closeTo(assert, sim.ctx.dealDamage(dummy, guardian, 20, { kind: 'probe' }), 20, 1e-9);
  closeTo(assert, guardian.hp, beforeAfter - 20, 1e-9);
  assert.ok(guardian.cooldown > 0, '冷却中不会立刻重新开盾');
  sim.runToEnd();
  assert.equal(guardian.state.shieldActive, false);
  assert.equal(guardian.statuses.length, 0);
});

test('双刃舞者：敌人进入攻击范围才错时出刀；待机格挡每个飞行物仅一次 30% 判定且攻击时不享受', () => {
  const skill = DEFAULT_CONFIG.characters.blade_dancer.skill;
  assert.equal(skill.interceptChance, 0.3);
  assert.ok(skill.cooldown >= 0.9 && skill.cooldown <= 1.3);
  assert.ok(skill.damage >= 5 && skill.damage <= 7);

  // 主动出刀：表面间隙 30 ≤ 55 时两柄错时弧斩各命中一次，周期约 1.15s
  {
    // 本用例验证两轮各两次命中，关闭击退避免假人被推离弧斩范围
    const { sim } = makeLabSim({
      seed: 331,
      fighterIds: ['blade_dancer', 'dummy'],
      overrides: baseOverrides({
        characters: {
          blade_dancer: { basicAttack: { damage: 0 }, skill: { knockback: 0 } },
          dummy: { maxHp: 500 }
        }
      })
    });
    const [dancer, dummy] = sim.entities;
    freezeEntity(dancer);
    freezeEntity(dummy);
    dancer.x = 200;
    dancer.y = 320;
    dancer.facing = 0;
    dummy.x = 200 + 23 + 24 + 30; // gap = 30
    dummy.y = 320;
    dancer.cooldown = 0;
    sim.step();
    assert.equal(dancer.state.phase, 'attack');
    assert.equal(eventsOf(sim, 'cast', { phase: 'slash' }).length, 1);
    runSteps(sim, 90);
    const hits = eventsOf(sim, 'hit', { kind: 'blade', targetId: dummy.id });
    assert.equal(hits.length, 2, '两柄刀刃各命中一次');
    assert.deepEqual(hits.map((e) => e.bladeIndex).sort(), [0, 1]);
    assert.ok(hits.every((e) => e.attackType === 'skill' && e.amount === 5));
    assert.equal(dummy.hp, 500 - 10);
    assert.equal(dancer.state.phase, 'idle');
    assert.ok(dancer.cooldown > 0 && dancer.cooldown <= 1.3);
    // 下一轮在约 1.3 秒后（冷却从本轮开始计时）
    stepUntil(sim, () => eventsOf(sim, 'cast', { phase: 'slash' }).length === 2, 260, '第二轮弧斩');
    const casts = eventsOf(sim, 'cast', { phase: 'slash' });
    closeTo(assert, casts[1].time - casts[0].time, 1.3, DT * 2, '出刀周期约 1.3 秒');
    // 即使目标一直在范围内，同一刃同一轮对同一目标仍只造成一次伤害
    runSteps(sim, 120);
    const secondRoundHits = eventsOf(sim, 'hit', { kind: 'blade', targetId: dummy.id });
    assert.equal(secondRoundHits.length, 4);
  }

  // 攻击范围外不空放
  {
    const { sim } = makeLabSim({
      seed: 332,
      fighterIds: ['blade_dancer', 'dummy'],
      overrides: baseOverrides({
        characters: { blade_dancer: { basicAttack: { damage: 0 } } }
      })
    });
    const [dancer, dummy] = sim.entities;
    freezeEntity(dancer);
    freezeEntity(dummy);
    dancer.x = 200;
    dancer.y = 320;
    dummy.x = 200 + 23 + 24 + 58; // gap 58 > 55
    dummy.y = 320;
    runSteps(sim, 90);
    assert.equal(eventsOf(sim, 'cast').length, 0, '范围外不主动出刀');
    assert.equal(eventsOf(sim, 'hit', { kind: 'blade' }).length, 0);
    assert.equal(dummy.hp, 1000);
    assert.equal(getSkillHud(dancer).label.includes('格挡'), true, '待机 HUD 显示格挡');
  }

  // 待机格挡：每个飞行物进入护体范围只随机一次，拦截率约 30%，成功立即销毁
  {
    const { sim } = makeLabSim({
      seed: 20261222,
      fighterIds: ['blade_dancer', 'dummy'],
      overrides: baseOverrides({
        simulation: { maxMatchTime: 240 },
        characters: {
          blade_dancer: {
            maxHp: 100000,
            basicAttack: { damage: 0 },
            skill: { interceptChance: 0.3, guardRadius: 40 }
          },
          dummy: { maxHp: 100000, basicAttack: { damage: 0, cooldown: 99 } }
        }
      })
    });
    const [dancer, dummy] = sim.entities;
    freezeEntity(dancer);
    freezeEntity(dummy);
    dancer.x = 320;
    dancer.y = 320;
    dummy.x = 600;
    dummy.y = 600; // 远离武器范围，保持待机防御
    sim.step(); // 生成护体场
    assert.ok(sim.fields.some((f) => f.kind === 'bladeGuard' && !f.dead));
    const total = 360;
    let blocked = 0;
    for (let i = 0; i < total; i += 1) {
      const drawsBefore = sim.rng.draws;
      const projectile = sim.ctx.spawnProjectile({
        kind: 'guardProbe',
        sourceId: dummy.id,
        x: dancer.x - 200,
        y: dancer.y,
        vx: 800,
        vy: 0,
        speed: 800,
        hitRadius: 4,
        lifetime: 1.2,
        maxBounces: 0,
        damage: 1,
        data: {}
      });
      let steps = 0;
      while (!projectile.dead && steps < 80) {
        sim.step();
        steps += 1;
      }
      assert.equal(projectile.dead, true);
      assert.equal(sim.rng.draws - drawsBefore, 1, '每个进入护体范围的飞行物只应抽样一次');
      assert.deepEqual(projectile.data.guardRolledBy, [dancer.id]);
      assert.ok(projectile.data.guardLastRoll >= 0 && projectile.data.guardLastRoll < 1);
      const blockEvents = eventsOf(sim, 'projectileBlock', { sourceId: dummy.id });
      const blockedThis = blockEvents.some((e) => e.projectileId === projectile.id);
      if (blockedThis) {
        blocked += 1;
        assert.equal(blockEvents.find((e) => e.projectileId === projectile.id).fieldKind, 'bladeGuard');
        assert.equal(projectile.data.guardBlockedBy, dancer.id);
      }
    }
    const rate = blocked / total;
    assert.ok(rate > 0.22 && rate < 0.38, `拦截率应约 30%，实际 ${(rate * 100).toFixed(1)}%`);
    // 防御失败但命中本体的飞行物各造成 1 点伤害；成功拦截的立即销毁不造成伤害
    assert.equal(dancer.hp, 100000 - (total - blocked), '成功拦截立即销毁，失败才命中受伤');

    // 非敌对（自身）飞行物不参与概率判定、不消耗 RNG
    const drawsBeforeOwn = sim.rng.draws;
    const own = sim.ctx.spawnProjectile({
      kind: 'ownProbe',
      sourceId: dancer.id,
      x: dancer.x - 150,
      y: dancer.y,
      vx: 800,
      vy: 0,
      speed: 800,
      hitRadius: 4,
      lifetime: 0.6,
      maxBounces: 0,
      damage: 1,
      data: {}
    });
    let ownSteps = 0;
    while (!own.dead && ownSteps < 80) {
      sim.step();
      ownSteps += 1;
    }
    assert.equal(sim.rng.draws, drawsBeforeOwn, '非敌对飞行物不得参与格挡抽样');
    assert.equal(own.data.guardRolledBy, undefined);
  }

  // 攻击时不享受待机格挡：飞行物穿过且不抽样
  {
    const { sim } = makeLabSim({
      seed: 333,
      fighterIds: ['blade_dancer', 'dummy'],
      overrides: baseOverrides({
        characters: {
          blade_dancer: { maxHp: 1000, basicAttack: { damage: 0 }, skill: { damage: 0 } },
          dummy: { maxHp: 1000, basicAttack: { damage: 0, cooldown: 99 } }
        }
      })
    });
    const [dancer, dummy] = sim.entities;
    freezeEntity(dancer);
    freezeEntity(dummy);
    dancer.x = 200;
    dancer.y = 320;
    dancer.facing = 0;
    dummy.x = 200 + 23 + 24 + 30; // gap 30 触发攻击
    dummy.y = 320;
    dancer.cooldown = 0;
    sim.step();
    assert.equal(dancer.state.phase, 'attack');
    const drawsBefore = sim.rng.draws;
    const projectile = sim.ctx.spawnProjectile({
      kind: 'attackProbe',
      sourceId: dummy.id,
      x: dancer.x - 120,
      y: dancer.y,
      vx: 800,
      vy: 0,
      speed: 800,
      hitRadius: 4,
      lifetime: 1,
      maxBounces: 0,
      damage: 5,
      data: {}
    });
    let steps = 0;
    while (!projectile.dead && steps < 40) {
      sim.step();
      steps += 1;
    }
    assert.equal(sim.rng.draws, drawsBefore, '攻击期间不进行格挡抽样');
    assert.equal(eventsOf(sim, 'projectileBlock').length, 0, '攻击时不享受格挡');
    assert.equal(projectile.data.guardRolledBy, undefined);
    assert.ok(dancer.hp <= 1000 - 5, '攻击中飞行物正常命中');
  }
});

test('爆破手：快速连环小爆弹爆炸与 basic 统计；黏着炸弹跟随目标、延时爆炸、目标消失安全引爆', () => {
  const demo = DEFAULT_CONFIG.characters.demolitionist;
  assert.ok(demo.basicAttack.cooldown >= 0.45 && demo.basicAttack.cooldown <= 0.6);
  assert.ok(demo.basicAttack.impactRadius >= 24 && demo.basicAttack.impactRadius <= 32);
  assert.ok(demo.basicAttack.damage >= 2 && demo.basicAttack.damage <= 3);
  assert.ok(demo.skill.fuse >= 0.6 && demo.skill.fuse <= 0.8);
  assert.ok(demo.skill.blastRadius >= 65 && demo.skill.blastRadius <= 85);
  assert.ok(demo.skill.blastDamage >= 13 && demo.skill.blastDamage <= 18);

  // 普攻：小爆弹命中主球并小范围爆炸，一次爆炸对每个敌对对象只扣一次，己方召唤物不受伤
  {
    const { sim } = makeLabSim({
      seed: 341,
      fighterIds: ['demolitionist', 'dummy'],
      overrides: baseOverrides({
        characters: {
          demolitionist: { skill: { cooldown: 999, initialCooldown: 999 } }
        }
      })
    });
    const [demoUnit, dummy] = sim.entities;
    freezeEntity(demoUnit);
    freezeEntity(dummy);
    demoUnit.x = 150;
    demoUnit.y = 320;
    dummy.x = 420;
    dummy.y = 320;
    const enemySummon = sim.ctx.spawnField({
      kind: 'probeSummon',
      sourceId: dummy.id,
      x: 402,
      y: 348,
      radius: 10,
      maxHp: 20,
      hp: 20,
      lifetime: 10
    });
    const ownSummon = sim.ctx.spawnField({
      kind: 'probeSummon',
      sourceId: demoUnit.id,
      x: 402,
      y: 348,
      radius: 10,
      maxHp: 20,
      hp: 20,
      lifetime: 10
    });
    demoUnit.basicCooldown = 0;
    sim.step();
    const shot = eventsOf(sim, 'basicShot')[0];
    assert.ok(shot);
    assert.equal(shot.attackType, 'basic');
    assert.equal(shot.kind, 'basic');
    stepUntil(sim, () => eventsOf(sim, 'basicExplosion').length >= 1, 160, '小爆弹爆炸');
    const boom = eventsOf(sim, 'basicExplosion')[0];
    assert.equal(boom.radius, demo.basicAttack.impactRadius);
    assert.equal(boom.attackType, 'basic');
    closeTo(assert, dummy.hp, 1000 - 2.5, 1e-9);
    closeTo(assert, enemySummon.hp, 20 - 2.5, 1e-9, '范围内敌对召唤物受伤且仅一次');
    assert.equal(ownSummon.hp, 20, '己方召唤物不受伤害');
    const hits = eventsOf(sim, 'hit', { kind: 'basic', sourceId: demoUnit.id });
    assert.equal(hits.length, 2, '主球与范围内敌方召唤物各一次命中');
    assert.ok(hits.every((e) => e.attackType === 'basic' && e.skillId === null));
    assert.equal(hits.filter((e) => e.targetId === dummy.id).length, 1, '同一敌对对象只扣一次血');
    assert.equal(demoUnit.stats.basicAttacks, 1);
    assert.equal(demoUnit.stats.basicHits, 2);
    closeTo(assert, demoUnit.stats.basicDamage, 5, 1e-9);
    // 快速连发节奏约 0.52s
    runSteps(sim, 130);
    const shots = eventsOf(sim, 'basicShot').map((e) => e.time);
    assert.ok(shots.length >= 3, '应快速连续投出小爆弹');
    closeTo(assert, shots[1] - shots[0], demo.basicAttack.cooldown, DT * 2, '小爆弹冷却 0.52 秒');
  }

  // 普攻被护盾拦截：按既有规则清除，不绕过拦截造成伤害、不爆炸
  {
    const { sim } = makeLabSim({
      seed: 342,
      fighterIds: ['demolitionist', 'guardian'],
      overrides: baseOverrides({
        characters: {
          demolitionist: { skill: { cooldown: 999, initialCooldown: 999 } },
          guardian: { basicAttack: { damage: 0, cooldown: 99 } }
        }
      })
    });
    const [demoUnit, guardian] = sim.entities;
    freezeEntity(demoUnit);
    freezeEntity(guardian);
    demoUnit.x = 150;
    demoUnit.y = 320;
    guardian.x = 420;
    guardian.y = 320;
    guardian.cooldown = 0;
    demoUnit.basicCooldown = 0;
    sim.step();
    stepUntil(sim, () => eventsOf(sim, 'projectileBlock').length >= 1, 160, '护盾拦截小爆弹');
    assert.equal(eventsOf(sim, 'projectileBlock')[0].kind, 'basic');
    assert.equal(guardian.hp, guardian.maxHp, '被拦截不得绕过护盾造成伤害');
    assert.equal(eventsOf(sim, 'hit', { kind: 'basic' }).length, 0);
    assert.equal(eventsOf(sim, 'basicExplosion').length, 0);
    assert.equal(demoUnit.stats.basicHits, 0);
  }

  // 技能：黏土炸弹命中后黏着并跟随目标移动，0.7 秒后范围爆炸 15，对同一对象仅一次
  {
    const { sim } = makeLabSim({
      seed: 343,
      fighterIds: ['demolitionist', 'dummy'],
      overrides: baseOverrides({
        characters: {
          demolitionist: { basicAttack: { damage: 0 }, skill: { cooldown: 999, initialCooldown: 0 } }
        }
      })
    });
    const [demoUnit, dummy] = sim.entities;
    freezeEntity(demoUnit);
    freezeEntity(dummy);
    demoUnit.x = 150;
    demoUnit.y = 320;
    dummy.x = 300;
    dummy.y = 320;
    sim.step();
    assert.equal(eventsOf(sim, 'cast', { phase: 'throw' }).length, 1);
    stepUntil(sim, () => eventsOf(sim, 'bombStick').length >= 1, 160, '黏着炸弹命中');
    const stick = eventsOf(sim, 'bombStick')[0];
    assert.equal(stick.targetId, dummy.id);
    const bomb = sim.fields.find((f) => f.kind === 'stickyBomb' && !f.dead);
    assert.ok(bomb);
    assert.equal(bomb.data.targetId, dummy.id);
    // 目标在引信期间移动，炸弹必须跟随
    for (let i = 0; i < 24; i += 1) {
      dummy.x = 300 + (i + 1) * 2;
      dummy.y = 320 + (i + 1) * 1;
      sim.step();
      if (!bomb.dead) {
        assert.equal(bomb.x, dummy.x, '黏着炸弹应随目标移动');
        assert.equal(bomb.y, dummy.y, '黏着炸弹应随目标移动');
      }
    }
    dummy.x = 360;
    dummy.y = 340;
    const enemySummon = sim.ctx.spawnField({
      kind: 'probeSummon',
      sourceId: dummy.id,
      x: 380,
      y: 350,
      radius: 10,
      maxHp: 30,
      hp: 30,
      lifetime: 10
    });
    const ownSummon = sim.ctx.spawnField({
      kind: 'probeSummon',
      sourceId: demoUnit.id,
      x: 380,
      y: 350,
      radius: 10,
      maxHp: 30,
      hp: 30,
      lifetime: 10
    });
    stepUntil(sim, () => eventsOf(sim, 'explosion', { kind: 'bomb' }).length >= 1, 200, '黏着炸弹引爆');
    const explosion = eventsOf(sim, 'explosion', { kind: 'bomb' })[0];
    closeTo(assert, explosion.time - stick.time, 0.7, DT * 2, '延时约 0.7 秒爆炸');
    closeTo(assert, explosion.x, 360, 1e-6);
    closeTo(assert, explosion.y, 340, 1e-6);
    assert.equal(explosion.radius, 78);
    closeTo(assert, dummy.hp, 1000 - 15, 1e-9);
    closeTo(assert, enemySummon.hp, 30 - 15, 1e-9);
    assert.equal(ownSummon.hp, 30, '同阵营/自身不受伤');
    assert.equal(demoUnit.hp, demoUnit.maxHp);
    const bombHits = eventsOf(sim, 'hit', { kind: 'bomb', targetId: dummy.id });
    assert.equal(bombHits.length, 1, '同一炸弹同一对象只伤害一次');
    assert.equal(bombHits[0].attackType, 'skill');
    assert.equal(sim.fields.some((f) => f.kind === 'stickyBomb' && !f.dead), false);
  }

  // 附着对象在引爆前消失：按最后位置引爆，不访问失效实体
  {
    const { sim } = makeLabSim({
      seed: 344,
      fighterIds: ['demolitionist', 'dummy'],
      overrides: baseOverrides({
        characters: {
          demolitionist: { basicAttack: { damage: 0 }, skill: { cooldown: 999, initialCooldown: 0 } }
        }
      })
    });
    const [demoUnit, dummy] = sim.entities;
    freezeEntity(demoUnit);
    freezeEntity(dummy);
    demoUnit.x = 150;
    demoUnit.y = 320;
    dummy.x = 600;
    dummy.y = 320;
    const summon = sim.ctx.spawnField({
      kind: 'probeSummon',
      sourceId: dummy.id,
      x: 300,
      y: 320,
      radius: 12,
      maxHp: 50,
      hp: 50,
      lifetime: 10
    });
    sim.step();
    stepUntil(sim, () => eventsOf(sim, 'bombStick').length >= 1, 160, '黏着到敌方召唤物');
    assert.equal(eventsOf(sim, 'bombStick')[0].targetId, summon.id);
    const bomb = sim.fields.find((f) => f.kind === 'stickyBomb' && !f.dead);
    assert.ok(bomb);
    const lastX = bomb.x;
    const lastY = bomb.y;
    sim.ctx.removeField(summon, 'test');
    sim.step();
    assert.equal(bomb.data.targetId, null, '附着对象失效后停止追踪');
    stepUntil(sim, () => eventsOf(sim, 'explosion', { kind: 'bomb' }).length >= 1, 160, '失效后原地引爆');
    const explosion = eventsOf(sim, 'explosion', { kind: 'bomb' })[0];
    closeTo(assert, explosion.x, lastX, 1e-6);
    closeTo(assert, explosion.y, lastY, 1e-6);
    assert.equal(dummy.hp, 1000, '远处目标不受爆炸伤害');
    assert.equal(sim.fields.some((f) => f.kind === 'stickyBomb' && !f.dead), false);
  }
});

test('雷术师：真实雷弹普攻；冷却就绪受伤触发闪电瞬移、消耗冷却、致命/受控安全且不取消弹道', () => {
  const skill = DEFAULT_CONFIG.characters.stormcaller.skill;
  assert.ok(skill.cooldown >= 2.2 && skill.cooldown <= 2.8);
  assert.ok(skill.blinkDistance >= 140 && skill.blinkDistance <= 180);
  const basic = DEFAULT_CONFIG.characters.stormcaller.basicAttack;
  assert.ok(basic.damage >= 4 && basic.damage <= 5);
  assert.ok(basic.cooldown >= 0.75 && basic.cooldown <= 0.95);
  assert.ok(basic.speed >= 450 && basic.speed <= 520);
  assert.equal(basic.range, 480);

  // 雷弹普攻为真实投射物，命中才结算 5 点 basic 伤害
  {
    const { sim } = makeLabSim({
      seed: 351,
      fighterIds: ['stormcaller', 'dummy'],
      overrides: baseOverrides({
        characters: {
          stormcaller: { skill: { cooldown: 999, initialCooldown: 999 } }
        }
      })
    });
    const [storm, dummy] = sim.entities;
    freezeEntity(storm);
    freezeEntity(dummy);
    storm.x = 150;
    storm.y = 320;
    dummy.x = 450;
    dummy.y = 320;
    storm.basicCooldown = 0;
    sim.step();
    const shot = eventsOf(sim, 'basicShot')[0];
    assert.equal(shot.visual, 'lightning');
    assert.equal(shot.attackType, 'basic');
    const projectile = sim.projectiles.find((p) => p.kind === 'basic');
    assert.ok(projectile);
    closeTo(assert, projectile.speed, basic.speed, 1e-9);
    assert.equal(dummy.hp, 1000, '发射当步不造成伤害，必须真实弹道命中');
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'basic' }).length === 1, 200, '雷弹命中');
    assert.equal(dummy.hp, 1000 - 5);
    assert.equal(eventsOf(sim, 'hit', { kind: 'basic' })[0].attackType, 'basic');
    assert.equal(storm.stats.basicDamage, 5);
  }

  // 受伤触发闪电瞬移；冷却中不再触发；已有弹道照常运动
  {
    const { sim } = makeLabSim({
      seed: 352,
      fighterIds: ['stormcaller', 'dummy'],
      overrides: baseOverrides({
        characters: {
          stormcaller: { basicAttack: { damage: 0 } }
        }
      })
    });
    const [storm, dummy] = sim.entities;
    freezeEntity(storm);
    freezeEntity(dummy);
    storm.x = 250;
    storm.y = 320;
    storm.facing = 0;
    dummy.x = 450;
    dummy.y = 320;
    storm.cooldown = 0;
    const flying = sim.ctx.spawnProjectile({
      kind: 'stillFlying',
      sourceId: dummy.id,
      x: 600,
      y: 100,
      vx: -60,
      vy: 0,
      speed: 60,
      hitRadius: 4,
      lifetime: 5,
      maxBounces: 0,
      damage: 0
    });
    const flyingStartX = flying.x;
    sim.step();
    assert.equal(storm.cooldown, 0);
    const hpBefore = storm.hp;
    const dealt = sim.ctx.dealDamage(dummy, storm, 10, { kind: 'probe', attackType: 'skill' });
    assert.equal(dealt, 10, '先承受本次伤害');
    assert.equal(storm.hp, hpBefore - 10);
    assert.equal(storm.state.blinks, 1);
    const blink = eventsOf(sim, 'lightningBlink')[0];
    assert.ok(blink);
    closeTo(assert, blink.distance, skill.blinkDistance, 1e-6);
    closeTo(assert, blink.fromX, 250, 1e-9);
    closeTo(assert, blink.fromY, 320, 1e-9);
    closeTo(assert, blink.x, 250 - skill.blinkDistance, 1e-6, '应向远离攻击者方向瞬移');
    closeTo(assert, storm.x, 250 - skill.blinkDistance, 1e-6);
    closeTo(assert, storm.cooldown, skill.cooldown, 1e-9, '瞬移消耗独立技能冷却');
    assert.ok(storm.state.afterimage && storm.state.afterimage.x === 250);
    assert.equal(eventsOf(sim, 'cast', { phase: 'blink' }).length, 1);
    assert.equal(getSkillHud(storm).state, 'cooldown');
    // 冷却期间再次受伤不触发
    sim.ctx.dealDamage(dummy, storm, 10, { kind: 'probe', attackType: 'skill' });
    assert.equal(storm.state.blinks, 1);
    assert.equal(storm.hp, hpBefore - 20);
    // 已有弹道继续正常移动，不受瞬移影响
    assert.equal(flying.dead, false);
    runSteps(sim, 10);
    assert.equal(flying.dead, false);
    assert.ok(flying.x < flyingStartX - 4, '已有弹道应继续正常移动');
    // 冷却归零后可再次触发；残影按时清理
    storm.cooldown = 0;
    const beforeSecond = storm.x;
    sim.ctx.dealDamage(dummy, storm, 10, { kind: 'probe', attackType: 'skill' });
    assert.equal(storm.state.blinks, 2);
    assert.ok(Math.abs(storm.x - beforeSecond) > 1, '冷却就绪后可再次瞬移');
    runSteps(sim, 80);
    assert.equal(storm.state.afterimage, null, '残影短暂后消失');
  }

  // 墙角合法落点 + 无攻击者安全方向 + 致命一击不可被取消 + 抓取状态不损坏
  {
    const { sim } = makeLabSim({
      seed: 353,
      fighterIds: ['stormcaller', 'dummy'],
      overrides: baseOverrides({
        characters: { stormcaller: { basicAttack: { damage: 0 } } }
      })
    });
    const [storm, dummy] = sim.entities;
    freezeEntity(storm);
    freezeEntity(dummy);
    storm.x = 30;
    storm.y = 30;
    dummy.x = 110;
    dummy.y = 110;
    storm.cooldown = 0;
    sim.ctx.dealDamage(dummy, storm, 5, { kind: 'probe' });
    const cornerBlink = eventsOf(sim, 'lightningBlink')[0];
    assert.ok(cornerBlink);
    assert.ok(storm.x >= storm.radius - 1e-6 && storm.x <= sim.width - storm.radius + 1e-6, '墙角落点应在场地内');
    assert.ok(storm.y >= storm.radius - 1e-6 && storm.y <= sim.height - storm.radius + 1e-6);
    assert.ok(cornerBlink.distance >= 140, `合法落点瞬移距离应约 160，实际 ${cornerBlink.distance}`);
    assert.ok(Math.hypot(storm.x - dummy.x, storm.y - dummy.y) >= storm.radius + dummy.radius - 1e-6, '落点不与攻击者重叠');

    // 攻击者不存在（环境伤害）：取远离最近对手的安全方向
    storm.cooldown = 0;
    storm.x = 320;
    storm.y = 320;
    dummy.x = 500;
    dummy.y = 320;
    sim.ctx.dealDamage(null, storm, 5, { kind: 'env' });
    assert.equal(storm.state.blinks, 2);
    assert.ok(storm.x < 320, '无攻击者时应向远离最近对手的安全方向瞬移');

    // 抓取/控制期间保持既有控制关系，不瞬移
    storm.cooldown = 0;
    storm.x = 300;
    storm.y = 320;
    dummy.x = 460;
    dummy.y = 320;
    const grab = sim.ctx.applyControl(dummy, storm, {
      type: 'grab',
      label: '抓取',
      duration: 2,
      pinsSource: true
    });
    assert.ok(grab);
    const xBeforeGrab = storm.x;
    sim.ctx.dealDamage(dummy, storm, 5, { kind: 'probe' });
    assert.equal(storm.state.blinks, 2, '受控/被抓取时不瞬移、不破坏控制关系');
    assert.equal(storm.x, xBeforeGrab);
    assert.equal(sim.ctx.isPinned(storm), true);
    assert.ok(storm.statuses.some((s) => s.type === 'grab' && !s.removed));
    assert.equal(storm.cooldown, 0, '未实际瞬移不消耗冷却');
    sim.statusManager.remove(storm, grab, 'test');
  }

  // 致命一击：先死亡，不触发事后瞬移
  {
    const { sim } = makeLabSim({
      seed: 354,
      fighterIds: ['stormcaller', 'dummy'],
      overrides: baseOverrides({
        characters: { stormcaller: { basicAttack: { damage: 0 } } }
      })
    });
    const [storm, dummy] = sim.entities;
    freezeEntity(storm);
    freezeEntity(dummy);
    storm.x = 250;
    storm.y = 320;
    dummy.x = 450;
    dummy.y = 320;
    storm.hp = 5;
    storm.cooldown = 0;
    const dealt = sim.ctx.dealDamage(dummy, storm, 50, { kind: 'probe' });
    assert.equal(dealt, 5);
    assert.equal(storm.alive, false);
    assert.equal(storm.hp, 0);
    assert.equal(storm.state.blinks, 0, '致命伤害不得触发瞬移');
    assert.equal(storm.x, 250, '死亡位置不被改写');
    assert.equal(eventsOf(sim, 'lightningBlink').length, 0);
    sim.step();
    assert.equal(sim.finished, true);
    assert.equal(sim.result.reason, 'knockout');
    assert.equal(sim.result.winnerId, dummy.id);
  }
});

test('工程师：三塔权重 50/25/25 由 seeded RNG 抽取、共享上限、医疗塔与陷阱塔真实效果', () => {
  const skill = DEFAULT_CONFIG.characters.engineer.skill;
  assert.equal(skill.maxTowers, 3);
  assert.deepEqual(skill.towerWeights, { shoot: 0.5, heal: 0.25, trap: 0.25 });
  assert.ok(skill.heal.range >= 130 && skill.heal.range <= 180);
  assert.ok(skill.heal.interval >= 0.8 && skill.heal.interval <= 1.0);
  assert.ok(skill.heal.amount >= 3 && skill.heal.amount <= 4);
  assert.ok(skill.trap.triggerRoot >= 0.5 && skill.trap.triggerRoot <= 0.7);

  // 权重分布、共享上限、真实 RNG 消耗、可复现
  const runDistribution = (seed) => {
    const { sim } = makeLabSim({
      seed,
      fighterIds: ['engineer', 'dummy'],
      overrides: baseOverrides({
        characters: {
          engineer: {
            basicAttack: { damage: 0 },
            skill: {
              cooldown: 0.05,
              initialCooldown: 0,
              maxTowers: 3,
              towerLifetime: 0.25
            }
          }
        }
      })
    });
    const [engineer, dummyUnit] = sim.entities;
    freezeEntity(engineer);
    freezeEntity(dummyUnit);
    engineer.x = 150;
    engineer.y = 320;
    const drawsBefore = sim.rng.draws;
    let maxActive = 0;
    runSteps(sim, 1400);
    // 逐帧重跑以检查共享上限
    const { sim: sim2 } = makeLabSim({
      seed,
      fighterIds: ['engineer', 'dummy'],
      overrides: baseOverrides({
        characters: {
          engineer: {
            basicAttack: { damage: 0 },
            skill: { cooldown: 0.05, initialCooldown: 0, maxTowers: 3, towerLifetime: 0.25 }
          }
        }
      })
    });
    freezeEntity(sim2.entities[0]);
    freezeEntity(sim2.entities[1]);
    sim2.entities[0].x = 150;
    sim2.entities[0].y = 320;
    for (let i = 0; i < 1400 && !sim2.finished; i += 1) {
      sim2.step();
      const active = sim2.fields.filter((f) => !f.dead && f.kind === 'tower' && f.sourceId === sim2.entities[0].id).length;
      maxActive = Math.max(maxActive, active);
      assert.ok(active <= 3, '三种塔共享活跃数量上限 3');
    }
    const counts = { shoot: 0, heal: 0, trap: 0 };
    // 从部署 cast 事件统计塔类型
    const casts = eventsOf(sim, 'cast').filter((e) => e.phase === 'deploy');
    for (const castEvent of casts) counts[castEvent.towerType] += 1;
    return {
      total: casts.length,
      counts,
      maxActive,
      draws: sim.rng.draws - drawsBefore,
      sequence: casts.map((e) => e.towerType)
    };
  };
  const a = runDistribution(20261222);
  const b = runDistribution(20261222);
  assert.deepEqual(a.sequence, b.sequence, '同种子部署序列可复现');
  assert.ok(a.total >= 80, `应产生足够样本，实际 ${a.total}`);
  assert.equal(a.maxActive, 3, '应达到共享上限 3 且从不超过');
  assert.equal(a.draws, a.total, '每次部署恰好消耗一次 seeded RNG（不依赖 Math.random）');
  const share = {
    shoot: a.counts.shoot / a.total,
    heal: a.counts.heal / a.total,
    trap: a.counts.trap / a.total
  };
  assert.ok(Math.abs(share.shoot - 0.5) < 0.12, `射击塔占比应约 50%，实际 ${(share.shoot * 100).toFixed(1)}%`);
  assert.ok(Math.abs(share.heal - 0.25) < 0.1, `医疗塔占比应约 25%，实际 ${(share.heal * 100).toFixed(1)}%`);
  assert.ok(Math.abs(share.trap - 0.25) < 0.1, `陷阱塔占比应约 25%，实际 ${(share.trap * 100).toFixed(1)}%`);

  // 射击塔：沿用自动炮塔机制
  {
    const { sim } = makeLabSim({
      seed: 361,
      fighterIds: ['engineer', 'dummy'],
      overrides: baseOverrides({
        characters: {
          engineer: {
            basicAttack: { damage: 0 },
            skill: {
              cooldown: 999,
              initialCooldown: 0,
              maxTowers: 1,
              towerLifetime: 6.5,
              towerWeights: { shoot: 1, heal: 0, trap: 0 },
              shoot: { fireInterval: 0.2, fireRange: 400, projectileSpeed: 700, damage: 1 }
            }
          }
        }
      })
    });
    const [engineer, dummy] = sim.entities;
    freezeEntity(engineer);
    freezeEntity(dummy);
    engineer.x = 150;
    engineer.y = 320;
    dummy.x = 360;
    dummy.y = 320;
    sim.step();
    const tower = sim.fields.find((f) => f.kind === 'tower' && !f.dead);
    assert.equal(tower.data.towerType, 'shoot');
    runSteps(sim, 220);
    assert.ok(eventsOf(sim, 'turretFire').length > 0);
    const hits = eventsOf(sim, 'hit', { kind: 'turret' });
    assert.ok(hits.length > 0);
    assert.equal(hits[0].attackType, 'skill');
    assert.equal(dummy.hp < 1000, true);
  }

  // 医疗塔：范围内仅在受伤时治疗 4，间隔约 0.85s，不超过最大生命
  {
    const { sim } = makeLabSim({
      seed: 362,
      fighterIds: ['engineer', 'dummy'],
      overrides: baseOverrides({
        characters: {
          engineer: {
            maxHp: 94,
            basicAttack: { damage: 0 },
            skill: {
              cooldown: 999,
              initialCooldown: 0,
              maxTowers: 1,
              towerLifetime: 8,
              towerWeights: { shoot: 0, heal: 1, trap: 0 },
              heal: { amount: 4, interval: 0.85, range: 150, initialDelay: 0.25 }
            }
          }
        }
      })
    });
    const [engineer, dummy] = sim.entities;
    freezeEntity(engineer);
    freezeEntity(dummy);
    engineer.x = 150;
    engineer.y = 320;
    dummy.x = 600;
    dummy.y = 600;
    sim.step();
    const tower = sim.fields.find((f) => f.kind === 'tower' && !f.dead);
    assert.equal(tower.data.towerType, 'heal');
    // 满血时不结算治疗（即使时间已过 interval）
    runSteps(sim, 180);
    assert.equal(eventsOf(sim, 'heal').length, 0, '满血时不得产生治疗结算');
    // 受伤但超出医疗范围：不治疗
    engineer.hp = 50;
    engineer.x = 320;
    engineer.y = 320;
    assert.ok(Math.hypot(engineer.x - tower.x, engineer.y - tower.y) > 150);
    runSteps(sim, 140);
    assert.equal(engineer.hp, 50, '超出作用范围不治疗');
    assert.equal(eventsOf(sim, 'heal').length, 0);
    // 回到范围内：只治疗到最大值
    engineer.x = 151;
    engineer.y = 320;
    stepUntil(sim, () => eventsOf(sim, 'heal').length >= 1, 120, '医疗塔治疗');
    assert.equal(engineer.hp, 54);
    const firstHeal = eventsOf(sim, 'heal')[0];
    assert.equal(firstHeal.amount, 4);
    assert.equal(firstHeal.attackType, 'skill');
    assert.ok(eventsOf(sim, 'healPulse').length >= 1, '应产生治疗脉冲动画事件');
    stepUntil(sim, () => eventsOf(sim, 'heal').length >= 2, 200, '第二次治疗');
    const heals = eventsOf(sim, 'heal');
    closeTo(assert, heals[1].time - heals[0].time, 0.85, DT * 2, '治疗间隔约 0.85 秒');
    assert.equal(engineer.hp, 58);
    // 接近满血：只恢复到最大生命，不越界
    engineer.hp = 92;
    stepUntil(sim, () => eventsOf(sim, 'heal').length >= 3, 200, '第三次治疗封顶');
    assert.equal(engineer.hp, 94);
    assert.equal(eventsOf(sim, 'heal').at(-1).amount, 2, '只恢复实际需要的 2 点');
    const healCount = eventsOf(sim, 'heal').length;
    runSteps(sim, 160);
    assert.equal(eventsOf(sim, 'heal').length, healCount, '满血后不再结算治疗');
  }

  // 陷阱塔：在敌人路径布置可见陷阱、触发定身 0.6s 并消耗、免疫防止永久控制、数量与冷却上限
  {
    const { sim } = makeLabSim({
      seed: 363,
      fighterIds: ['engineer', 'dummy'],
      overrides: baseOverrides({
        characters: {
          engineer: {
            basicAttack: { damage: 0 },
            skill: {
              cooldown: 999,
              initialCooldown: 0,
              maxTowers: 1,
              towerLifetime: 12,
              towerWeights: { shoot: 0, heal: 0, trap: 1 },
              trap: {
                layInterval: 0.4,
                initialDelay: 0.1,
                maxTraps: 2,
                trapRadius: 20,
                lifetime: 4,
                triggerRoot: 0.6,
                rootImmunity: 1.8,
                triggerCooldown: 0.5,
                leadTime: 0.35
              }
            }
          }
        }
      })
    });
    const [engineer, dummy] = sim.entities;
    freezeEntity(engineer);
    freezeEntity(dummy);
    engineer.x = 150;
    engineer.y = 320;
    dummy.x = 420;
    dummy.y = 320;
    let maxTrapsSeen = 0;
    let rootWindow = 0;
    let longestRoot = 0;
    const triggerTimes = [];
    const triggeredIds = new Set();
    for (let i = 0; i < 900 && !sim.finished; i += 1) {
      const hadRoot = sim.ctx.getStatuses(dummy, 'trapRoot').length > 0;
      let rootX = dummy.x;
      if (hadRoot) {
        dummy.vx = 300;
        dummy.vy = 0;
        rootX = dummy.x;
      }
      sim.step();
      const ownTraps = sim.fields.filter((f) => !f.dead && f.kind === 'trap' && f.sourceId === engineer.id);
      maxTrapsSeen = Math.max(maxTrapsSeen, ownTraps.length);
      assert.ok(ownTraps.length <= 2, '陷阱数量不超过上限 2');
      for (const trap of ownTraps) assert.ok(trap.age <= trap.lifetime + DT + 1e-6, '陷阱不超过寿命');
      const root = sim.ctx.getStatuses(dummy, 'trapRoot')[0];
      if (root) {
        assert.ok(root.control && root.preventsMovement && root.preventsSkills);
        assert.ok(root.remaining <= 0.6 + 1e-9, '定身时长不超过 0.6s');
        rootWindow += DT;
        longestRoot = Math.max(longestRoot, rootWindow);
        if (hadRoot) assert.equal(dummy.x, rootX, '陷阱定身期间设置速度也无法移动');
      } else {
        rootWindow = 0;
        // 定身解除后清掉测试注入的速度，保持目标停在陷阱布置区域附近
        dummy.vx = 0;
        dummy.vy = 0;
      }
      const triggers = eventsOf(sim, 'trapTrigger');
      for (const trigger of triggers) {
        if (!triggeredIds.has(trigger.fieldId)) {
          triggeredIds.add(trigger.fieldId);
          triggerTimes.push(trigger.time);
          assert.equal(sim.fields.some((f) => f.id === trigger.fieldId), false, '触发后陷阱立即消耗');
        }
      }
    }
    assert.ok(maxTrapsSeen >= 1, '应布置出可见陷阱');
    assert.ok(triggerTimes.length >= 2, '陷阱应可多次触发');
    assert.ok(longestRoot > 0.4 && longestRoot <= 0.6 + 2 * DT, `单次定身应约 0.6s，实际 ${longestRoot.toFixed(3)}`);
    for (let i = 1; i < triggerTimes.length; i += 1) {
      assert.ok(
        triggerTimes[i] - triggerTimes[i - 1] >= 1.8 - 2 * DT,
        `陷阱免疫期应防止连续永久控制，间隔 ${triggerTimes[i] - triggerTimes[i - 1]}`
      );
    }
    assert.ok(triggerTimes.length <= 5, '控制次数受免疫与冷却限制');
  }
});

test('反击武者：1s 就绪窗口、受击瞬移背后反击、单次窗口防递归、致命/失效/抓取安全', () => {
  const skill = DEFAULT_CONFIG.characters.counterpuncher.skill;
  assert.equal(skill.readyWindow, 1.0);
  assert.ok(skill.counterDamage >= 12 && skill.counterDamage <= 16);
  assert.ok(skill.cooldown >= 2.4 && skill.cooldown <= 3);
  assert.equal(skill.guardDuration, undefined, '旧的持续蓄积防御机制已删除');
  assert.equal(skill.baseCounterDamage, undefined);
  assert.equal(DEFAULT_CONFIG.characters.counterpuncher.basicAttack.mode, 'melee');
  assert.equal(DEFAULT_CONFIG.characters.counterpuncher.basicAttack.cooldown, 1.1);

  // 就绪窗口精确持续 1 秒；未受击则关闭并重新进入冷却
  {
    const { sim } = makeLabSim({
      seed: 371,
      fighterIds: ['counterpuncher', 'dummy'],
      overrides: baseOverrides({
        characters: { counterpuncher: { basicAttack: { damage: 0 } } }
      })
    });
    const [fighter, dummy] = sim.entities;
    freezeEntity(fighter);
    freezeEntity(dummy);
    fighter.x = 200;
    fighter.y = 320;
    dummy.x = 520;
    dummy.y = 320;
    fighter.cooldown = 0;
    sim.step();
    assert.equal(fighter.state.ready, true);
    const readyEvent = eventsOf(sim, 'counterReady')[0];
    assert.ok(readyEvent);
    assert.equal(readyEvent.window, 1);
    assert.match(getSkillHud(fighter).label, /反击就绪/);
    const readyStart = sim.time;
    let steps = 1;
    while (fighter.state.ready && steps < 400 && !sim.finished) {
      sim.step();
      steps += 1;
    }
    assert.equal(fighter.state.ready, false, '1 秒内未受击窗口应关闭');
    closeTo(assert, sim.time - readyStart, 1.0, 1e-6, '就绪窗口精确 1 秒');
    assert.ok(eventsOf(sim, 'counterExpire').length === 1);
    closeTo(assert, fighter.cooldown, skill.cooldown, 1e-9, '窗口关闭后重新开始冷却');
    // 窗口关闭后立刻受击不触发反击
    const hpBefore = fighter.hp;
    sim.ctx.dealDamage(dummy, fighter, 10, { kind: 'probe' });
    assert.equal(fighter.hp, hpBefore - 10);
    assert.equal(eventsOf(sim, 'counterBlink').length, 0);
    assert.equal(eventsOf(sim, 'hit', { kind: 'counterStrike' }).length, 0);
    // 冷却完成再次自动进入就绪
    stepUntil(sim, () => fighter.state.ready === true, 400, '下一次反击就绪');
    assert.equal(eventsOf(sim, 'counterReady').length, 2);
  }

  // 窗口内非致命受击：先承受伤害，再瞬移到攻击者运动方向背后并反击 14，一次窗口只反击一次
  {
    const { sim } = makeLabSim({
      seed: 372,
      fighterIds: ['counterpuncher', 'dummy'],
      overrides: baseOverrides({
        characters: {
          counterpuncher: { basicAttack: { damage: 0 } },
          dummy: { maxHp: 500 }
        }
      })
    });
    const [fighter, dummy] = sim.entities;
    freezeEntity(fighter);
    freezeEntity(dummy);
    fighter.x = 250;
    fighter.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    dummy.vx = 120;
    dummy.vy = 0;
    dummy.facing = Math.PI; // 面向左但正在向右运动：背后应以运动方向为准
    fighter.cooldown = 0;
    sim.step();
    assert.equal(fighter.state.ready, true);
    const hpBefore = fighter.hp;
    const dealt = sim.ctx.dealDamage(dummy, fighter, 20, { kind: 'probe', attackType: 'skill' });
    assert.equal(dealt, 20, '先承受本次伤害，反击是独立技能');
    assert.equal(fighter.hp, hpBefore - 20);
    assert.equal(fighter.state.ready, false);
    closeTo(assert, fighter.cooldown, skill.cooldown, 1e-9, '触发后消耗冷却');
    const blink = eventsOf(sim, 'counterBlink')[0];
    assert.ok(blink);
    const expectedBehindX = dummy.x - (dummy.radius + fighter.radius + skill.counterBackGap);
    closeTo(assert, fighter.x, expectedBehindX, 1e-6, '应瞬移到攻击者运动方向背后的合法位置');
    closeTo(assert, fighter.y, dummy.y, 1e-6);
    const counterHits = eventsOf(sim, 'hit', { kind: 'counterStrike' });
    assert.equal(counterHits.length, 1);
    assert.equal(counterHits[0].sourceId, fighter.id);
    assert.equal(counterHits[0].targetId, dummy.id);
    assert.equal(counterHits[0].amount, skill.counterDamage);
    assert.equal(counterHits[0].attackType, 'skill');
    assert.equal(dummy.hp, 500 - skill.counterDamage);
    assert.equal(eventsOf(sim, 'damage', { kind: 'counterStrike' })[0].amount, skill.counterDamage);
    // 同一窗口后续伤害（多段）不再触发
    sim.ctx.dealDamage(dummy, fighter, 5, { kind: 'probe' });
    sim.ctx.dealDamage(dummy, fighter, 5, { kind: 'probe' });
    assert.equal(eventsOf(sim, 'hit', { kind: 'counterStrike' }).length, 1, '一次窗口只能反击一次');
    assert.equal(dummy.hp, 500 - skill.counterDamage);
    assert.equal(fighter.hp, hpBefore - 30);
  }

  // 多段持续伤害只触发一次反击
  {
    const { sim } = makeLabSim({
      seed: 373,
      fighterIds: ['counterpuncher', 'dummy'],
      overrides: baseOverrides({
        characters: {
          counterpuncher: { maxHp: 200, basicAttack: { damage: 0 } },
          dummy: { maxHp: 500 }
        }
      })
    });
    const [fighter, dummy] = sim.entities;
    freezeEntity(fighter);
    freezeEntity(dummy);
    fighter.x = 250;
    fighter.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    fighter.cooldown = 0;
    sim.step();
    assert.equal(fighter.state.ready, true);
    sim.ctx.applyStatus(fighter, {
      type: 'multiHit',
      label: '多段伤害',
      sourceId: dummy.id,
      duration: 0.24,
      tickInterval: 0.05,
      ticksTotal: 4,
      onTick(tickCtx, _status, victim, source) {
        tickCtx.dealDamage(source, victim, 2, { kind: 'probe' });
      }
    });
    runSteps(sim, 40);
    assert.equal(eventsOf(sim, 'hit', { kind: 'counterStrike' }).length, 1, '同一次攻击多段伤害只反击一次');
    assert.equal(eventsOf(sim, 'counterBlink').length, 1);
    assert.equal(fighter.hp, 200 - 8, '每段伤害仍照常承受');
    assert.equal(dummy.hp, 500 - skill.counterDamage);
  }

  // 召唤物伤害按归属角色处理
  {
    const { sim } = makeLabSim({
      seed: 374,
      fighterIds: ['counterpuncher', 'dummy'],
      overrides: baseOverrides({
        characters: {
          counterpuncher: { basicAttack: { damage: 0 } },
          dummy: { maxHp: 500 }
        }
      })
    });
    const [fighter, dummy] = sim.entities;
    freezeEntity(fighter);
    freezeEntity(dummy);
    fighter.x = 250;
    fighter.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    dummy.facing = 0;
    fighter.cooldown = 0;
    sim.step();
    const summon = sim.ctx.spawnField({
      kind: 'probeSummon',
      sourceId: dummy.id,
      x: 300,
      y: 260,
      radius: 10,
      maxHp: 20,
      hp: 20,
      lifetime: 10
    });
    sim.ctx.dealDamage(summon, fighter, 10, { kind: 'summoned' });
    assert.equal(fighter.hp, fighter.maxHp - 10);
    assert.equal(eventsOf(sim, 'counterBlink').length, 1);
    assert.equal(eventsOf(sim, 'hit', { kind: 'counterStrike' })[0].targetId, dummy.id, '召唤伤害按归属角色反击');
    assert.equal(dummy.hp, 500 - skill.counterDamage);
    assert.equal(summon.hp, 20, '不误伤召唤物本体作为反击目标');
  }

  // 敌方已死亡/失效：安全消耗，不瞬移也不凭空反击
  {
    const { sim } = makeLabSim({
      seed: 375,
      fighterIds: ['counterpuncher', 'dummy'],
      overrides: baseOverrides({
        characters: { counterpuncher: { basicAttack: { damage: 0 } } }
      })
    });
    const [fighter, dummy] = sim.entities;
    freezeEntity(fighter);
    freezeEntity(dummy);
    fighter.x = 250;
    fighter.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    fighter.cooldown = 0;
    sim.step();
    dummy.alive = false; // 失效来源
    const xBefore = fighter.x;
    const hpBefore = fighter.hp;
    const dealt = sim.ctx.dealDamage(dummy, fighter, 10, { kind: 'probe' });
    assert.equal(dealt, 10);
    assert.equal(fighter.hp, hpBefore - 10);
    assert.equal(fighter.x, xBefore, '失效来源不触发瞬移');
    assert.equal(fighter.state.ready, false, '就绪状态仍被安全消耗');
    assert.equal(eventsOf(sim, 'counterBlink').length, 0);
    assert.equal(eventsOf(sim, 'hit', { kind: 'counterStrike' }).length, 0);
  }

  // 抓取/控制期间：保持控制关系，不瞬移不反击
  {
    const { sim } = makeLabSim({
      seed: 376,
      fighterIds: ['counterpuncher', 'dummy'],
      overrides: baseOverrides({
        characters: { counterpuncher: { basicAttack: { damage: 0 } } }
      })
    });
    const [fighter, dummy] = sim.entities;
    freezeEntity(fighter);
    freezeEntity(dummy);
    fighter.x = 250;
    fighter.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    fighter.cooldown = 0;
    sim.step();
    const grab = sim.ctx.applyControl(dummy, fighter, {
      type: 'grab',
      label: '抓取',
      duration: 2,
      pinsSource: true
    });
    assert.ok(grab);
    const xBefore = fighter.x;
    sim.ctx.dealDamage(dummy, fighter, 10, { kind: 'probe' });
    assert.equal(fighter.x, xBefore, '被抓取/控制时不瞬移，控制关系不被破坏');
    assert.equal(eventsOf(sim, 'counterBlink').length, 0);
    assert.ok(fighter.statuses.some((s) => s.type === 'grab' && !s.removed));
    assert.equal(fighter.state.ready, false);
    sim.statusManager.remove(fighter, grab, 'test');
  }

  // 致命一击：先死亡，不可被事后反击/瞬移取消
  {
    const { sim } = makeLabSim({
      seed: 377,
      fighterIds: ['counterpuncher', 'dummy'],
      overrides: baseOverrides({
        characters: {
          counterpuncher: { hp: 5, basicAttack: { damage: 0 } },
          dummy: { maxHp: 500 }
        }
      })
    });
    const [fighter, dummy] = sim.entities;
    freezeEntity(fighter);
    freezeEntity(dummy);
    fighter.x = 250;
    fighter.y = 320;
    dummy.x = 400;
    dummy.y = 320;
    fighter.hp = 5;
    fighter.cooldown = 0;
    sim.step();
    assert.equal(fighter.state.ready, true);
    const xBefore = fighter.x;
    const dealt = sim.ctx.dealDamage(dummy, fighter, 50, { kind: 'lethal' });
    assert.equal(dealt, 5);
    assert.equal(fighter.alive, false);
    assert.equal(fighter.hp, 0);
    assert.equal(fighter.x, xBefore, '致命一击不可被事后瞬移取消');
    assert.equal(eventsOf(sim, 'hit', { kind: 'counterStrike' }).length, 0);
    assert.equal(eventsOf(sim, 'counterBlink').length, 0);
    assert.equal(dummy.hp, 500, '致命受击不触发反击伤害');
    sim.step();
    assert.equal(sim.finished, true);
    assert.equal(sim.result.reason, 'knockout');
    assert.equal(sim.result.winnerId, dummy.id);
    assert.equal(sim.result.loserId, fighter.id);
  }

  // 双方同时就绪：先消耗再造成伤害，递归在双方各反击一次后终止
  {
    const { sim } = makeLabSim({
      seed: 378,
      fighterIds: ['counterpuncher', 'counterpuncher'],
      overrides: baseOverrides({
        characters: {
          counterpuncher: { maxHp: 200, basicAttack: { damage: 0 } }
        }
      })
    });
    const [p1, p2] = sim.entities;
    freezeEntity(p1);
    freezeEntity(p2);
    p1.x = 280;
    p1.y = 320;
    p2.x = 420;
    p2.y = 320;
    p1.cooldown = 0;
    p2.cooldown = 0;
    sim.step();
    assert.equal(p1.state.ready && p2.state.ready, true);
    sim.ctx.dealDamage(p1, p2, 10, { kind: 'probe' });
    const counters = eventsOf(sim, 'hit', { kind: 'counterStrike' });
    assert.equal(counters.length, 2, '双方各反击一次后终止，不递归死循环');
    assert.equal(p2.hp, 200 - 10 - skill.counterDamage);
    assert.equal(p1.hp, 200 - skill.counterDamage);
    assert.equal(p1.state.counters, 1);
    assert.equal(p2.state.counters, 1);
    assert.equal(p1.state.ready, false);
    assert.equal(p2.state.ready, false);
    assert.equal(sim.finished, false);
  }
});

test('界面与 HUD 同步：9 名角色描述与新技能 HUD 显示真实状态', () => {
  const registry = createCharacterRegistry();
  const updatedIds = [
    'swarmkeeper', 'poisoner', 'lancer', 'guardian', 'blade_dancer',
    'demolitionist', 'stormcaller', 'engineer', 'counterpuncher'
  ];
  for (const id of updatedIds) {
    const definition = registry.get(id);
    assert.ok(definition.description && definition.description.length > 10, `${id} 应有真实机制描述`);
    assert.ok(definition.hud?.detailText && definition.hud.detailText.length > 4, `${id} 应有真实 HUD 说明`);
  }
  assert.match(registry.get('guardian').description, /25%/);
  assert.match(registry.get('blade_dancer').description, /30%/);
  assert.match(registry.get('counterpuncher').description, /1 秒/);
  assert.match(registry.get('engineer').description, /50%/);
  assert.match(registry.get('engineer').description, /不可被攻击/);
  assert.match(registry.get('stormcaller').description, /瞬移/);
  assert.match(registry.get('demolitionist').description, /黏附/);
  assert.match(registry.get('lancer').description, /挥砍/);
  assert.match(registry.get('swarmkeeper').description, /1\.5/);
  assert.match(registry.get('poisoner').description, /0\.75/);
  const cfg = DEFAULT_CONFIG.characters;
  assert.match(cfg.lancer.skill.name, /斩|刺/);
  assert.match(cfg.guardian.skill.name, /盾/);
  assert.match(cfg.blade_dancer.skill.name, /刃|斩/);
  assert.match(cfg.demolitionist.skill.name, /黏|爆/);
  assert.match(cfg.stormcaller.skill.name, /雷|闪/);
  assert.match(cfg.engineer.skill.name, /塔/);
  assert.match(cfg.counterpuncher.skill.name, /反击/);

  // 各角色 HUD 钩子输出真实状态
  const { sim } = makeLabSim({
    seed: 381,
    fighterIds: ['counterpuncher', 'blade_dancer'],
    overrides: baseOverrides({ characters: { counterpuncher: { basicAttack: { damage: 0 } }, blade_dancer: { basicAttack: { damage: 0 } } } })
  });
  const [counter, dancer] = sim.entities;
  freezeEntity(counter);
  freezeEntity(dancer);
  counter.x = 150;
  counter.y = 320;
  dancer.x = 500;
  dancer.y = 320;
  counter.cooldown = 0;
  sim.step();
  assert.equal(counter.state.ready, true);
  const readyHud = getSkillHud(counter);
  assert.equal(readyHud.state, 'active');
  assert.match(readyHud.label, /反击就绪 1\.0s/);
  const dancerHud = getSkillHud(dancer);
  assert.equal(dancerHud.state, 'ready');
  assert.match(dancerHud.label, /格挡/);
  assert.match(dancerHud.label, /30%/);
});
