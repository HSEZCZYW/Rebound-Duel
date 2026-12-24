import { EPS } from '../physics/circles.js';

/**
 * 通用状态/控制管理器。
 * 状态可阻止移动、阻止开始主动技能、钉住施加者（抓取），
 * 并支持周期结算（onTick）与到期回调（onExpire）。
 */
export class StatusManager {
  constructor(sim) {
    this.sim = sim;
    this.seq = 0;
  }

  apply(target, spec = {}) {
    const sim = this.sim;
    if (!target || !target.alive || sim.finished) return null;
    // 状态/控制/抓取只适用于主战角色；可受击召唤物仅共享生命与受击接口。
    if (target.isSummon || !Array.isArray(target.statuses)) return null;
    if (!spec.type || !spec.label) {
      throw new TypeError('状态必须包含 type 与 label');
    }
    const duration = Number(spec.duration);
    if (!(duration > 0)) throw new RangeError('状态持续时间必须大于 0');
    const tickInterval = Number(spec.tickInterval ?? 0);
    const hasTick = tickInterval > 0 && typeof spec.onTick === 'function';
    const ticksTotal = hasTick
      ? spec.ticksTotal ?? Math.floor(duration / tickInterval + 1e-9)
      : 0;

    const status = {
      id: `status-${++this.seq}`,
      type: spec.type,
      label: spec.label,
      sourceId: spec.sourceId ?? null,
      targetId: target.id,
      duration,
      remaining: duration,
      elapsed: 0,
      tickInterval,
      ticksTotal,
      ticksDone: 0,
      preventsMovement: Boolean(spec.preventsMovement),
      preventsSkills: Boolean(spec.preventsSkills),
      control: Boolean(spec.control),
      pinsSource: Boolean(spec.pinsSource),
      // 通用状态能力：角色模块通过配置声明，核心只做统一结算。
      moveMultiplier: Number.isFinite(Number(spec.moveMultiplier)) && Number(spec.moveMultiplier) > 0
        ? Number(spec.moveMultiplier)
        : 1,
      speedCapMultiplier: Number.isFinite(Number(spec.speedCapMultiplier)) && Number(spec.speedCapMultiplier) > 0
        ? Number(spec.speedCapMultiplier)
        : 1,
      invulnerable: Boolean(spec.invulnerable),
      damageTakenMultiplier: Number.isFinite(Number(spec.damageTakenMultiplier))
        && Number(spec.damageTakenMultiplier) >= 0
        && Number(spec.damageTakenMultiplier) <= 1
        ? Number(spec.damageTakenMultiplier)
        : 1,
      color: typeof spec.color === 'string' ? spec.color : null,
      data: spec.data ?? {},
      onTick: hasTick ? spec.onTick : null,
      onExpire: typeof spec.onExpire === 'function' ? spec.onExpire : null,
      onRemove: typeof spec.onRemove === 'function' ? spec.onRemove : null,
      onDamageResolved: typeof spec.onDamageResolved === 'function' ? spec.onDamageResolved : null,
      removed: false
    };
    target.statuses.push(status);
    sim.emit('statusApply', {
      statusId: status.id,
      statusType: status.type,
      label: status.label,
      sourceId: status.sourceId,
      targetId: target.id,
      duration,
      preventsMovement: status.preventsMovement,
      preventsSkills: status.preventsSkills,
      control: status.control,
      color: status.color,
      x: target.x,
      y: target.y
    });
    return status;
  }

  update(dt) {
    const sim = this.sim;
    for (const entity of sim.entities) {
      if (!entity.alive) continue;
      // 复制一份，回调中可能移除状态或结束对局。
      for (const status of [...entity.statuses]) {
        if (status.removed) continue;
        status.elapsed += dt;
        status.remaining = Math.max(0, status.duration - status.elapsed);
        const source = status.sourceId ? sim.getEntity(status.sourceId) : null;

        while (
          !status.removed &&
          status.onTick &&
          status.ticksDone < status.ticksTotal &&
          status.elapsed + EPS >= status.tickInterval * (status.ticksDone + 1)
        ) {
          status.ticksDone += 1;
          status.onTick(sim.ctx, status, entity, source);
          if (sim.deathOccurred) break;
        }
        if (sim.deathOccurred) break;

        if (!status.removed && status.remaining <= EPS) {
          status.remaining = 0;
          if (status.onExpire) status.onExpire(sim.ctx, status, entity, source);
          if (!status.removed) this.remove(entity, status, 'expired');
        }
      }
      if (sim.deathOccurred) break;
    }
  }

