import test from 'node:test';
import assert from 'node:assert/strict';
import { createConfig } from '../src/config/config.js';
import { BattleSimulation } from '../src/core/simulation.js';
import { createCharacterRegistry } from '../src/characters/registry.js';
import { createArenaRegistry } from '../src/arenas/registry.js';
import { buildMenuOptions } from '../src/ui/menu.js';
import { getSkillHud } from '../src/ui/hud.js';
import { closeTo, dummyDefinition, eventsOf, freezeEntity } from './helpers/fixtures.mjs';

/**
 * 临时扩展角色：只实现 CharacterDefinition 契约（id/name/defaults/createState/update），
 * 不修改核心或界面代码即可被注册表、菜单、对战核心与 HUD 识别。
 */
const echoDefinition = {
  id: 'echo',
  name: '回响哨兵',
  title: '扩展性测试角色',
  role: '测试 · 单发脉冲',
  description: '测试用临时角色：每 0.9 秒朝对手发射一枚回响弹。',
  color: '#5fe3a1',
  accent: '#d8fff0',
  defaults: {
    maxHp: 80,
    radius: 22,
    speed: 220,
    mass: 1,
    skill: {
      id: 'echoPulse',
      name: '回响脉冲',
      cooldown: 0.9,
      initialCooldown: 0.25,
      damage: 5,
      projectileSpeed: 360,
      projectileRadius: 5,
      lifetime: 2.2,
      maxBounces: 1
    }
  },
  getInitialCooldown(characterConfig) {
    return characterConfig.skill.initialCooldown;
  },
  getCooldownDuration(characterConfig) {
    return characterConfig.skill.cooldown;
  },
  createState() {
    return { pulses: 0 };
  },
  update(ctx, self) {
    if (ctx.isSkillBlocked(self) || self.cooldown > 1e-9) return;
    const enemy = ctx.opponent(self);
    if (!enemy) return;
    const skill = self.config.skill;
    self.state.pulses += 1;
    const angle = Math.atan2(enemy.y - self.y, enemy.x - self.x);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      count: 1,
      ranks: [skill.damage],
      cards: [{ rank: 1, high: false, damage: skill.damage }]
    });
    ctx.spawnProjectile({
      kind: 'echoOrb',
      sourceId: self.id,
      x: self.x + Math.cos(angle) * (self.radius + 4),
      y: self.y + Math.sin(angle) * (self.radius + 4),
      vx: Math.cos(angle) * skill.projectileSpeed,
      vy: Math.sin(angle) * skill.projectileSpeed,
      speed: skill.projectileSpeed,
      hitRadius: skill.projectileRadius,
      offsets: [0],
      wallRadius: skill.projectileRadius,
      lifetime: skill.lifetime,
      maxBounces: skill.maxBounces,
      damage: skill.damage,
      data: { skillId: skill.id }
    });
    self.cooldown = skill.cooldown;
  },
  draw() {}
};

const RING_RADIUS = 300;

function constrainToRing(body, margin, width, height, restitution) {
  const cx = width / 2;
  const cy = height / 2;
  const limit = RING_RADIUS - margin;
  const dx = body.x - cx;
  const dy = body.y - cy;
  const dist = Math.hypot(dx, dy);
  if (dist <= limit) return false;
  const nx = dist > 1e-9 ? dx / dist : 1;
  const ny = dist > 1e-9 ? dy / dist : 0;
  body.x = cx + nx * limit;
  body.y = cy + ny * limit;
  const vn = body.vx * nx + body.vy * ny;
  if (vn > 0) {
    body.vx -= (1 + restitution) * vn * nx;
    body.vy -= (1 + restitution) * vn * ny;
  }
  return true;
}

/** 临时圆形场景：只实现 ArenaDefinition 契约，边界规则完全放在场景模块内。 */
const ringArena = {
  id: 'ring',
  name: '回音圆场',
  description: '测试用圆形边界场景',
  width: 640,
  height: 640,
  defaults: { width: 640, height: 640 },
  obstacles: [],
  hazards: [],
  environment: {},
  spawnPoints: [
    { x: 150, y: 320 },
    { x: 490, y: 320 }
  ],
  envTime: 0,
  getSpawnPoints(count) {
    const base = [
      { x: 150, y: 320 },
      { x: 490, y: 320 },
      { x: 320, y: 150 },
      { x: 320, y: 490 }
    ];
    return Array.from({ length: count }, (_, i) => ({ ...base[i % base.length] }));
  },
  constrainBall(ball, radius, context) {
    return constrainToRing(ball, radius, context.width, context.height, context.restitution ?? 1);
  },
  constrainProjectile(projectile, context) {
    const margin = projectile.wallRadius ?? projectile.hitRadius ?? 0;
    return constrainToRing(projectile, margin, context.width, context.height, context.restitution ?? 1);
  },
  update(ctx, dt) {
    // 可选的模拟钩子：场景环境时间随固定步累积
    this.envTime += dt;
  },
  drawBackdrop() {},
  drawForeground() {}
};

