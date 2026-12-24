const MAX_FIELDS = 128;

/**
 * 通用场地实体系统：管理有寿命、归属角色的战场对象
 * （炸弹、炮塔、陷阱、蜂群、回旋镖、护盾、落雷预警等）。
 * 核心只负责生命周期、归属清理与投射物拦截钩子，具体行为在角色模块中。
 */
export class FieldSystem {
  constructor(sim) {
    this.sim = sim;
    this.items = [];
    this.seq = 0;
  }

  spawn(spec) {
    const sim = this.sim;
    if (sim.finished) return null;
    if (!spec || typeof spec !== 'object') throw new TypeError('场地实体定义必须是对象');
    if (!spec.sourceId) throw new TypeError('场地实体必须包含 sourceId');
    const lifetime = Number(spec.lifetime);
    if (!(lifetime > 0) || !Number.isFinite(lifetime)) {
      throw new RangeError('场地实体 lifetime 必须大于 0');
    }
    if (this.items.filter((f) => !f.dead).length >= MAX_FIELDS) return null;
    // 可选「可受击召唤物」能力：提供 maxHp 即接入通用受击/伤害接口。
    // 任何未来召唤物都可以复用同一套生命值、归属、受击与清理规则。
    const maxHpRaw = Number(spec.maxHp);
    const damageable = spec.damageable === true || (Number.isFinite(maxHpRaw) && maxHpRaw > 0);
    if (damageable && (!Number.isFinite(maxHpRaw) || maxHpRaw <= 0)) {
      throw new RangeError('可受击场地实体 maxHp 必须大于 0');
    }
    const maxHp = damageable ? maxHpRaw : 0;
    const initialHp = damageable
      ? Math.max(0, Math.min(maxHp, Number.isFinite(Number(spec.hp)) ? Number(spec.hp) : maxHp))
      : 0;
    const owner = sim.getEntity(spec.sourceId);
    const field = {
      id: `field-${++this.seq}`,
      kind: spec.kind ?? 'field',
      sourceId: spec.sourceId,
      ownerId: spec.sourceId,
      team: spec.team ?? owner?.slot ?? null,
      ownerSlot: owner?.slot ?? null,
      x: Number(spec.x) || 0,
      y: Number(spec.y) || 0,
      vx: Number(spec.vx) || 0,
      vy: Number(spec.vy) || 0,
      radius: Number(spec.radius) > 0 ? Number(spec.radius) : 1,
      age: 0,
      lifetime,
      damageable,
      isSummon: damageable,
      entityType: damageable ? 'summon' : 'field',
      maxHp,
      hp: initialHp,
      alive: damageable ? initialHp > 0 : false,
      data: spec.data ?? {},
      dead: false,
      // 与投射物一致：本步生成的对象从下一步才推进与计时。
      spawnStep: sim.steps,
      onUpdate: typeof spec.onUpdate === 'function' ? spec.onUpdate : null,
      onExpire: typeof spec.onExpire === 'function' ? spec.onExpire : null,
      onRemove: typeof spec.onRemove === 'function' ? spec.onRemove : null,
      onInterceptProjectile: typeof spec.onInterceptProjectile === 'function'
        ? spec.onInterceptProjectile
        : null,
      onBlock: typeof spec.onBlock === 'function' ? spec.onBlock : null,
      onDeath: typeof spec.onDeath === 'function' ? spec.onDeath : null
    };
    this.items.push(field);
    sim.emit('fieldSpawn', {
      fieldId: field.id,
      fieldKind: field.kind,
      sourceId: field.sourceId,
      ownerId: field.ownerId,
      team: field.team,
      targetType: field.entityType,
      damageable: field.damageable,
      x: field.x,
      y: field.y,
      radius: field.radius,
      hp: field.hp,
      maxHp: field.maxHp,
      lifetime: field.lifetime
    });
    return field;
  }

