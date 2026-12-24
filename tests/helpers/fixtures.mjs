import { createConfig } from '../../src/config/config.js';
import { BattleSimulation } from '../../src/core/simulation.js';
import { createCharacterRegistry } from '../../src/characters/registry.js';
import { createArenaRegistry } from '../../src/arenas/registry.js';

/** 测试用木桩角色：不移动、不施法，仅用于承接伤害或作为目标。 */
export const dummyDefinition = {
  id: 'dummy',
  name: '测试木桩',
  color: '#58c7f0',
  accent: '#e0f7ff',
  defaults: {
    maxHp: 100,
    radius: 24,
    speed: 1,
    mass: 1,
    skill: { name: '无' }
  },
  createState() {
    return {};
  },
  draw() {}
};

/** 无边界测试场景：用于单独验证投射物寿命/命中而不受墙壁影响。 */
export const openArena = {
  id: 'open',
  name: '无边界测试场',
  description: '测试用无边界场景',
  width: 2000,
  height: 2000,
  defaults: { width: 2000, height: 2000 },
  spawnPoints: [
    { x: 400, y: 1000 },
    { x: 1600, y: 1000 }
  ],
  constrainBall() {
    return false;
  },
  constrainProjectile() {
    return false;
  },
  update() {}
};

export function createLabRegistries({ characters = [], arenas = [] } = {}) {
  const characterRegistry = createCharacterRegistry();
  characterRegistry.register(dummyDefinition);
  for (const def of characters) characterRegistry.register(def);
  const arenaRegistry = createArenaRegistry();
  arenaRegistry.register(openArena);
  for (const def of arenas) arenaRegistry.register(def);
  return { characterRegistry, arenaRegistry };
}

export function makeLabSim({
  seed = 1234,
  fighterIds = ['vampire', 'magician'],
  arenaId = 'square',
  overrides = {},
  characters = [],
  arenas = []
} = {}) {
  const config = createConfig(overrides);
  const { characterRegistry, arenaRegistry } = createLabRegistries({ characters, arenas });
  const sim = new BattleSimulation({
    seed,
    fighterIds,
    arenaId,
    config,
    characterRegistry,
    arenaRegistry
  });
  return { sim, config, characterRegistry, arenaRegistry };
}

export function freezeEntity(entity) {
  entity.baseSpeed = 0;
  entity.vx = 0;
  entity.vy = 0;
}

export function stepUntil(sim, predicate, maxSteps = 5000) {
  let steps = 0;
  while (steps < maxSteps) {
    if (predicate(sim)) return steps;
    if (sim.finished) return steps;
    sim.step();
    steps += 1;
  }
  throw new Error(`stepUntil 超过 ${maxSteps} 步仍未满足条件`);
}

export function eventsOf(sim, type, extra = {}) {
  return sim.events.all().filter((event) => {
    if (event.type !== type) return false;
    for (const [key, value] of Object.entries(extra)) {
      if (event[key] !== value) return false;
    }
    return true;
  });
}

export function approx(actual, expected, tolerance = 1e-9) {
  return Math.abs(actual - expected) <= tolerance;
}

export function closeTo(assert, actual, expected, tolerance = 1e-9, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message || '数值不接近'}：actual=${actual}, expected=${expected}, tol=${tolerance}`
  );
}