function createExtendedRegistries() {
  const characterRegistry = createCharacterRegistry();
  characterRegistry.register(dummyDefinition);
  characterRegistry.register(echoDefinition);
  const arenaRegistry = createArenaRegistry();
  arenaRegistry.register(ringArena);
  return { characterRegistry, arenaRegistry };
}

test('扩展注册：角色菜单与场景菜单自动包含临时角色/场景，默认注册表不被污染', () => {
  const { characterRegistry, arenaRegistry } = createExtendedRegistries();
  const characterOptions = buildMenuOptions(characterRegistry);
  const arenaOptions = buildMenuOptions(arenaRegistry);
  const charIds = characterOptions.map((o) => o.value);
  const arenaIds = arenaOptions.map((o) => o.value);
  assert.deepEqual(charIds.slice(0, 2), ['vampire', 'magician'], '正式角色仍排在最前');
  assert.ok(charIds.includes('echo'));
  const echoOption = characterOptions.find((o) => o.value === 'echo');
  assert.equal(echoOption.label, '回响哨兵 · 近战', '未声明 basicAttack.mode 的新角色默认近战');
  assert.equal(echoOption.role, 'melee');
  assert.match(echoOption.title, /近战普攻：4 点伤害 \/ 0\.65 秒冷却/);
  assert.match(echoOption.title, /扩展性测试/);
  assert.deepEqual(arenaIds.slice(0, 1), ['square']);
  assert.ok(arenaIds.includes('ring'));
  assert.equal(arenaOptions.find((o) => o.value === 'ring').label, '回音圆场');

  // 直接创建的独立菜单仍只有正式内容（未修改全局默认注册表）
  const defaultIds = buildMenuOptions(createCharacterRegistry()).map((o) => o.value);
  assert.deepEqual(defaultIds.slice(0, 2), ['vampire', 'magician']);
  assert.equal(defaultIds.length, 17);
  assert.equal(defaultIds.includes('echo'), false);
  assert.equal(defaultIds.includes('dummy'), false);
  assert.deepEqual(buildMenuOptions(createArenaRegistry()).map((o) => o.value), ['square']);
});

test('扩展角色：核心按契约驱动临时角色的独立状态、技能、投射物与 HUD 冷却', () => {
  const { characterRegistry, arenaRegistry } = createExtendedRegistries();
  const config = createConfig({
    characters: {
      echo: {
        maxHp: 120,
        radius: 26,
        skill: { damage: 9, initialCooldown: 0.1 }
      }
    }
  });
  const sim = new BattleSimulation({
    seed: 501,
    fighterIds: ['dummy', 'echo'],
    arenaId: 'square',
    config,
    characterRegistry,
    arenaRegistry
  });
  const [dummy, echo] = sim.entities;
  freezeEntity(dummy);
  freezeEntity(echo);
  dummy.x = 150;
  dummy.y = 320;
  echo.x = 490;
  echo.y = 320;
  assert.equal(echo.maxHp, 120, '集中配置覆盖角色默认值');
  assert.equal(echo.radius, 26);
  assert.equal(echo.name, '回响哨兵');
  assert.equal(echo.state.pulses, 0);

  // 首次施法 0.1 秒 = 12 步
  for (let i = 0; i < 11; i += 1) sim.step();
  assert.equal(eventsOf(sim, 'cast').length, 0);
  sim.step();
  assert.equal(eventsOf(sim, 'cast').length, 1);
  closeTo(assert, eventsOf(sim, 'cast')[0].time, 0.1, 1e-9);
  assert.equal(echo.state.pulses, 1);
  assert.equal(sim.projectiles.length, 1);
  assert.equal(sim.projectiles[0].kind, 'echoOrb');
  closeTo(assert, sim.projectiles[0].speed, 360, 1e-9);
  assert.equal(getSkillHud(echo).state, 'cooldown');
  closeTo(assert, getSkillHud(echo).cooldown, 0.9, 1e-9);

  sim.runToEnd();
  assert.equal(sim.result.reason, 'knockout');
  assert.equal(sim.result.winnerId, echo.id);
  const castEvents = eventsOf(sim, 'cast');
  assert.ok(castEvents.length >= 5);
  const orbHits = eventsOf(sim, 'hit', { kind: 'echoOrb' });
  assert.ok(orbHits.length >= 5, '临时角色的投射物应通过通用战斗 API 造成伤害');
  assert.equal(orbHits.every((e) => e.sourceId === echo.id && e.targetId === dummy.id), true);
  const orbDamages = eventsOf(sim, 'damage', { kind: 'echoOrb' });
  assert.equal(orbDamages.length, orbHits.length);
  assert.ok(orbDamages.every((e) => e.amount === 9 || e.hpAfter === 0));
  assert.equal(dummy.hp, 0);
  assert.equal(sim.projectiles.length, 0);
  assert.equal(sim.entities[1].statuses.length, 0);
});

