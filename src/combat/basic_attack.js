/**
 * 通用普攻：所有主战小球通过同一机制获得普攻，不依赖任何具体角色模块。
 * - 近战（basicAttack.mode = 'melee'，默认）：与敌对主球或可受击召唤物进入
 *   「半径之和 + reach」的接触范围时触发，每次只结算一次伤害；
 * - 远程（basicAttack.mode = 'ranged'）：朝射程内敌人自动瞄准发射单个真实投射物，
 *   由 ProjectileSystem 负责飞行/命中/护盾拦截/寿命，命中时才结算伤害与命中统计；
 * - 冷却独立于角色主动技能（entity.basicCooldown），由固定步核心递减；
 * - 施加眩晕/抓取等强制控制时暂停发起普攻；已发射的远程弹道照常运动；
 * - 远程普攻只造成基础伤害，不附带任何角色主动技能效果。
 */

function selectBasicTarget(sim, attacker, reachBonus) {
  const targets = sim.hostileTargets(attacker);
  let best = null;
  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i];
    if (!target.alive) continue;
    const dx = target.x - attacker.x;
    const dy = target.y - attacker.y;
    const distSq = dx * dx + dy * dy;
    const reach = attacker.radius + target.radius + reachBonus;
    if (distSq > reach * reach + 1e-9) continue;
    const candidate = {
      target,
      index: i,
      distSq,
      // 主战球优先于召唤物；同类按距离、再按稳定列表顺序选择。
      priority: target.isSummon ? 1 : 0
    };
    if (
      !best ||
      candidate.priority < best.priority ||
      (
        candidate.priority === best.priority &&
        (
          candidate.distSq < best.distSq - 1e-12 ||
          (Math.abs(candidate.distSq - best.distSq) <= 1e-12 && candidate.index < best.index)
        )
      )
    ) {
      best = candidate;
    }
  }
  return best ? best.target : null;
}

/** 远程普攻目标：射程内的敌对目标，主战球优先于召唤物，其次最近、再按列表顺序。 */
function selectRangedTarget(sim, attacker, range) {
  const targets = sim.hostileTargets(attacker);
  const maxDistSq = range * range;
  let best = null;
  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i];
    if (!target.alive) continue;
    const dx = target.x - attacker.x;
    const dy = target.y - attacker.y;
    const distSq = dx * dx + dy * dy;
    if (distSq > maxDistSq + 1e-9) continue;
    const candidate = {
      target,
      index: i,
      distSq,
      priority: target.isSummon ? 1 : 0
    };
    if (
      !best ||
      candidate.priority < best.priority ||
      (
        candidate.priority === best.priority &&
        (
          candidate.distSq < best.distSq - 1e-12 ||
          (Math.abs(candidate.distSq - best.distSq) <= 1e-12 && candidate.index < best.index)
        )
      )
    ) {
      best = candidate;
    }
  }
  return best ? best.target : null;
}

function applyBasicKnockbackFrom(originX, originY, target, strength) {
  if (!(strength > 0) || !target || !target.alive) return;
  const dx = target.x - originX;
  const dy = target.y - originY;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return;
  target.vx += (dx / len) * strength;
  target.vy += (dy / len) * strength;
}

function applyBasicKnockback(attacker, target, strength) {
  applyBasicKnockbackFrom(attacker.x, attacker.y, target, strength);
}

/**
 * 远程普攻投射物命中：命中和实际伤害统计只在此时更新。
 * 若 data.impactRadius > 0，则接触后产生一次小范围爆炸：主目标与范围内
 * 其他敌对目标（含可受击召唤物）各结算一次 basic 伤害，同一对象绝不重复。
 */