  update(dt) {
    const sim = this.sim;
    if (sim.finished) return;
    for (const field of [...this.items]) {
      if (field.dead) continue;
      if (field.spawnStep === sim.steps) continue;
      field.age += dt;
      const owner = sim.getEntity(field.sourceId);
      if (!owner || !owner.alive) {
        this.remove(field, 'ownerDead');
        continue;
      }
      if (field.onUpdate) field.onUpdate(sim.ctx, field, dt);
      if (sim.deathOccurred) break;
      if (!field.dead && field.age + 1e-9 >= field.lifetime) {
        this.expire(field, 'lifetime');
        if (sim.deathOccurred) break;
      }
    }
    if (!sim.deathOccurred) this.items = this.items.filter((f) => !f.dead);
  }

  expire(field, reason = 'lifetime') {
    if (!field || field.dead) return false;
    const sim = this.sim;
    field.dead = true;
    field.alive = false;
    try {
      field.onExpire?.(sim.ctx, field, reason);
    } finally {
      sim.emit('fieldExpire', {
        fieldId: field.id,
        fieldKind: field.kind,
        sourceId: field.sourceId,
        reason,
        x: field.x,
        y: field.y
      });
      field.onRemove?.(sim.ctx, field, reason);
    }
    return true;
  }

  remove(field, reason = 'manual') {
    if (!field || field.dead) return false;
    const sim = this.sim;
    field.dead = true;
    field.alive = false;
    try {
      field.onRemove?.(sim.ctx, field, reason);
    } finally {
      sim.emit('fieldRemove', {
        fieldId: field.id,
        fieldKind: field.kind,
        sourceId: field.sourceId,
        reason,
        x: field.x,
        y: field.y
      });
    }
    return true;
  }

  /**
   * 可受击召唤物生命归零：立即失效、移出有效目标与数量统计，并发出死亡/消散事件。
   * 不会触发主战角色死亡或对战结束。
   */
  kill(field, { source = null, reason = 'killed', meta = {} } = {}) {
    if (!field || field.dead) return false;
    const sim = this.sim;
    field.dead = true;
    field.alive = false;
    field.hp = 0;
    try {
      field.onDeath?.(sim.ctx, field, { source, reason, meta });
      field.onRemove?.(sim.ctx, field, reason);
    } finally {
      sim.emit('fieldRemove', {
        fieldId: field.id,
        fieldKind: field.kind,
        sourceId: field.sourceId,
        ownerId: field.ownerId,
        targetType: field.entityType,
        reason,
        x: field.x,
        y: field.y
      });
      sim.emit('summonDeath', {
        sourceId: source?.id ?? null,
        killerId: source?.id ?? null,
        ownerId: field.ownerId,
        team: field.team,
        targetId: field.id,
        fieldId: field.id,
        fieldKind: field.kind,
        targetType: 'summon',
        attackType: meta.attackType ?? null,
        kind: meta.kind ?? null,
        skillId: meta.skillId ?? null,
        x: field.x,
        y: field.y,
        radius: field.radius,
        color: meta.color ?? field.data?.color ?? null
      });
      this.items = this.items.filter((f) => !f.dead);
    }
    return true;
  }

  list() {
    return this.items.filter((f) => !f.dead);
  }

  /** 在投射物连续扫掠路径上查找拦截它的场地实体（例如护盾）。 */
  interceptProjectile(projectile, p0, p1) {
    const sim = this.sim;
    for (const field of this.items) {
      if (field.dead || !field.onInterceptProjectile) continue;
      if (projectile.sourceId === field.sourceId) continue;
      const hit = field.onInterceptProjectile(sim.ctx, field, projectile, p0, p1);
      if (!hit) continue;
      const x = Number.isFinite(hit.x) ? hit.x : p0.x;
      const y = Number.isFinite(hit.y) ? hit.y : p0.y;
      return { field, x, y };
    }
    return null;
  }

  clear() {
    for (const field of this.items) {
      if (field.dead) continue;
      field.dead = true;
      field.alive = false;
      field.onRemove?.(this.sim.ctx, field, 'clear');
    }
    this.items = [];
  }
}
