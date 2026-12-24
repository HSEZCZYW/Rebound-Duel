import { clamp } from '../physics/circles.js';

/**
 * 根据角色运行时状态生成 HUD 技能行的显示数据。
 * 与 DOM 解耦，便于单元测试。
 */
export function getSkillHud(entity) {
  const cooldownMax = Math.max(0, Number(entity.definition.getCooldownDuration?.(entity.config) ?? 0));
  const cooldown = Math.max(0, Number(entity.cooldown) || 0);
  // 可选角色级 HUD 钩子：角色模块按自身运行时状态描述真实技能状态（护盾、就绪窗口等）。
  const custom = typeof entity.definition?.getSkillHud === 'function'
    ? entity.definition.getSkillHud(entity, { cooldown, cooldownMax })
    : null;
  const grab = entity.state?.activeGrab;
  if (grab && grab.status && !grab.status.removed && grab.status.remaining > 0) {
    const total = grab.status.ticksTotal || 0;
    return {
      state: 'active',
      label: total > 0 ? `咬合中 · ${grab.status.ticksDone}/${total}` : '咬合中',
      fill: total > 0 ? clamp(grab.status.ticksDone / total, 0, 1) : 1,
      cooldown,
      cooldownMax
    };
  }
  const controlled = entity.statuses.some((s) => s.preventsSkills && !s.removed);
  if (controlled) {
    return {
      state: 'controlled',
      label: '受控 · 暂停技能',
      fill: cooldownMax > 0 ? clamp(cooldown / cooldownMax, 0, 1) : 0,
      cooldown,
      cooldownMax
    };
  }
  if (custom && typeof custom === 'object') {
    return {
      state: custom.state ?? 'ready',
      label: custom.label ?? '就绪',
      fill: Number.isFinite(custom.fill) ? clamp(custom.fill, 0, 1) : 1,
      cooldown: Number.isFinite(custom.cooldown) ? custom.cooldown : cooldown,
      cooldownMax: Number.isFinite(custom.cooldownMax) ? custom.cooldownMax : cooldownMax
    };
  }
  if (cooldownMax > 0 && cooldown > 0.015) {
    return {
      state: 'cooldown',
      label: `冷却 ${cooldown.toFixed(1)}s`,
      fill: clamp(cooldown / cooldownMax, 0, 1),
      cooldown,
      cooldownMax
    };
  }
  return { state: 'ready', label: '就绪', fill: 1, cooldown, cooldownMax };
}

/**
 * 通用普攻行显示数据：伤害值与独立冷却状态，与技能行分开。
 */
export function getBasicAttackHud(entity) {
  const config = entity?.basicAttack ?? entity?.config?.basicAttack ?? {};
  const mode = config.mode === 'ranged' ? 'ranged' : 'melee';
  const roleLabel = mode === 'ranged' ? '远程' : '近战';
  const damage = Math.max(0, Number(config.damage) || 0);
  const cooldownMax = Math.max(0, Number(config.cooldown) || 0);
  const cooldown = Math.max(0, Number(entity?.basicCooldown) || 0);
  const statuses = Array.isArray(entity?.statuses) ? entity.statuses : [];
  const controlled = statuses.some(
    (s) => !s.removed && (s.control || s.preventsSkills || s.preventsMovement)
  );
  if (controlled) {
    return {
      state: 'controlled',
      label: '受控',
      mode,
      roleLabel,
      damage,
      fill: cooldownMax > 0 ? clamp(cooldown / cooldownMax, 0, 1) : 0,
      cooldown,
      cooldownMax
    };
  }
  if (cooldownMax > 0 && cooldown > 0.015) {
    return {
      state: 'cooldown',
      label: `冷却 ${cooldown.toFixed(1)}s`,
      mode,
      roleLabel,
      damage,
      fill: clamp(cooldown / cooldownMax, 0, 1),
      cooldown,
      cooldownMax
    };
  }
  return {
    state: 'ready',
    label: '就绪',
    mode,
    roleLabel,
    damage,
    fill: 1,
    cooldown,
    cooldownMax
  };
}
