import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import { createCharacterRegistry } from '../src/characters/registry.js';
import { Renderer } from '../src/rendering/renderer.js';
import { getBasicAttackHud, getSkillHud } from '../src/ui/hud.js';
import {
  closeTo,
  eventsOf,
  freezeEntity,
  makeLabSim
} from './helpers/fixtures.mjs';

const DT = DEFAULT_CONFIG.simulation.fixedDt;
const RANGED_DAMAGE = DEFAULT_CONFIG.combat.rangedBasicAttack.damage;

const MELEE_IDS = ['vampire', 'lancer', 'guardian', 'blade_dancer', 'phantom', 'web_hunter', 'counterpuncher'];
const RANGED_IDS = [
  'magician', 'demolitionist', 'poisoner', 'frost_mage', 'stormcaller',
  'boomeranger', 'engineer', 'cannoneer', 'magnetist', 'swarmkeeper'
];
const EXPECTED_MELEE = {
  vampire: { maxHp: 120, speed: 300 },
  lancer: { maxHp: 122, speed: 300 },
  guardian: { maxHp: 150, speed: 285 },
  blade_dancer: { maxHp: 112, speed: 315 },
  phantom: { maxHp: 112, speed: 325 },
  web_hunter: { maxHp: 116, speed: 305 },
  counterpuncher: { maxHp: 130, speed: 295 }
};
const EXPECTED_RANGED = {
  magician: { maxHp: 96, speed: 215 },
  demolitionist: { maxHp: 94, speed: 210 },
  poisoner: { maxHp: 90, speed: 215 },
  frost_mage: { maxHp: 90, speed: 210 },
  stormcaller: { maxHp: 94, speed: 210 },
  boomeranger: { maxHp: 96, speed: 225 },
  engineer: { maxHp: 94, speed: 205 },
  cannoneer: { maxHp: 100, speed: 195 },
  magnetist: { maxHp: 96, speed: 220 },
  swarmkeeper: { maxHp: 90, speed: 215 }
};
const RANGED_BASIC_OVERRIDES = {
  demolitionist: { damage: 2.5, cooldown: 0.52, range: 460, speed: 460, hitRadius: 6, lifetime: 1.05 },
  stormcaller: { damage: 5, cooldown: 0.75, range: 480, speed: 520, hitRadius: 7, lifetime: 1.05 },
  poisoner: { damage: 1 },
  swarmkeeper: { damage: 1 }
};

function expectedRangedBasic(id) {
  const template = DEFAULT_CONFIG.combat.rangedBasicAttack;
  const override = RANGED_BASIC_OVERRIDES[id] ?? {};
  return {
    damage: override.damage ?? template.damage,
    cooldown: override.cooldown ?? template.cooldown,
    range: override.range ?? template.range,
    speed: override.speed ?? template.speed,
    hitRadius: override.hitRadius ?? template.hitRadius,
    lifetime: override.lifetime ?? template.lifetime
  };
}

/** 仅实现角色契约的临时新角色：不写任何普攻代码，默认应获得近战普攻。 */
const newbieDefinition = {
  id: 'newbie',
  name: '新兵',
  description: '扩展性测试用新角色，不实现任何普攻逻辑。',
  color: '#8fd3ff',
  accent: '#e6f7ff',
  defaults: {
    maxHp: 100,
    radius: 24,
    speed: 120,
    mass: 1,
    skill: { id: 'none', name: '无', cooldown: 0 }
  },
  createState() {
    return {};
  },
  update() {},
  draw() {}
};

/** 显式选择远程定位的临时新角色：只声明 mode='ranged'，其余参数来自集中模板。 */
const scoutDefinition = {
  id: 'scout',
  name: '斥候',
  description: '显式声明远程定位的测试角色。',
  color: '#8fd3ff',
  accent: '#e6f7ff',
  defaults: {
    maxHp: 100,
    radius: 24,
    speed: 200,
    mass: 1,
    basicAttack: { mode: 'ranged', visual: 'orb', color: '#8fd3ff' },
    skill: { id: 'none', name: '无', cooldown: 0 }
  },
  createState() {
    return {};
  },
  update() {},
  draw() {}
};

const EXTRA_CHARACTERS = [newbieDefinition, scoutDefinition];

function contactPair(overrides = {}, fighterIds = ['newbie', 'dummy']) {
  const { sim } = makeLabSim({
    seed: 31,
    fighterIds,
    overrides,
    characters: EXTRA_CHARACTERS
  });
  const [a, b] = sim.entities;
  freezeEntity(a);
  freezeEntity(b);
  a.x = 200;
  a.y = 320;
  b.x = 240;
  b.y = 320;
  return { sim, a, b };
}

function rangedPair(overrides = {}, fighterIds = ['scout', 'dummy']) {
  const { sim } = makeLabSim({
    seed: 41,
    fighterIds,
    overrides,
    characters: EXTRA_CHARACTERS
  });
  const [a, b] = sim.entities;
  freezeEntity(a);
  freezeEntity(b);
  a.x = 150;
  a.y = 320;
  b.x = 450;
  b.y = 320;
  return { sim, a, b };
}

function stepUntil(sim, predicate, maxSteps = 600, label = '条件') {
  let steps = 0;
  while (steps < maxSteps && !sim.finished && !predicate()) {
    sim.step();
    steps += 1;
  }
  assert.ok(predicate(), `${maxSteps} 步内应满足：${label}`);
  return steps;
}

