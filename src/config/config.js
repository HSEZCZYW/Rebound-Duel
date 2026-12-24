import { DEFAULT_CONFIG } from './defaults.js';

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function deepClone(value) {
  if (Array.isArray(value)) return value.map(deepClone);
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value)) out[key] = deepClone(value[key]);
    return out;
  }
  return value;
}

/** 用 override 覆盖 base，返回全新对象；不修改入参。数组整体替换。 */
export function deepMerge(base, override) {
  const out = deepClone(base);
  if (!isPlainObject(override)) return out;
  for (const key of Object.keys(override)) {
    const value = override[key];
    if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = deepMerge(out[key], value);
    } else {
      out[key] = deepClone(value);
    }
  }
  return out;
}

export function createConfig(overrides = {}) {
  return deepMerge(DEFAULT_CONFIG, overrides);
}

/** 角色实际配置 = 角色定义自带的回退默认值 + 集中配置覆盖。 */
export function resolveCharacterConfig(definition, config) {
  const override = config?.characters?.[definition.id] ?? {};
  return deepMerge(definition.defaults ?? {}, override);
}

export function resolveArenaConfig(definition, config) {
  const override = config?.arenas?.[definition.id] ?? {};
  return deepMerge(definition.defaults ?? {}, override);
}

/** 归一化普攻定位：只有显式声明 ranged 才使用远程模板，其余（含旧角色）默认近战。 */
export function normalizeBasicAttackMode(mode) {
  return mode === 'ranged' ? 'ranged' : 'melee';
}

/**
 * 通用普攻配置 = 定位模板 + 角色覆盖（characterConfig.basicAttack）。
 * - 近战模板：config.combat.basicAttack（默认 mode = 'melee'）；
 * - 远程模板：config.combat.basicAttack 叠加 config.combat.rangedBasicAttack，
 *   再由角色覆盖（mode / visual / color 等）。
 * 新角色无需声明即可获得近战普攻；声明 basicAttack.mode = 'ranged' 即获得
 * 带射程、速度、碰撞半径与寿命的真实投射物普攻。
 */
export function resolveBasicAttackConfig(characterConfig, config) {
  const base = config?.combat?.basicAttack ?? {};
  const override = characterConfig?.basicAttack ?? {};
  const mode = normalizeBasicAttackMode(override.mode ?? base.mode);
  const template = mode === 'ranged'
    ? deepMerge(base, config?.combat?.rangedBasicAttack ?? {})
    : base;
  const resolved = deepMerge(template, override);
  resolved.mode = mode;
  return resolved;
}