function resolveBasicProjectileHit(hitCtx, projectile, target, hitPoint) {
  const owner = hitCtx.getEntity(projectile.sourceId);
  if (!owner || !target || !target.alive) return;
  const data = projectile.data ?? {};
  const damage = Math.max(0, Number(data.damage) || 0);
  if (!(damage > 0)) return;
  const impactRadius = Math.max(0, Number(data.impactRadius) || 0);
  const victims = [target];
  if (impactRadius > 0) {
    for (const candidate of hitCtx.hostileTargets(owner)) {
      if (!candidate || !candidate.alive || candidate.id === target.id) continue;
      const dist = Math.hypot(candidate.x - hitPoint.x, candidate.y - hitPoint.y);
      if (dist <= impactRadius + candidate.radius * 0.5 + 1e-9) victims.push(candidate);
    }
  }
  let anyDealt = false;
  for (const victim of victims) {
    if (!victim.alive) continue;
    const targetType = victim.isSummon ? 'summon' : 'fighter';
    const ownerId = victim.isSummon ? (victim.ownerId ?? victim.sourceId ?? null) : victim.id;
    hitCtx.emit('hit', {
      sourceId: owner.id,
      targetId: victim.id,
      targetType,
      ownerId,
      skillId: null,
      kind: 'basic',
      attackType: 'basic',
      label: '普攻',
      amount: damage,
      impactRadius,
      projectileId: projectile.id,
      x: hitPoint.x,
      y: hitPoint.y
    });
    const dealt = hitCtx.dealDamage(owner, victim, damage, {
      attackType: 'basic',
      kind: 'basic',
      skillId: null,
      label: '普攻',
      color: data.color ?? owner.definition?.color ?? null,
      impactRadius,
      projectileId: projectile.id
    });
    if (dealt > 0) {
      anyDealt = true;
      if (owner.stats) {
        owner.stats.basicHits += 1;
        owner.stats.basicDamage += dealt;
      }
      if (!victim.isSummon) {
        if (impactRadius > 0 && data.impactKnockback != null) {
          applyBasicKnockbackFrom(hitPoint.x, hitPoint.y, victim, Number(data.impactKnockback) || 0);
        } else {
          applyBasicKnockback(owner, victim, Number(data.knockback) || 0);
        }
      }
    }
    if (!victim.isSummon && !victim.alive) break;
  }
  if (impactRadius > 0) {
    hitCtx.emit('basicExplosion', {
      sourceId: owner.id,
      targetId: target.id,
      projectileId: projectile.id,
      kind: 'basic',
      attackType: 'basic',
      skillId: null,
      amount: damage,
      radius: impactRadius,
      color: data.color ?? owner.definition?.color ?? null,
      accent: data.accent ?? '#ffffff',
      x: hitPoint.x,
      y: hitPoint.y
    });
  }
  return anyDealt;
}