test('定位集中配置：近战/远程分类、默认近战、模板参数与角色覆盖', () => {
  assert.equal(DEFAULT_CONFIG.combat.basicAttack.mode, 'melee');
  assert.equal(DEFAULT_CONFIG.combat.basicAttack.damage, 4);
  assert.equal(DEFAULT_CONFIG.combat.basicAttack.cooldown, 0.65);
  assert.ok(DEFAULT_CONFIG.combat.basicAttack.reach > 0 && DEFAULT_CONFIG.combat.basicAttack.reach <= 12);
  const template = DEFAULT_CONFIG.combat.rangedBasicAttack;
  assert.equal(template.mode, 'ranged');
  assert.ok(template.damage >= 2 && template.damage <= 3);
  assert.ok(template.cooldown >= 1.05 && template.cooldown <= 1.25);
  assert.equal(template.range, 480);
  assert.ok(template.speed >= 480 && template.speed <= 520);
  assert.ok(template.hitRadius >= 4 && template.hitRadius <= 6);
  assert.ok(template.lifetime > 0);
  assert.equal(template.maxBounces, 0);

  const registry = createCharacterRegistry();
  assert.equal(registry.list().length, 17);
  const visuals = new Set();
  for (const definition of registry.list()) {
    const { sim } = makeLabSim({ seed: 2, fighterIds: [definition.id, 'dummy'] });
    const entity = sim.entities[0];
    const id = definition.id;
    if (MELEE_IDS.includes(id)) {
      assert.equal(entity.basicAttack.mode, 'melee', `${id} 应为近战`);
      assert.equal(entity.basicAttack.damage, 4, `${id} 近战普攻伤害 4`);
      if (id === 'counterpuncher') {
        assert.equal(entity.basicAttack.cooldown, 1.1, '反击武者保留贴身拳击间隔');
        assert.equal(entity.basicAttack.reach, 16);
        assert.equal(entity.basicAttack.knockback, 120);
      } else {
        assert.equal(entity.basicAttack.cooldown, 0.65, `${id} 近战普攻冷却 0.65`);
        assert.equal(entity.basicAttack.reach, DEFAULT_CONFIG.combat.basicAttack.reach);
        assert.equal(entity.basicAttack.knockback, 0);
      }
    } else {
      assert.ok(RANGED_IDS.includes(id), `${id} 应属于远程分类`);
      assert.equal(entity.basicAttack.mode, 'ranged', `${id} 应为远程`);
      const expected = expectedRangedBasic(id);
      assert.equal(entity.basicAttack.damage, expected.damage, `${id} 远程普攻伤害`);
      assert.equal(entity.basicAttack.cooldown, expected.cooldown, `${id} 远程普攻冷却`);
      assert.equal(entity.basicAttack.range, expected.range, `${id} 远程普攻射程`);
      assert.equal(entity.basicAttack.speed, expected.speed, `${id} 远程普攻速度`);
      assert.equal(entity.basicAttack.hitRadius, expected.hitRadius, `${id} 远程普攻碰撞半径`);
      assert.equal(entity.basicAttack.lifetime, expected.lifetime, `${id} 远程普攻寿命`);
      assert.equal(entity.basicAttack.maxBounces, 0);
      assert.equal(typeof entity.basicAttack.visual, 'string');
      assert.match(entity.basicAttack.color, /^#[0-9a-fA-F]{6}$/);
      visuals.add(entity.basicAttack.visual);
    }
  }
  assert.ok(visuals.size >= 6, '远程普攻应有按角色区分的轻量视觉样式');

  // 未声明 basicAttack 的新角色默认近战；显式声明 mode='ranged' 即获得远程模板。
  const newbie = makeLabSim({ seed: 3, fighterIds: ['newbie', 'dummy'], characters: EXTRA_CHARACTERS });
  assert.equal(newbie.sim.entities[0].basicAttack.mode, 'melee');
  assert.equal(newbie.sim.entities[0].basicAttack.damage, 4);
  const scout = makeLabSim({ seed: 3, fighterIds: ['scout', 'dummy'], characters: EXTRA_CHARACTERS });
  assert.equal(scout.sim.entities[0].basicAttack.mode, 'ranged');
  assert.equal(scout.sim.entities[0].basicAttack.damage, template.damage);
  assert.equal(scout.sim.entities[0].basicAttack.range, template.range);

  // 半伤规则：蜂群使与毒药师普攻精确为模板 2 的一半（1），不得取整或后续改动。
  assert.equal(DEFAULT_CONFIG.characters.swarmkeeper.basicAttack.damage, 1);
  assert.equal(DEFAULT_CONFIG.characters.poisoner.basicAttack.damage, 1);
});

test('近战普攻：默认 4 伤害 / 0.65s 独立冷却、短触及、持续贴身不重复扣血', () => {
  const { sim, a, b } = contactPair({ simulation: { maxMatchTime: 10 } });
  assert.equal(a.basicAttack.damage, 4);
  assert.equal(a.basicAttack.cooldown, 0.65);
  assert.equal(a.basicAttack.mode, 'melee');
  assert.equal(a.basicCooldown, 0);

  sim.step();
  assert.equal(a.hp, 96);
  assert.equal(b.hp, 96);
  assert.equal(a.stats.basicAttacks, 1);
  assert.equal(a.stats.basicHits, 1);
  assert.equal(a.stats.basicDamage, 4);
  const firstHits = eventsOf(sim, 'hit', { kind: 'basic' });
  assert.equal(firstHits.length, 2);
  assert.ok(firstHits.every((e) => e.attackType === 'basic'));
  assert.equal(eventsOf(sim, 'damage', { kind: 'basic', attackType: 'basic' }).length, 2);
  assert.equal(eventsOf(sim, 'basicShot').length, 0, '近战普攻不发射投射物');
  assert.equal(sim.projectiles.length, 0);

  for (let i = 0; i < 77; i += 1) sim.step();
  assert.equal(sim.steps, 78);
  assert.equal(a.hp, 96, '冷却未结束前不得重复扣血');
  assert.equal(b.hp, 96);
  sim.step();
  assert.equal(a.hp, 92);
  const p1Hits = eventsOf(sim, 'hit', { kind: 'basic' }).filter((e) => e.sourceId === a.id);
  assert.equal(p1Hits.length, 2);
  closeTo(assert, p1Hits[1].time - p1Hits[0].time, 0.65, 1e-6, '默认普攻冷却 0.65 秒');

  // 短触及：比半径之和多出 reach 的擦碰边缘仍应触发；超出 reach 不触发。
  const reach = DEFAULT_CONFIG.combat.basicAttack.reach;
  const edge = contactPair();
  edge.b.x = edge.a.x + edge.a.radius + edge.b.radius + reach - 0.5;
  edge.sim.step();
  assert.equal(edge.b.hp, 96, '触及边缘内应触发近战普攻');
  const outside = contactPair();
  outside.b.x = outside.a.x + outside.a.radius + outside.b.radius + reach + 0.5;
  outside.sim.step();
  assert.equal(outside.b.hp, 100, '超出短触及不应触发');
  assert.equal(outside.sim.entities[0].stats.basicAttacks, 0);

  // 角色覆盖：新角色近战伤害/冷却可覆盖。
  const overridden = contactPair({
    characters: { newbie: { basicAttack: { damage: 7, cooldown: 0.2 } } }
  });
  assert.equal(overridden.a.basicAttack.damage, 7);
  overridden.sim.step();
  assert.equal(overridden.b.hp, 93);
  assert.equal(overridden.a.stats.basicDamage, 7);
  for (let i = 0; i < 23; i += 1) overridden.sim.step();
  assert.equal(overridden.b.hp, 93, '0.2 秒冷却未到不重复命中');
  stepUntil(overridden.sim, () => overridden.b.hp === 86, 60, '覆盖后的 0.2 秒冷却命中');
  const overriddenHits = eventsOf(overridden.sim, 'hit', { kind: 'basic', sourceId: overridden.a.id });
  assert.equal(overriddenHits.length, 2);
  closeTo(assert, overriddenHits[1].time - overriddenHits[0].time, 0.2, DT * 1.5);

  // 全局默认也可覆盖（未声明 mode 的角色默认近战）。
  const globalOverride = contactPair({
    combat: { basicAttack: { damage: 5, cooldown: 0.3 } }
  });
  assert.equal(globalOverride.a.basicAttack.damage, 5);
  assert.equal(globalOverride.a.basicAttack.cooldown, 0.3);
  globalOverride.sim.step();
  assert.equal(globalOverride.b.hp, 95);
});

test('远程普攻：真实投射物飞行、发射只计攻击次数、命中时才更新命中/伤害统计', () => {
  const { sim, a, b } = rangedPair({ simulation: { maxMatchTime: 10 } });
  assert.equal(a.basicAttack.mode, 'ranged');
  assert.equal(a.basicAttack.damage, RANGED_DAMAGE);
  assert.equal(a.basicAttack.cooldown, 1.1);
  assert.equal(a.basicAttack.range, 480);
  assert.equal(a.basicAttack.speed, 500);
  assert.equal(a.basicAttack.hitRadius, 5);

  sim.step(); // 发射步
  assert.equal(a.stats.basicAttacks, 1, '发射时记录攻击次数');
  assert.equal(a.stats.basicHits, 0, '命中统计必须等投射物命中');
  assert.equal(a.stats.basicDamage, 0, '伤害统计必须等投射物命中');
  assert.equal(b.hp, 100, '发射当步不造成伤害');
  assert.equal(eventsOf(sim, 'hit').length, 0);
  assert.equal(eventsOf(sim, 'damage').length, 0);
  const shots = eventsOf(sim, 'basicShot');
  assert.equal(shots.length, 1);
  assert.equal(shots[0].attackType, 'basic');
  assert.equal(shots[0].kind, 'basic');
  assert.equal(shots[0].mode, 'ranged');
  assert.equal(shots[0].sourceId, a.id);
  assert.equal(shots[0].targetId, b.id);
  assert.equal(sim.projectiles.length, 1);
  const projectile = sim.projectiles[0];
  assert.equal(projectile.kind, 'basic');
  assert.equal(projectile.sourceId, a.id);
  assert.equal(projectile.data.attackType, 'basic');
  assert.equal(projectile.data.kind, 'basic');
  assert.equal(projectile.maxBounces, 0);
  assert.equal(projectile.hitRadius, 5);
  closeTo(assert, Math.hypot(projectile.vx, projectile.vy), 500, 1e-9);
  assert.equal(projectile.lifetime, a.basicAttack.lifetime);
  assert.equal(projectile.age, 0, '生成步不推进投射物');
  closeTo(assert, a.basicCooldown, 1.1, 1e-12, '发射后进入独立冷却');

  const flightSteps = stepUntil(
    sim,
    () => eventsOf(sim, 'hit', { kind: 'basic' }).length === 1,
    200,
    '远程普攻投射物命中'
  );
  assert.ok(flightSteps >= 10, '伤害必须在投射物飞行后命中时结算');
  assert.equal(sim.projectiles.length, 0, '命中后不穿透，投射物销毁');
  assert.equal(b.hp, 100 - RANGED_DAMAGE);
  assert.equal(a.stats.basicAttacks, 1);
  assert.equal(a.stats.basicHits, 1, '命中时记录命中次数');
  assert.equal(a.stats.basicDamage, RANGED_DAMAGE, '命中时按实际伤害记录');
  const hit = eventsOf(sim, 'hit', { kind: 'basic' })[0];
  assert.equal(hit.attackType, 'basic');
  assert.equal(hit.skillId, null);
  assert.equal(hit.label, '普攻');
  assert.equal(hit.projectileId, projectile.id);
  assert.equal(hit.targetId, b.id);
  assert.equal(hit.targetType, 'fighter');
  const damage = eventsOf(sim, 'damage', { kind: 'basic' })[0];
  assert.equal(damage.attackType, 'basic');
  assert.equal(damage.amount, RANGED_DAMAGE);
  assert.equal(damage.projectileId, projectile.id);
  assert.equal(eventsOf(sim, 'cast').length, 0, '远程普攻不产生技能施法事件');
  assert.equal(eventsOf(sim, 'hit', { attackType: 'skill' }).length, 0);

  // 冷却节奏：下一发约 1.1 秒后；期间不提前发射。
  stepUntil(sim, () => sim.steps >= 1 + 120, 130, '第一发后约 1 秒');
  assert.equal(eventsOf(sim, 'basicShot').length, 1, '冷却期间不得再次发射');
  stepUntil(sim, () => eventsOf(sim, 'basicShot').length === 2, 60, '第二发普攻');
  const shotTimes = eventsOf(sim, 'basicShot').map((e) => e.time);
  closeTo(assert, shotTimes[1] - shotTimes[0], 1.1, DT * 1.5, '远程普攻冷却约 1.1 秒');
  assert.equal(a.stats.basicAttacks, 2);

  // 射程：中心距离超过 range 不发射。
  const far = rangedPair();
  far.a.x = 100;
  far.b.x = far.a.x + far.a.basicAttack.range + 1;
  assert.ok(far.b.x <= far.sim.width - far.b.radius - 1);
  far.sim.step();
  assert.equal(eventsOf(far.sim, 'basicShot').length, 0);
  assert.equal(far.a.stats.basicAttacks, 0);
  assert.equal(far.sim.projectiles.length, 0);
});

test('远程普攻绝不使用通用贴身伤害：贴近时仍必须由真实投射物命中结算', () => {
  const { sim, a, b } = rangedPair();
  b.basicAttack.damage = 0; // 只观察远程方；避免木桩贴身近战干扰
  b.x = a.x + a.radius + b.radius - 8; // 明显贴身重叠
  sim.step();
  assert.equal(a.stats.basicAttacks, 1);
  assert.equal(a.stats.basicHits, 0);
  assert.equal(a.stats.basicDamage, 0);
  assert.equal(b.hp, 100, '发射当步没有贴身直接伤害');
  assert.equal(eventsOf(sim, 'hit', { kind: 'basic' }).length, 0);
  assert.equal(sim.projectiles.length, 1);
  const projectileId = sim.projectiles[0].id;
  sim.step();
  assert.equal(b.hp, 100 - RANGED_DAMAGE, '下一步真实投射物接触命中才结算伤害');
  const hit = eventsOf(sim, 'hit', { kind: 'basic' })[0];
  assert.equal(hit.projectileId, projectileId);
  assert.equal(hit.amount, RANGED_DAMAGE);
});

test('普攻冷却独立于主动技能，并受眩晕/抓取等强制控制暂停；已发射弹道继续运动', () => {
  const { sim, a, b } = contactPair({ simulation: { maxMatchTime: 5 } });
  a.cooldown = 5;
  sim.step();
  assert.equal(b.hp, 96);
  assert.ok(a.cooldown > 4.9 && a.cooldown < 5, '普攻不应重置或清除技能冷却');
  assert.ok(a.basicCooldown > 0.64 && a.basicCooldown <= 0.65, '普攻进入自己的独立冷却');

  const stun = contactPair();
  stun.sim.ctx.applyControl(stun.b, stun.a, {
    type: 'stun',
    label: '眩晕',
    duration: 2,
    preventsMovement: true,
    preventsSkills: true
  });
  stun.sim.step();
  assert.equal(stun.a.hp, 96, '被眩晕者仍会受到对方普攻');
  assert.equal(stun.b.hp, 100, '被眩晕者不能发起普攻');
  assert.equal(stun.a.stats.basicAttacks, 0);
  assert.equal(stun.b.stats.basicAttacks, 1);

  const grab = contactPair();
  grab.sim.ctx.applyControl(grab.a, grab.b, {
    type: 'grab',
    label: '抓取',
    duration: 2,
    pinsSource: true
  });
  grab.sim.step();
  assert.equal(eventsOf(grab.sim, 'hit', { kind: 'basic' }).length, 0);

  // 远程：受控时不能发射新普攻（冷却仍计时），但已发射弹道继续飞行并命中。
  const ranged = rangedPair({ simulation: { maxMatchTime: 10 } });
  ranged.sim.step(); // 第 1 发
  const firstShot = eventsOf(ranged.sim, 'basicShot')[0];
  ranged.sim.ctx.applyControl(ranged.b, ranged.a, {
    type: 'stun',
    label: '眩晕',
    duration: 2,
    preventsMovement: true,
    preventsSkills: true
  });
  stepUntil(ranged.sim, () => eventsOf(ranged.sim, 'hit', { kind: 'basic' }).length === 1, 200, '受控期间旧弹道命中');
  assert.equal(ranged.b.hp, 100 - RANGED_DAMAGE, '已发射投射物在控制期间照常命中');
  assert.equal(ranged.a.stats.basicAttacks, 1);
  // 跑到超过 1.1 秒冷却仍未解除控制：不得发射第二发。
  while (ranged.sim.time < firstShot.time + 1.6) ranged.sim.step();
  assert.equal(eventsOf(ranged.sim, 'basicShot').length, 1, '受控期间冷却归零也不能发射新普攻');
  assert.equal(ranged.a.basicCooldown, 0);
  stepUntil(ranged.sim, () => eventsOf(ranged.sim, 'basicShot').length === 2, 300, '控制结束后恢复发射');
  const shots = eventsOf(ranged.sim, 'basicShot');
  assert.ok(shots[1].time >= firstShot.time + 2 - 1e-6, '新普攻应在控制解除后发射');
  assert.equal(ranged.a.stats.basicAttacks, 2);
});

test('远程自动瞄准与敌我判定：优先主战球、召唤物在路径上被命中、友方不被误伤', () => {
  const { sim, a, b } = rangedPair();
  const ownSummon = sim.ctx.spawnField({
    kind: 'probeSummon',
    sourceId: a.id,
    x: 200,
    y: 320,
    radius: 10,
    maxHp: 6,
    hp: 6,
    lifetime: 10
  });
  const enemySummon = sim.ctx.spawnField({
    kind: 'probeSummon',
    sourceId: b.id,
    x: 300,
    y: 320,
    radius: 10,
    maxHp: 6,
    hp: 6,
    lifetime: 10
  });
  sim.step();
  const shot = eventsOf(sim, 'basicShot')[0];
  assert.equal(shot.targetId, b.id, '主战球在射程内时优先瞄准主战球');
  stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'basic' }).length === 1, 200, '命中路径上的敌方召唤物');
  const hit = eventsOf(sim, 'hit', { kind: 'basic' })[0];
  assert.equal(hit.targetId, enemySummon.id, '沿途最近的敌方召唤物先被命中');
  assert.equal(hit.targetType, 'summon');
  assert.equal(hit.ownerId, b.id);
  assert.equal(enemySummon.hp, 6 - RANGED_DAMAGE, '6 HP 召唤物受到一次远程普攻');
  assert.equal(ownSummon.hp, 6, '己方召唤物不被阻挡也不受伤');
  assert.equal(b.hp, 100, '召唤物拦截后不穿透，主战球不受伤');
  assert.equal(a.stats.basicHits, 1);
  assert.equal(a.stats.basicDamage, RANGED_DAMAGE);
  assert.equal(sim.projectiles.length, 0);

  // 主战球超出射程但敌方召唤物在射程内：自动瞄准召唤物并造成伤害。
  const summonOnly = rangedPair();
  summonOnly.a.x = 100;
  summonOnly.b.x = 600; // 500 > 480
  const otherSummon = summonOnly.sim.ctx.spawnField({
    kind: 'probeSummon',
    sourceId: summonOnly.b.id,
    x: 250,
    y: 320,
    radius: 10,
    maxHp: 6,
    hp: 6,
    lifetime: 10
  });
  summonOnly.sim.step();
  assert.equal(eventsOf(summonOnly.sim, 'basicShot')[0].targetId, otherSummon.id);
  stepUntil(
    summonOnly.sim,
    () => otherSummon.hp === 6 - RANGED_DAMAGE,
    200,
    '只命中射程内敌方召唤物'
  );
  assert.equal(summonOnly.b.hp, 100);

  // 持续触发击杀：远程普攻按配置伤害多次命中击杀 6 HP 可受击召唤物，summonDeath 归因 basic。
  const hitsToKill = Math.ceil(6 / RANGED_DAMAGE);
  let shotsFired = 1;
  while (otherSummon.hp > 0 && shotsFired < 10) {
    summonOnly.a.basicCooldown = 0;
    summonOnly.sim.step();
    shotsFired += 1;
    stepUntil(summonOnly.sim, () => otherSummon.hp === 0 || summonOnly.sim.projectiles.length === 0, 200, '普攻命中召唤物');
  }
  assert.equal(shotsFired, hitsToKill);
  assert.equal(otherSummon.alive, false);
  const death = eventsOf(summonOnly.sim, 'summonDeath').at(-1);
  assert.equal(death.targetId, otherSummon.id);
  assert.equal(death.attackType, 'basic');
  assert.equal(death.kind, 'basic');
  assert.equal(summonOnly.a.stats.basicHits, hitsToKill);
  assert.equal(summonOnly.a.stats.basicDamage, 6);
  assert.equal(summonOnly.sim.finished, false, '召唤物死亡不结束对局');

  // 射程内只有友方召唤物时不会发射。
  const friendlyOnly = rangedPair();
  friendlyOnly.a.x = 100;
  friendlyOnly.b.x = 600; // 主战球超出射程
  friendlyOnly.sim.ctx.spawnField({
    kind: 'probeSummon',
    sourceId: friendlyOnly.a.id,
    x: 200,
    y: 320,
    radius: 10,
    maxHp: 6,
    hp: 6,
    lifetime: 10
  });
  friendlyOnly.sim.step();
  assert.equal(eventsOf(friendlyOnly.sim, 'basicShot').length, 0);
  assert.equal(friendlyOnly.a.stats.basicAttacks, 0);
});

