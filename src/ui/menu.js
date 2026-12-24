import { createConfig, resolveBasicAttackConfig, resolveCharacterConfig } from '../config/config.js';

const DEFAULT_MENU_CONFIG = createConfig();

function formatBasicNumber(value) {
  const num = Number(value) || 0;
  const rounded = Math.round(num * 100) / 100;
  return String(rounded);
}

/** 解析角色定位与普攻摘要，供角色选择菜单、HUD 与说明共用。 */
export function describeCharacterRole(definition, config = DEFAULT_MENU_CONFIG) {
  const cfg = config ?? DEFAULT_MENU_CONFIG;
  const resolved = resolveCharacterConfig(definition, cfg);
  const basic = resolveBasicAttackConfig(resolved, cfg);
  const mode = basic.mode === 'ranged' ? 'ranged' : 'melee';
  const roleLabel = mode === 'ranged' ? '远程' : '近战';
  const damageText = formatBasicNumber(basic.damage);
  const cooldownText = formatBasicNumber(basic.cooldown);
  return {
    mode,
    roleLabel,
    basicAttack: basic,
    attackText: `${roleLabel}普攻：${damageText} 点伤害 / ${cooldownText} 秒冷却`
  };
}

/**
 * 从任意定义注册表生成界面下拉菜单选项。
 * 角色菜单、场景菜单都使用这一函数，新增注册项会自动出现。
 * 传入配置时按集中配置解析每个角色的近战/远程定位与普攻摘要；
 * 未声明 basicAttack.mode 的旧角色默认近战。
 */
export function buildMenuOptions(registry, config = null) {
  const cfg = config ?? DEFAULT_MENU_CONFIG;
  return registry.list().map((definition, index) => {
    const isCharacter = Boolean(
      definition.defaults?.skill ||
      definition.defaults?.basicAttack ||
      config?.characters?.[definition.id]
    );
    if (!isCharacter) {
      return {
        value: definition.id,
        label: definition.name,
        title: definition.title ?? definition.description ?? '',
        description: definition.description ?? '',
        order: index
      };
    }
    const role = describeCharacterRole(definition, cfg);
    const description = definition.description ?? '';
    return {
      value: definition.id,
      label: `${definition.name} · ${role.roleLabel}`,
      title: `${definition.title ?? definition.name} · ${role.roleLabel} · ${role.attackText}`,
      description: description ? `${description}（${role.attackText}）` : role.attackText,
      order: index,
      role: role.mode,
      roleLabel: role.roleLabel,
      basicAttack: {
        mode: role.mode,
        damage: role.basicAttack.damage,
        cooldown: role.basicAttack.cooldown
      }
    };
  });
}

export function fillSelectOptions(select, options) {
  select.innerHTML = '';
  for (const option of options) {
    const node = document.createElement('option');
    node.value = option.value;
    node.textContent = option.label;
    if (option.title) node.title = option.title;
    select.append(node);
  }
}