test('扩展场景：圆形边界、出生点、更新钩子与抓取摆放均由场景契约接入核心', () => {
  const { characterRegistry, arenaRegistry } = createExtendedRegistries();
  ringArena.envTime = 0;
  const config = createConfig();
  for (const seed of [2026, 42, 77]) {
    const sim = new BattleSimulation({
      seed,
      fighterIds: ['vampire', 'echo'],
      arenaId: 'ring',
      config,
      characterRegistry,
      arenaRegistry
    });
    assert.equal(sim.arena.id, 'ring');
    assert.equal(sim.width, 640);
    const start = sim.events.all()[0];
    assert.equal(start.type, 'battleStart');
    assert.equal(start.arenaId, 'ring');
    assert.equal(start.arenaName, '回音圆场');
    assert.deepEqual(start.fighterIds, ['vampire', 'echo']);
    assert.equal(start.fighters[1].characterId, 'echo');
    assert.ok(sim.entities.some((e) => e.characterId === 'vampire'));
    assert.ok(sim.entities.some((e) => e.characterId === 'echo'));
    const beforeEnv = ringArena.envTime;

    let steps = 0;
    while (!sim.finished && steps < 15000) {
      sim.step();
      steps += 1;
      for (const entity of sim.entities) {
        if (!entity.alive) continue;
        const dist = Math.hypot(entity.x - 320, entity.y - 320);
        assert.ok(
          dist <= RING_RADIUS - entity.radius + 2e-3,
          `seed ${seed}: 圆形边界越界 entity=${entity.id} dist=${dist.toFixed(3)} limit=${RING_RADIUS - entity.radius}`
        );
      }
      for (const projectile of sim.projectiles) {
        const dist = Math.hypot(projectile.x - 320, projectile.y - 320);
        assert.ok(
          dist <= RING_RADIUS - (projectile.wallRadius ?? projectile.hitRadius) + 2e-3,
          `seed ${seed}: 投射物越过圆形边界 dist=${dist.toFixed(3)}`
        );
      }
    }
    assert.equal(sim.finished, true, `seed ${seed}: 对局应在步数上限内结束`);
    assert.ok(['knockout', 'timeout'].includes(sim.result.reason));
    assert.ok(sim.result.duration <= config.simulation.maxMatchTime + 1e-6);
    assert.equal(eventsOf(sim, 'battleStart')[0].arenaId, 'ring');
    closeTo(assert, ringArena.envTime - beforeEnv, sim.time, config.simulation.fixedDt * 1.5, '场景 update 钩子应随每个固定步执行');
    sim.runToEnd();
    assert.equal(sim.projectiles.length, 0);
    for (const entity of sim.entities) assert.equal(entity.statuses.length, 0);
  }
});

test('扩展场景下抓取贴边摆放在圆形场地内仍保持接触距离且不越界', () => {
  const { characterRegistry, arenaRegistry } = createExtendedRegistries();
  const sim = new BattleSimulation({
    seed: 9,
    fighterIds: ['vampire', 'dummy'],
    arenaId: 'ring',
    config: createConfig(),
    characterRegistry,
    arenaRegistry
  });
  const [vampire, target] = sim.entities;
  freezeEntity(vampire);
  freezeEntity(target);
  // 把双方放到圆形场地右上边界附近（半径 245 与 275，均合法），
  // 尖牙朝向边界。若不借助场景约束，按中点摆放目标会到半径约 283 而越界。
  const dirX = Math.SQRT1_2;
  const dirY = -Math.SQRT1_2;
  vampire.x = 320 + dirX * 245;
  vampire.y = 320 + dirY * 245;
  vampire.facing = Math.atan2(dirY, dirX);
  target.x = 320 + dirX * 275;
  target.y = 320 + dirY * 275;
  assert.ok(Math.hypot(vampire.x - 320, vampire.y - 320) < RING_RADIUS - vampire.radius);
  assert.ok(Math.hypot(target.x - 320, target.y - 320) < RING_RADIUS - target.radius);
  // 核心应借助场景约束把咬合对沿原方向摆放到合法位置
  sim.step();
  assert.equal(target.statuses.length, 1, '尖牙接触应触发咬合');
  const limitV = RING_RADIUS - vampire.radius;
  const limitT = RING_RADIUS - target.radius;
  const distV = Math.hypot(vampire.x - 320, vampire.y - 320);
  const distT = Math.hypot(target.x - 320, target.y - 320);
  assert.ok(distV <= limitV + 2e-3, `吸血鬼在圆形边界内 dist=${distV}, limit=${limitV}`);
  assert.ok(distT <= limitT + 2e-3, `目标在圆形边界内 dist=${distT}, limit=${limitT}`);
  const hold = Math.hypot(target.x - vampire.x, target.y - vampire.y);
  closeTo(assert, hold, configSkillHold(), 5e-3, '贴边抓取仍保持配置的接触距离');
  closeTo(assert, distT, limitT, 5e-3, '目标应被摆放到圆形边界内侧');
  closeTo(assert, distV, RING_RADIUS - configSkillHold() - vampire.radius, 5e-3, '吸血鬼应沿同一方向退到合法位置');
  assert.equal(vampire.vx, 0);
  assert.equal(target.vx, 0);
});

function configSkillHold() {
  return createConfig().characters.vampire.skill.holdDistance;
}