test('远程普攻可被既有护盾拦截，不穿透、不造成伤害', () => {
  const { sim } = makeLabSim({
    seed: 71,
    fighterIds: ['scout', 'guardian'],
    overrides: { simulation: { maxMatchTime: 3 } },
    characters: EXTRA_CHARACTERS
  });
  const [scout, guardian] = sim.entities;
  freezeEntity(scout);
  freezeEntity(guardian);
  scout.x = 150;
  scout.y = 320;
  guardian.x = 450;
  guardian.y = 320;
  guardian.cooldown = 0; // 本步立即展开旋盾
  sim.step();
  assert.equal(sim.fields.filter((f) => f.kind === 'shield' && !f.dead).length, 1);
  assert.equal(scout.stats.basicAttacks, 1);
  assert.equal(sim.projectiles.length, 1);
  stepUntil(sim, () => eventsOf(sim, 'projectileBlock').length >= 1, 200, '护盾拦截远程普攻');
  const block = eventsOf(sim, 'projectileBlock')[0];
  assert.equal(block.kind, 'basic');
  assert.equal(block.sourceId, scout.id);
  assert.equal(block.blockerId, guardian.id);
  assert.equal(block.fieldKind, 'shield');
  assert.equal(guardian.hp, guardian.maxHp, '被护盾拦截不造成伤害');
  assert.equal(scout.stats.basicHits, 0);
  assert.equal(scout.stats.basicDamage, 0);
  assert.equal(eventsOf(sim, 'hit', { kind: 'basic' }).length, 0);
});

