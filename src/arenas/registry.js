import { Registry } from '../core/registry.js';
import { squareArena } from './square.js';

export function createArenaRegistry() {
  const registry = new Registry('场景');
  registry.register(squareArena);
  return registry;
}

/** 默认场景注册表：新增场景只需在此 register。 */
export const arenaRegistry = createArenaRegistry();