function fireRangedBasicAttack(sim, attacker, config) {
  const range = Math.max(0, Number(config.range) || 0);
  if (!(range > 0)) return false;
  const target = selectRangedTarget(sim, attacker, range);
  if (!target) return false;

  const damage = Number(config.damage);
  if (!(damage > 0)) return false;
  const hitRadius = Math.max(0.5, Number(config.hitRadius) || 5);
  const speed = Math.max(1, Number(config.speed) || 500);
  const cooldown = Math.max(0, Number(config.cooldown) || 0);
  const lifetime = Math.max(0.05, Number(config.lifetime) || range / speed);
  const muzzleOffset = Math.max(0, Number(config.muzzleOffset) || 0);
  const leadRaw = Number(config.lead);
  const lead = Number.isFinite(leadRaw) ? Math.max(0, Math.min(2, leadRaw)) : 1;

  // 自动瞄准：以目标当前位置与速度做一个飞行时间提前量；仍可能被走位/撞墙躲开。
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const dist = Math.hypot(dx, dy);
  const flight = dist / speed;
  const targetVx = Number.isFinite(target.vx) ? target.vx : 0;
  const targetVy = Number.isFinite(target.vy) ? target.vy : 0;
  const aimX = target.x + targetVx * flight * lead;
  const aimY = target.y + targetVy * flight * lead;
  let angle = Math.atan2(aimY - attacker.y, aimX - attacker.x);
  if (!Number.isFinite(angle)) angle = Math.atan2(dy, dx);
  if (!Number.isFinite(angle)) angle = attacker.facing || 0;

  const muzzle = attacker.radius + hitRadius + muzzleOffset;
  const color = config.color ?? attacker.definition?.color ?? '#fff1dc';
  const accent = config.accent ?? '#ffffff';
  const visual = config.visual ?? 'orb';
  const projectile = sim.projectileSystem.spawn({
    kind: 'basic',
    sourceId: attacker.id,
    x: attacker.x + Math.cos(angle) * muzzle,
    y: attacker.y + Math.sin(angle) * muzzle,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    speed,
    hitRadius,
    offsets: [0],
    wallRadius: hitRadius,
    lifetime,
    maxBounces: 0,
    damage: null,
    data: {
      attackType: 'basic',
      kind: 'basic',
      skillId: null,
      label: '普攻',
      mode: 'ranged',
      characterId: attacker.characterId,
      damage,
      knockback: Math.max(0, Number(config.knockback) || 0),
      impactRadius: Math.max(0, Number(config.impactRadius) || 0),
      impactKnockback: Number.isFinite(Number(config.impactKnockback))
        ? Math.max(0, Number(config.impactKnockback))
        : null,
      range,
      color,
      accent,
      visual,
      width: hitRadius * 2
    },
    onHit(hitCtx, proj, hitTarget, hitPoint) {
      resolveBasicProjectileHit(hitCtx, proj, hitTarget, hitPoint);
    }
  });
  if (!projectile) return false;

  attacker.facing = angle;
  attacker.basicCooldown = cooldown;
  // 发射时只记录攻击次数；命中与实际伤害在投射物命中时更新。
  attacker.stats.basicAttacks += 1;
  sim.emit('basicShot', {
    sourceId: attacker.id,
    characterId: attacker.characterId,
    targetId: target.id,
    projectileId: projectile.id,
    skillId: null,
    kind: 'basic',
    attackType: 'basic',
    label: '普攻',
    mode: 'ranged',
    amount: damage,
    x: attacker.x,
    y: attacker.y,
    angle,
    color,
    accent,
    visual
  });
  return true;
}

/** 在固定步的普攻判定阶段执行一次普攻扫描。 */
export function resolveBasicAttacks(sim) {
  const statuses = sim.statusManager;
  // 先快照本步可行动的攻击者，避免结算过程中死亡/控制变化造成重复触发。
  const attackers = sim.entities.filter((entity) => (
    entity.alive &&
    entity.basicCooldown <= 0 &&
    !statuses.isBasicAttackBlocked(entity) &&
    Number(entity.basicAttack?.damage) > 0
  ));

  for (const attacker of attackers) {
    if (sim.finished) break;
    if (!attacker.alive || attacker.basicCooldown > 0) continue;
    if (statuses.isBasicAttackBlocked(attacker)) continue;
    const config = attacker.basicAttack ?? {};
    const damage = Number(config.damage);
    if (!(damage > 0)) continue;

    if (config.mode === 'ranged') {
      fireRangedBasicAttack(sim, attacker, config);
      if (sim.deathOccurred) break;
      continue;
    }

    const reachBonus = Math.max(0, Number(config.reach) || 0);
    const target = selectBasicTarget(sim, attacker, reachBonus);
    if (!target) continue;

    const cooldown = Math.max(0, Number(config.cooldown) || 0);
    attacker.basicCooldown = cooldown;
    attacker.stats.basicAttacks += 1;
    const targetType = target.isSummon ? 'summon' : 'fighter';
    const ownerId = target.isSummon ? (target.ownerId ?? target.sourceId) : target.id;

    sim.emit('hit', {
      sourceId: attacker.id,
      targetId: target.id,
      targetType,
      ownerId,
      skillId: null,
      kind: 'basic',
      attackType: 'basic',
      label: '普攻',
      amount: damage,
      x: target.x,
      y: target.y
    });
    const dealt = sim.dealDamage(attacker, target, damage, {
      attackType: 'basic',
      kind: 'basic',
      label: '普攻',
      color: attacker.definition?.color ?? null
    });
    if (dealt > 0) {
      attacker.stats.basicHits += 1;
      attacker.stats.basicDamage += dealt;
      if (!target.isSummon) {
        applyBasicKnockback(attacker, target, Number(config.knockback) || 0);
      }
    }
    if (sim.deathOccurred) break;
  }
}