test('远程普攻不附带任何主动技能效果（毒/冻结/落雷/爆炸/卡牌/蜂群等）', () => {
  for (const id of RANGED_IDS) {
    const expectedDamage = expectedRangedBasic(id).damage;
    const { sim } = makeLabSim({ seed: 81, fighterIds: [id, 'dummy'] });
    const [attacker, dummy] = sim.entities;
    freezeEntity(attacker);
    freezeEntity(dummy);
    attacker.x = 150;
    attacker.y = 320;
    dummy.x = 450;
    dummy.y = 320;
    attacker.cooldown = 999; // 仅保留通用普攻，关闭主动技能
    sim.step();
    stepUntil(sim, () => eventsOf(sim, 'hit', { kind: 'basic' }).length === 1, 200, `${id} 远程普攻命中`);
    assert.equal(dummy.hp, dummy.maxHp - expectedDamage, `${id} 普攻只造成基础伤害`);
    assert.equal(dummy.statuses.length, 0, `${id} 普攻不应附加毒/减速/冻结等状态`);
    assert.equal(sim.fields.length, 0, `${id} 普攻不应生成炸弹/炮塔/蜂群/落雷区等场地实体`);
    assert.equal(eventsOf(sim, 'cast').length, 0, `${id} 普攻不应触发技能施法`);
    assert.equal(eventsOf(sim, 'explosion').length, 0);
    assert.equal(eventsOf(sim, 'lightning').length, 0);
    assert.equal(eventsOf(sim, 'freeze').length, 0);
    assert.equal(eventsOf(sim, 'statusApply').length, 0);
    assert.equal(eventsOf(sim, 'hit', { attackType: 'skill' }).length, 0);
    // 爆破手/雷术师普攻冷却短于本测试弹道飞行时间，命中瞬间可能已发射下一发。
    assert.ok(attacker.stats.basicAttacks >= 1);
    assert.equal(attacker.stats.basicHits, 1);
    assert.equal(attacker.stats.basicDamage, expectedDamage);
  }
});

