export function formatTime(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const totalTenths = Math.floor(safe * 10 + 1e-6);
  const minutes = Math.floor(totalTenths / 600);
  const secs = Math.floor(totalTenths / 10) % 60;
  const tenths = totalTenths % 10;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

/** 生命值显示：整数直接显示，非整数精确保留最多两位小数（不向上取整）。 */
export function formatHp(value) {
  const safe = Math.max(0, Number(value) || 0);
  const rounded = Math.round(safe * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return String(Math.round(rounded));
  return String(rounded);
}

/** 伤害/治疗数字显示：整数直接显示，小数精确保留最多两位（如 0.75、1.5），不向上取整。 */
export function formatAmount(value) {
  const safe = Math.abs(Number(value) || 0);
  const rounded = Math.round(safe * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return String(Math.round(rounded));
  return String(rounded);
}

export function formatCooldown(value) {
  return Math.max(0, Number(value) || 0).toFixed(1);
}