  remove(target, status, reason = 'manual') {
    if (!status || status.removed) return false;
    const sim = this.sim;
    status.removed = true;
    const index = target.statuses.indexOf(status);
    if (index >= 0) target.statuses.splice(index, 1);
    const source = status.sourceId ? sim.getEntity(status.sourceId) : null;
    try {
      status.onRemove?.(sim.ctx, status, target, source, reason);
    } finally {
      sim.emit('statusRemove', {
        statusId: status.id,
        statusType: status.type,
        label: status.label,
        sourceId: status.sourceId,
        targetId: target.id,
        reason,
        x: target.x,
        y: target.y
      });
    }
    return true;
  }

  cleanupForBattleEnd() {
    const sim = this.sim;
    for (const entity of sim.entities) {
      for (const status of [...entity.statuses]) {
        this.remove(entity, status, entity.alive ? 'end' : 'death');
      }
    }
  }

  /** 实体是否因状态而无法移动（被抓取者）。 */
  isMovementBlocked(entity) {
    return entity.statuses.some((s) => s.preventsMovement && !s.removed);
  }

  /** 实体是否无法开始新的主动技能。 */
  isSkillBlocked(entity) {
    return entity.statuses.some((s) => s.preventsSkills && !s.removed);
  }

  /** 被钉住的实体：不能移动，也不参与球体碰撞。 */
  isPinned(entity, entities = this.sim.entities) {
    if (this.isMovementBlocked(entity)) return true;
    for (const other of entities) {
      for (const status of other.statuses) {
        if (status.pinsSource && !status.removed && status.sourceId === entity.id) return true;
      }
    }
    return false;
  }

  /** 被眩晕、冻结、抓取等强制控制时暂停发起普攻（冷却仍由核心计时）。 */
  isBasicAttackBlocked(entity) {
    if (this.isSkillBlocked(entity) || this.isPinned(entity)) return true;
    return entity.statuses.some(
      (s) => !s.removed && (s.control || s.preventsMovement || s.preventsSkills)
    );
  }

  getActiveControls(entity) {
    return entity.statuses.filter((s) => s.control && !s.removed);
  }

  /** 当前移动速度倍率（多个减速状态相乘，最低保留 15% 移速）。 */
  getMoveFactor(entity) {
    let factor = 1;
    for (const status of entity.statuses) {
      if (status.removed) continue;
      factor *= status.moveMultiplier;
    }
    return Math.max(0.15, Math.min(1, factor));
  }

  /** 当前速度上限倍率（冲刺类状态取最大值，默认 1）。 */
  getSpeedCapMultiplier(entity) {
    let factor = 1;
    for (const status of entity.statuses) {
      if (status.removed) continue;
      if (status.speedCapMultiplier > factor) factor = status.speedCapMultiplier;
    }
    return factor;
  }

  getDamageTakenMultiplier(entity) {
    let factor = 1;
    for (const status of entity.statuses) {
      if (status.removed) continue;
      factor *= status.damageTakenMultiplier;
    }
    return Math.max(0, Math.min(1, factor));
  }

  isInvulnerable(entity) {
    return entity.statuses.some((s) => s.invulnerable && !s.removed);
  }

  notifyDamageResolved(target, source, rawAmount, appliedAmount, meta = {}) {
    for (const status of [...target.statuses]) {
      if (status.removed || !status.onDamageResolved) continue;
      status.onDamageResolved(this.sim.ctx, status, target, source, rawAmount, appliedAmount, meta);
    }
  }
}