test('生命与速度分类：参数区间、近战对远程下限优势、真实参与初始化与普通运动速度回复', () => {
  const meleeHp = MELEE_IDS.map((id) => EXPECTED_MELEE[id].maxHp);
  const meleeSpeed = MELEE_IDS.map((id) => EXPECTED_MELEE[id].speed);
  const rangedHp = RANGED_IDS.map((id) => EXPECTED_RANGED[id].maxHp);
  const rangedSpeed = RANGED_IDS.map((id) => EXPECTED_RANGED[id].speed);
  assert.ok(Math.min(...meleeHp) >= 112 && Math.max(...meleeHp) <= 150);
  assert.equal(EXPECTED_MELEE.guardian.maxHp, 150, '铁卫生命提升至 150');
  assert.ok(Math.min(...meleeSpeed) >= 285 && Math.max(...meleeSpeed) <= 325);
  assert.ok(Math.min(...rangedHp) >= 88 && Math.max(...rangedHp) <= 100);
  assert.ok(Math.min(...rangedSpeed) >= 195 && Math.max(...rangedSpeed) <= 225);
  assert.ok(
    Math.min(...meleeSpeed) >= Math.max(...rangedSpeed) * 1.2,
    `最低近战移速 ${Math.min(...meleeSpeed)} 应至少比最高远程 ${Math.max(...rangedSpeed)} 高 20%`
  );
  assert.ok(
    Math.min(...meleeHp) >= Math.max(...rangedHp) * 1.1,
    `最低近战 HP ${Math.min(...meleeHp)} 应至少比最高远程 HP ${Math.max(...rangedHp)} 高约 10%`
  );

  for (const [id, expected] of Object.entries({ ...EXPECTED_MELEE, ...EXPECTED_RANGED })) {
    const { sim } = makeLabSim({ seed: 5, fighterIds: [id, 'dummy'] });
    const entity = sim.entities[0];
    assert.equal(entity.maxHp, expected.maxHp, `${id} maxHp 应与集中配置一致`);
    assert.equal(entity.hp, expected.maxHp);
    assert.equal(entity.baseSpeed, expected.speed, `${id} baseSpeed 应与集中配置一致`);
    closeTo(assert, Math.hypot(entity.vx, entity.vy), expected.speed, 1e-9, `${id} 初始速度大小应使用基础移速`);
    const start = eventsOf(sim, 'battleStart')[0];
    const fighter = start.fighters.find((f) => f.characterId === id);
    assert.equal(fighter.maxHp, expected.maxHp);
  }

  // 集中配置覆盖真实进入实体初始化，而不是只改 UI。
  const custom = makeLabSim({
    seed: 6,
    fighterIds: ['vampire', 'dummy'],
    overrides: { characters: { vampire: { maxHp: 140, speed: 333 } } }
  });
  assert.equal(custom.sim.entities[0].maxHp, 140);
  assert.equal(custom.sim.entities[0].baseSpeed, 333);
  closeTo(assert, Math.hypot(custom.sim.entities[0].vx, custom.sim.entities[0].vy), 333, 1e-9);

  // 普通运动速度回复：被碰撞压低到基础速度以下时逐步回升，不削减高于基础速度的冲刺/击退。
  const recover = makeLabSim({ seed: 7, fighterIds: ['vampire', 'dummy'] });
  const [vampire, dummy] = recover.sim.entities;
  freezeEntity(dummy);
  vampire.vx = 150;
  vampire.vy = 0;
  const baseSpeed = vampire.baseSpeed;
  assert.equal(baseSpeed, 300);
  const speeds = [];
  for (let i = 0; i < 120; i += 1) {
    recover.sim.step();
    speeds.push(Math.hypot(vampire.vx, vampire.vy));
  }
  assert.ok(speeds[0] > 150, '低速状态下一步即开始回升');
  assert.ok(speeds[59] > speeds[0] && speeds[119] > speeds[59]);
  assert.ok(speeds.every((speed, index) => speed <= baseSpeed + 1e-6));
  assert.ok(speeds[119] > baseSpeed * 0.9, `1 秒后应接近基础速度，实际 ${speeds[119]}`);

  vampire.vx = baseSpeed * 1.5;
  vampire.vy = 0;
  const boosted = Math.hypot(vampire.vx, vampire.vy);
  recover.sim.step();
  assert.ok(Math.hypot(vampire.vx, vampire.vy) >= boosted - 1e-6, '高于基础速度的冲刺/击退不应被回复逻辑削减');

  const noRecovery = makeLabSim({
    seed: 8,
    fighterIds: ['vampire', 'dummy'],
    overrides: { simulation: { speedRecoveryRate: 0 } }
  });
  freezeEntity(noRecovery.sim.entities[1]);
  noRecovery.sim.entities[0].vx = 150;
  noRecovery.sim.entities[0].vy = 0;
  for (let i = 0; i < 30; i += 1) noRecovery.sim.step();
  closeTo(assert, Math.hypot(noRecovery.sim.entities[0].vx, noRecovery.sim.entities[0].vy), 150, 1e-6, '设为 0 可关闭速度回复');
});

test('事件区分普攻与技能，统计与 HUD 分离且技能 HUD 保持可用', () => {
  // 技能事件（卡牌）带 attackType=skill；隔离魔术师普攻以单独验证技能事件。
  const { sim: skillSim } = makeLabSim({
    seed: 44,
    fighterIds: ['magician', 'dummy'],
    overrides: {
      simulation: { maxMatchTime: 5 },
      characters: {
        dummy: { maxHp: 100000 },
        magician: {
          basicAttack: { damage: 0 },
          skill: {
            initialCooldown: 0,
            castInterval: 2,
            countMin: 1,
            countMax: 1,
            fanAngleDeg: 0,
            cardSpeed: 500,
            cardLifetime: 2,
            baseDamage: 4,
            highRankBonus: 0
          }
        }
      }
    }
  });
  const [mage, target] = skillSim.entities;
  freezeEntity(mage);
  freezeEntity(target);
  mage.x = 150;
  mage.y = 320;
  target.x = 490;
  target.y = 320;
  for (let i = 0; i < 180; i += 1) skillSim.step();
  const cardHits = eventsOf(skillSim, 'hit', { kind: 'card' });
  const cardDamages = eventsOf(skillSim, 'damage', { kind: 'card' });
  assert.ok(cardHits.length >= 1 && cardDamages.length >= 1);
  assert.ok(cardHits.every((e) => e.attackType === 'skill'));
  assert.ok(cardDamages.every((e) => e.attackType === 'skill'));
  assert.ok(eventsOf(skillSim, 'cast').every((e) => e.attackType === 'skill'));
  assert.equal(eventsOf(skillSim, 'hit', { kind: 'basic' }).length, 0);
  assert.equal(mage.stats.basicAttacks, 0);

  // 近战普攻事件带 attackType=basic，且不产生角色技能施法事件。
  const { sim: basicSim, a, b } = contactPair();
  basicSim.step();
  assert.equal(eventsOf(basicSim, 'hit', { attackType: 'basic' }).length, 2);
  assert.equal(eventsOf(basicSim, 'damage', { attackType: 'basic' }).length, 2);
  assert.equal(eventsOf(basicSim, 'cast').length, 0);
  assert.equal(eventsOf(basicSim, 'hit', { attackType: 'skill' }).length, 0);
  assert.ok(a.stats.basicAttacks === 1 && b.stats.basicAttacks === 1);

  // HUD：近战/远程定位与伤害/冷却可见；技能 HUD 仍按原逻辑工作。
  const hudEntity = {
    basicAttack: { mode: 'melee', damage: 4, cooldown: 0.65 },
    basicCooldown: 0,
    cooldown: 2,
    statuses: [],
    state: {},
    config: { skill: { cooldown: 2.4 } },
    definition: { getCooldownDuration: () => 2.4 }
  };
  const ready = getBasicAttackHud(hudEntity);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.label, '就绪');
  assert.equal(ready.mode, 'melee');
  assert.equal(ready.roleLabel, '近战');
  assert.equal(ready.damage, 4);
  assert.equal(ready.cooldownMax, 0.65);
  assert.equal(getSkillHud(hudEntity).state, 'cooldown', '技能 HUD 仍读取技能冷却');
  hudEntity.basicCooldown = 0.5;
  const cooling = getBasicAttackHud(hudEntity);
  assert.equal(cooling.state, 'cooldown');
  assert.equal(cooling.label, '冷却 0.5s');
  assert.ok(cooling.fill > 0 && cooling.fill <= 1);
  const rangedHud = getBasicAttackHud({
    basicAttack: { mode: 'ranged', damage: RANGED_DAMAGE, cooldown: 1.1, range: 480 },
    basicCooldown: 0,
    statuses: []
  });
  assert.equal(rangedHud.mode, 'ranged');
  assert.equal(rangedHud.roleLabel, '远程');
  assert.equal(rangedHud.damage, RANGED_DAMAGE);
  assert.equal(rangedHud.cooldownMax, 1.1);
  hudEntity.basicCooldown = 0;
  hudEntity.statuses.push({
    type: 'stun',
    label: '眩晕',
    control: true,
    preventsMovement: true,
    preventsSkills: true,
    removed: false
  });
  assert.equal(getBasicAttackHud(hudEntity).state, 'controlled');
  assert.equal(getBasicAttackHud(hudEntity).label, '受控');
});

test('通用普攻投射物渲染安全分支：不调用角色技能 drawProjectile，缺失数据也不崩溃', () => {
  const stubCtx = () => {
    const calls = [];
    const gradient = { addColorStop() {} };
    const target = {};
    const proxy = new Proxy(target, {
      get(obj, prop) {
        if (prop in obj) return obj[prop];
        if (prop === 'measureText') return () => ({ width: 10 });
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient' || prop === 'createPattern') {
          return () => {
            calls.push(prop);
            return gradient;
          };
        }
        return (...args) => {
          calls.push(prop);
        };
      },
      set(obj, prop, value) {
        obj[prop] = value;
        return true;
      }
    });
    return { ctx: proxy, calls };
  };
  const ownersWithSkillDraw = ['magician', 'poisoner', 'frost_mage', 'cannoneer', 'engineer'];
  for (const id of ownersWithSkillDraw) {
    const { sim } = makeLabSim({ seed: 91, fighterIds: [id, 'dummy'] });
    const [owner] = sim.entities;
    freezeEntity(owner);
    freezeEntity(sim.entities[1]);
    owner.x = 150;
    owner.y = 320;
    sim.entities[1].x = 450;
    sim.entities[1].y = 320;
    owner.cooldown = 999;
    sim.step();
    const basic = sim.projectiles.find((p) => p.kind === 'basic');
    assert.ok(basic, `${id} 应发射普攻投射物`);
    const original = owner.definition.drawProjectile;
    assert.equal(typeof original, 'function', `${id} 确有角色专属技能绘制方法`);
    owner.definition.drawProjectile = () => {
      throw new Error(`${id} 的技能 drawProjectile 不应被通用普攻调用`);
    };
    try {
      const { ctx, calls } = stubCtx();
      const renderer = new Renderer({ getContext: () => ctx });
      renderer.drawProjectile(ctx, basic, sim, { time: sim.time, fxTime: 0 }, 0);
      assert.ok(calls.length > 5, `${id} 通用普攻应有实际绘制调用`);
      // 缺失所有 data 的旧式/临时普攻投射物也必须走安全回退分支。
      const bare = sim.ctx.spawnProjectile({
        kind: 'basic',
        sourceId: owner.id,
        x: 300,
        y: 300,
        vx: 120,
        vy: 0,
        speed: 120,
        hitRadius: 4,
        lifetime: 1,
        maxBounces: 0,
        data: {}
      });
      const { ctx: fallbackCtx, calls: fallbackCalls } = stubCtx();
      renderer.drawProjectile(fallbackCtx, bare, sim, { time: sim.time, fxTime: 0 }, 0);
      assert.ok(fallbackCalls.length > 5, '缺失数据的普攻投射物应走 orb 回退绘制');
    } finally {
      owner.definition.drawProjectile = original;
    }
  }
});

test('普攻稳定选目标：近战优先主战球、仅命中敌对召唤物、不误伤同阵营召唤物', () => {
  const { sim, a, b } = contactPair({ simulation: { maxMatchTime: 10 } });
  a.x = 200;
  a.y = 320;
  b.x = 222;
  b.y = 320;
  const enemySummon = sim.ctx.spawnField({
    kind: 'probeSummon',
    sourceId: b.id,
    x: 185,
    y: 320,
    radius: 7,
    maxHp: 6,
    hp: 6,
    lifetime: 8
  });
  sim.step();
  const p1Hits = eventsOf(sim, 'hit', { kind: 'basic', sourceId: a.id });
  assert.equal(p1Hits.length, 1);
  assert.equal(p1Hits[0].targetId, b.id, '主战球是主动攻击优先目标');
  assert.equal(enemySummon.hp, 6, '同一触发只命中一个目标');
  assert.equal(b.hp, 96);

  b.x = 560;
  b.y = 560;
  a.x = 200;
  a.y = 320;
  a.basicCooldown = 0;
  b.basicCooldown = 0;
  enemySummon.x = 185;
  enemySummon.y = 320;
  sim.step();
  const summonHits = eventsOf(sim, 'hit', { kind: 'basic', sourceId: a.id });
  assert.equal(summonHits.length, 2);
  assert.equal(summonHits[1].targetId, enemySummon.id);
  assert.equal(summonHits[1].targetType, 'summon');
  assert.equal(summonHits[1].ownerId, b.id);
  assert.equal(enemySummon.hp, 2, '6 HP 召唤物承受一次 4 点近战普攻后剩 2');
  assert.equal(b.hp, 96, '主战球远离后不应被命中');

  const ownSummon = sim.ctx.spawnField({
    kind: 'probeSummon',
    sourceId: a.id,
    x: 195,
    y: 320,
    radius: 7,
    maxHp: 6,
    hp: 6,
    lifetime: 8
  });
  enemySummon.x = 600;
  enemySummon.y = 600;
  a.basicCooldown = 0;
  const beforeHits = eventsOf(sim, 'hit', { kind: 'basic', sourceId: a.id }).length;
  sim.step();
  assert.equal(eventsOf(sim, 'hit', { kind: 'basic', sourceId: a.id }).length, beforeHits, '不能普攻己方召唤物');
  assert.equal(ownSummon.hp, 6);
  assert.equal(sim.ctx.isHostile(a, ownSummon), false);
  assert.equal(sim.ctx.dealDamage(a, ownSummon, 4, { kind: 'probe', attackType: 'skill' }), 0);
  assert.equal(ownSummon.hp, 6);
  assert.equal(ownSummon.alive, true);
});
