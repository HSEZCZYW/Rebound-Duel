import {
  createConfig,
  resolveArenaConfig,
  resolveBasicAttackConfig,
  resolveCharacterConfig
} from '../config/config.js';
import { EPS, enforceSpeedBounds, resolveCircleCollision, turnToward } from '../physics/circles.js';
import { EventLog } from './events.js';
import { RNG, normalizeSeed } from './rng.js';
import { StatusManager } from '../combat/status.js';
import { ProjectileSystem } from '../combat/projectiles.js';
import { FieldSystem } from '../combat/fields.js';
import { resolveBasicAttacks } from '../combat/basic_attack.js';

const REQUIRED_REGISTRY_METHODS = ['get', 'list'];

function assertRegistry(registry, label) {
  if (!registry || REQUIRED_REGISTRY_METHODS.some((m) => typeof registry[m] !== 'function')) {
    throw new TypeError(`BattleSimulation 需要有效的 ${label} 注册表`);
  }
}

/**
 * 固定时间步的对战模拟。
 * 核心只依赖 CharacterDefinition / ArenaDefinition 契约与注入的注册表，
 * 不包含任何具体角色或场景规则。
 */
export class BattleSimulation {
  constructor({ seed, fighterIds, arenaId, config, characterRegistry, arenaRegistry }) {
    assertRegistry(characterRegistry, 'characterRegistry');
    assertRegistry(arenaRegistry, 'arenaRegistry');

    this.config = createConfig(config ?? {});
    const simCfg = this.config.simulation;
    if (!(simCfg.fixedDt > 0)) throw new RangeError('simulation.fixedDt 必须大于 0');
    if (!(simCfg.maxMatchTime > 0)) throw new RangeError('simulation.maxMatchTime 必须大于 0');

    this.seed = normalizeSeed(seed);
    this.rng = new RNG(this.seed);
    this.time = 0;
    this.steps = 0;
    this.finished = false;
    this.abandoned = false;
    this.result = null;
    this.deathOccurred = null;
    this.deathSource = null;
    this.events = new EventLog();

    this.arenaId = arenaId;
    this.arena = arenaRegistry.get(arenaId);
    this.arenaConfig = resolveArenaConfig(this.arena, this.config);
    this.width = Number(this.arenaConfig.width ?? this.arena.width);
    this.height = Number(this.arenaConfig.height ?? this.arena.height);
    if (!(this.width > 0) || !(this.height > 0)) {
      throw new RangeError(`场景 "${arenaId}" 的尺寸必须大于 0`);
    }

    if (!Array.isArray(fighterIds) || fighterIds.length < 2) {
      throw new RangeError('对战至少需要两个角色');
    }
    this.fighterIds = [...fighterIds];

    this.statusManager = new StatusManager(this);
    this.projectileSystem = new ProjectileSystem(this);
    this.fieldSystem = new FieldSystem(this);
    this.ctx = this.createContext();
    this.entities = this.createFighters(characterRegistry);

    this.emit('battleStart', {
      seed: this.seed,
      arenaId: this.arena.id,
      arenaName: this.arena.name,
      fighterIds: [...this.fighterIds],
      maxMatchTime: simCfg.maxMatchTime,
      fixedDt: simCfg.fixedDt,
      fighters: this.entities.map((e) => ({
        id: e.id,
        slot: e.slot,
        characterId: e.characterId,
        name: e.name,
        maxHp: e.maxHp,
        hp: e.hp,
        radius: e.radius,
        basicAttackMode: e.basicAttack?.mode ?? 'melee',
        x: e.x,
        y: e.y,
        vx: e.vx,
        vy: e.vy,
        facing: e.facing
      }))
    });
  }

  createFighters(characterRegistry) {
    const count = this.fighterIds.length;
    const arena = this.arena;
    let spawnPoints = typeof arena.getSpawnPoints === 'function'
      ? arena.getSpawnPoints(count, this.rng, this.arenaConfig)
      : null;
    if (!Array.isArray(spawnPoints)) spawnPoints = arena.spawnPoints;
    if (!Array.isArray(spawnPoints) || !spawnPoints.length) {
      throw new Error(`场景 "${arena.id}" 未提供出生点`);
    }

    const entities = [];
    for (let i = 0; i < count; i += 1) {
      const characterId = this.fighterIds[i];
      const definition = characterRegistry.get(characterId);
      const characterConfig = resolveCharacterConfig(definition, this.config);
      const radius = Number(characterConfig.radius);
      const maxHp = Number(characterConfig.maxHp);
      const speed = Number(characterConfig.speed);
      if (!(radius > 0) || !(maxHp > 0) || !(speed > 0)) {
        throw new RangeError(`角色 "${characterId}" 的 radius/maxHp/speed 必须大于 0`);
      }
      const spawn = spawnPoints[i % spawnPoints.length] ?? spawnPoints[0];
      const entity = {
        id: `p${i + 1}`,
        slot: i + 1,
        index: i,
        characterId: definition.id,
        definition,
        name: definition.name,
        config: characterConfig,
        radius,
        maxHp,
        hp: maxHp,
        baseSpeed: speed,
        mass: Number(characterConfig.mass) > 0 ? Number(characterConfig.mass) : 1,
        x: Number(spawn.x),
        y: Number(spawn.y),
        vx: 0,
        vy: 0,
        facing: 0,
        alive: true,
        statuses: [],
        cooldown: 0,
        basicAttack: resolveBasicAttackConfig(characterConfig, this.config),
        basicCooldown: 0,
        stats: { basicAttacks: 0, basicHits: 0, basicDamage: 0 },
        state: null
      };
      const initialBasicCooldown = Number(entity.basicAttack.initialCooldown);
      entity.basicCooldown = Number.isFinite(initialBasicCooldown) && initialBasicCooldown > 0
        ? initialBasicCooldown
        : 0;
      const initialCooldown = typeof definition.getInitialCooldown === 'function'
        ? Number(definition.getInitialCooldown(characterConfig, this.config))
        : 0;
      entity.cooldown = Number.isFinite(initialCooldown) && initialCooldown > 0 ? initialCooldown : 0;
      entity.state = typeof definition.createState === 'function'
        ? definition.createState({ characterConfig, config: this.config, entity })
        : {};
      if (entity.state == null || typeof entity.state !== 'object') {
        throw new TypeError(`角色 "${characterId}" 的 createState 必须返回对象`);
      }
      entities.push(entity);
    }

    // 初始方向：朝对手（或其余角色中心）并叠加统一 RNG 的确定性扰动。
    const jitter = Math.max(0, Number(this.config.battle.initialAimJitter) || 0);
    for (const entity of entities) {
      const others = entities.filter((o) => o !== entity);
      const targetX = others.reduce((sum, o) => sum + o.x, 0) / others.length;
      const targetY = others.reduce((sum, o) => sum + o.y, 0) / others.length;
      let aim = Math.atan2(targetY - entity.y, targetX - entity.x);
      if (!Number.isFinite(aim)) aim = 0;
      const angle = aim + this.rng.range(-jitter, jitter);
      entity.facing = angle;
      entity.vx = Math.cos(angle) * entity.baseSpeed;
      entity.vy = Math.sin(angle) * entity.baseSpeed;
      // 把出生点限制在场景边界内（若场景有边界约束）。
      this.arena.constrainBall?.(entity, entity.radius, this.arenaContext);
    }
    return entities;
  }

  get arenaContext() {
    return {
      width: this.width,
      height: this.height,
      config: this.config,
      arenaConfig: this.arenaConfig,
      restitution: this.config.simulation.wallRestitution,
      time: this.time,
      sim: this,
      onWallContact: (object, contact) => this.notifyWallContact(object, contact)
    };
  }

  /** 当前仍存活的投射物列表（只读视图，供渲染、界面与统计使用）。 */
  get projectiles() {
    return this.projectileSystem ? this.projectileSystem.items : [];
  }

  /** 当前场地实体列表（炸弹、炮塔、陷阱、蜂群等），只读视图供渲染与测试使用。 */
  get fields() {
    return this.fieldSystem ? this.fieldSystem.items : [];
  }

  emit(type, payload = {}) {
    if (type === 'hit') {
      let extra = {};
      if (payload.targetId != null) {
        const target = this.findDamageTarget(payload.targetId);
        if (target) {
          extra = {
            targetType: target.isSummon ? 'summon' : 'fighter',
            ownerId: target.isSummon ? (target.ownerId ?? target.sourceId ?? null) : target.id
          };
        }
      }
      return this.events.emit(type, {
        ...payload,
        ...extra,
        attackType: payload.attackType ?? 'skill'
      }, this.time);
    }
    if ((type === 'damage' || type === 'cast') && payload.attackType == null) {
      return this.events.emit(type, { ...payload, attackType: 'skill' }, this.time);
    }
    return this.events.emit(type, payload, this.time);
  }

  /**
   * 通用真实墙壁碰撞通知入口：场景在 constrainBall 中通过 context.onWallContact
   * 报告接触点/法线/对象与时间；核心只做校验、记录事件并转交角色可选钩子。
   */
  notifyWallContact(entity, contact = {}) {
    if (this.finished) return false;
    if (!entity || !entity.alive || !entity.definition) return false;
    if (!Array.isArray(this.entities) || !this.entities.includes(entity)) return false;
    const x = Number(contact.x);
    const y = Number(contact.y);
    const nx = Number(contact.nx);
    const ny = Number(contact.ny);
    if (![x, y, nx, ny].every(Number.isFinite)) return false;
    const payload = {
      entityId: entity.id,
      characterId: entity.characterId,
      arenaId: this.arenaId,
      x,
      y,
      nx,
      ny,
      side: typeof contact.side === 'string' ? contact.side : null,
      speed: Number.isFinite(Number(contact.speed)) ? Number(contact.speed) : 0,
      radius: Number.isFinite(Number(contact.radius)) ? Number(contact.radius) : entity.radius
    };
    this.emit('wallBounce', payload);
    const info = {
      ...payload,
      time: this.time,
      step: this.steps,
      object: entity
    };
    const handler = entity.definition.onWallContact;
    if (typeof handler === 'function') handler(this.ctx, entity, info);
    return true;
  }

  findDamageTarget(id) {
    if (id == null) return null;
    const entity = this.entities.find((e) => e.id === id);
    if (entity) return entity;
    if (this.fieldSystem) {
      return this.fieldSystem.items.find((f) => f.id === id && f.damageable) ?? null;
    }
    return null;
  }

  getEntity(id) {
    if (id == null) return null;
    return this.entities.find((e) => e.id === id) ?? null;
  }

  opponentsOf(entity) {
    return this.entities.filter((e) => e !== entity && e.alive);
  }

  /** 所有当前可受击的敌对目标：主战角色 + 可受击召唤物（字段实体）。 */
  damageTargets() {
    const targets = [];
    for (const entity of this.entities) {
      if (entity.alive) targets.push(entity);
    }
    if (this.fieldSystem) {
      for (const field of this.fieldSystem.items) {
        if (!field.dead && field.damageable && field.alive && field.hp > 0) targets.push(field);
      }
    }
    return targets;
  }

  /**
   * 共享受击目标接口的敌对判定：所有者/同阵营单位之间不能造成敌对伤害。
   * source 可以是主战实体对象或实体 ID；source 为空时视为环境伤害。
   */
  isHostile(source, target) {
    if (!target || !target.alive) return false;
    const sourceId = typeof source === 'string' ? source : source?.id ?? null;
    if (sourceId == null) return true;
    if (target.isSummon) {
      const ownerId = target.ownerId ?? target.sourceId ?? null;
      return ownerId !== sourceId;
    }
    return target.id !== sourceId;
  }

  /** 对 source 敌对的可受击目标：主战角色在前，召唤物在后，顺序稳定。 */
  hostileTargets(source, { includeSummons = true } = {}) {
    return this.damageTargets().filter((target) => (
      this.isHostile(source, target) && (includeSummons || !target.isSummon)
    ));
  }

  createContext() {
    const sim = this;
    return {
      config: sim.config,
      rng: sim.rng,
      arena: sim.arena,
      arenaWidth: sim.width,
      arenaHeight: sim.height,
      get arenaContext() {
        return sim.arenaContext;
      },
      get time() {
        return sim.time;
      },
      get finished() {
        return sim.finished;
      },
      getEntity(id) {
        return sim.getEntity(id);
      },
      opponents(entity) {
        return sim.opponentsOf(entity);
      },
      opponent(entity) {
        return sim.opponentsOf(entity)[0] ?? null;
      },
      hostileTargets(source, options) {
        return sim.hostileTargets(source, options);
      },
      damageTargets() {
        return sim.damageTargets();
      },
      isHostile(source, target) {
        return sim.isHostile(source, target);
      },
      isSkillBlocked(entity) {
        return sim.statusManager.isSkillBlocked(entity);
      },
      isMovementBlocked(entity) {
        return sim.statusManager.isMovementBlocked(entity);
      },
      isPinned(entity) {
        return sim.statusManager.isPinned(entity);
      },
      /** 让角色位置服从场景边界；返回是否发生了位移（实现非矩形场景的关键钩子）。 */
      constrainEntity(entity) {
        return Boolean(sim.arena.constrainBall?.(entity, entity.radius, sim.arenaContext));
      },
      getStatuses(entity, type) {
        return entity.statuses.filter((s) => !s.removed && (!type || s.type === type));
      },
      applyStatus(target, spec) {
        return sim.statusManager.apply(target, spec);
      },
      applyControl(source, target, spec = {}) {
        return sim.statusManager.apply(target, {
          ...spec,
          sourceId: source?.id ?? spec.sourceId ?? null,
          preventsMovement: spec.preventsMovement ?? true,
          preventsSkills: spec.preventsSkills ?? true,
          control: spec.control ?? true,
          pinsSource: spec.pinsSource ?? spec.type === 'grab'
        });
      },
      removeStatus(target, status, reason = 'manual') {
        return sim.statusManager.remove(target, status, reason);
      },
      spawnProjectile(spec) {
        return sim.projectileSystem.spawn(spec);
      },
      spawnField(spec) {
        return sim.fieldSystem.spawn(spec);
      },
      fieldsOf(sourceId, kind) {
        return sim.fieldSystem
          ? sim.fieldSystem.items.filter(
            (f) => !f.dead && f.sourceId === sourceId && (!kind || f.kind === kind)
          )
          : [];
      },
      removeField(field, reason = 'manual') {
        return sim.fieldSystem.remove(field, reason);
      },
      emit(type, payload) {
        return sim.emit(type, payload);
      },
      dealDamage(source, target, amount, meta = {}) {
        return sim.dealDamage(source, target, amount, meta);
      },
      heal(source, target, amount, meta = {}) {
        return sim.heal(source, target, amount, meta);
      }
    };
  }

  dealDamage(source, target, amount, meta = {}) {
    if (this.finished || !target || !target.alive) return 0;
    if (target.isSummon && !target.damageable) return 0;
    if (!this.isHostile(source, target)) return 0;
    const rawRequested = Number(amount);
    if (!Number.isFinite(rawRequested) || rawRequested <= 0) return 0;
    const isSummon = Boolean(target.isSummon);
    const attackType = meta.attackType ?? 'skill';
    if (!isSummon && this.statusManager.isInvulnerable(target)) {
      this.emit('evade', {
        sourceId: source?.id ?? null,
        targetId: target.id,
        targetType: 'fighter',
        ownerId: target.id,
        attackType,
        requested: rawRequested,
        x: target.x,
        y: target.y,
        ...meta
      });
      return 0;
    }
    const takenFactor = isSummon ? 1 : this.statusManager.getDamageTakenMultiplier(target);
    const requested = takenFactor === 1 ? rawRequested : rawRequested * takenFactor;
    const hpBefore = target.hp;
    const hpAfter = Math.max(0, Math.min(target.maxHp, hpBefore - requested));
    const actual = hpBefore - hpAfter;
    if (actual <= 0) return 0;
    target.hp = hpAfter;
    const eventMeta = { ...meta, attackType };
    this.emit('damage', {
      sourceId: source?.id ?? null,
      targetId: target.id,
      targetType: isSummon ? 'summon' : 'fighter',
      ownerId: isSummon ? (target.ownerId ?? target.sourceId ?? null) : target.id,
      amount: actual,
      requested: rawRequested,
      hpBefore,
      hpAfter,
      maxHp: target.maxHp,
      x: target.x,
      y: target.y,
      ...eventMeta
    });
    if (!isSummon) {
      this.statusManager.notifyDamageResolved(target, source, rawRequested, actual, eventMeta);
      // 通用受击钩子：在生命已扣除、damage 事件已发出之后、死亡处理之前通知角色定义。
      // 角色可据此实现受击反击/瞬移等被动；lethal 标记本次伤害是否致命（不可被事后取消）。
      const onDamaged = target.definition?.onDamaged;
      if (typeof onDamaged === 'function') {
        onDamaged(this.ctx, target, {
          source: source ?? null,
          rawAmount: rawRequested,
          amount: actual,
          hpBefore,
          hpAfter,
          lethal: target.hp <= EPS,
          attackType,
          meta: eventMeta
        });
      }
    }
    // 受击钩子可能触发反击/连锁伤害并已通过嵌套结算处理了该目标的死亡，
    // 此时不得重复判定死亡或覆盖 deathSource/deathOccurred。
    if (!target.alive) return actual;
    if (target.hp <= EPS) {
      target.hp = 0;
      target.alive = false;
      if (isSummon) {
        // 召唤物死亡只清理自身，不触发主战角色死亡、胜负或结束判定。
        if (this.fieldSystem) {
          this.fieldSystem.kill(target, {
            source,
            reason: 'killed',
            meta: eventMeta
          });
        }
        return actual;
      }
      this.deathOccurred = target;
      this.deathSource = source ?? null;
      this.emit('death', {
        entityId: target.id,
        killerId: source?.id ?? null,
        characterId: target.characterId,
        attackType: eventMeta.attackType,
        x: target.x,
        y: target.y
      });
    }
    return actual;
  }

  heal(source, target, amount, meta = {}) {
    // 允许「同一次吸血结算」中先造成伤害再治疗：死亡事件只标记待结算，
    // 真正结束与清理在阶段末尾由 finishAfterDeath 统一完成。
    if (this.finished || !target || !target.alive) return 0;
    const requested = Number(amount);
    if (!Number.isFinite(requested) || requested <= 0) return 0;
    const hpBefore = target.hp;
    const hpAfter = Math.min(target.maxHp, hpBefore + requested);
    const actual = hpAfter - hpBefore;
    if (actual <= 0) return 0;
    target.hp = hpAfter;
    this.emit('heal', {
      sourceId: source?.id ?? null,
      targetId: target.id,
      amount: actual,
      requested,
      hpBefore,
      hpAfter,
      maxHp: target.maxHp,
      x: target.x,
      y: target.y,
      ...meta
    });
    return actual;
  }

  step() {
    if (this.finished) return false;
    const simCfg = this.config.simulation;
    const dt = simCfg.fixedDt;
    this.time += dt;
    this.steps += 1;

    // 1. 技能冷却始终计时（被控制时不会重置）。
    for (const entity of this.entities) {
      if (entity.cooldown > 0) entity.cooldown = Math.max(0, entity.cooldown - dt);
      if (entity.basicCooldown > 0) entity.basicCooldown = Math.max(0, entity.basicCooldown - dt);
    }

    // 2. 状态计时、周期结算与到期释放。
    this.statusManager.update(dt);
    if (this.deathOccurred) {
      this.finishAfterDeath();
      return true;
    }

    // 3. 场景模拟钩子（环境效果、危险区域等）。
    if (typeof this.arena.update === 'function') {
      this.arena.update(this.ctx, dt);
      if (this.deathOccurred) {
        this.finishAfterDeath();
        return true;
      }
    }

    // 4. 角色技能与朝向等独立行为。
    for (const entity of this.entities) {
      if (!entity.alive) continue;
      entity.definition.update?.(this.ctx, entity, dt);
      if (this.deathOccurred) {
        this.finishAfterDeath();
        return true;
      }
    }

    // 5. 移动与墙壁反弹；被钉住的球（抓取双方）保持不动。
    const steeringRate = Math.max(0, Number(this.config.battle.steeringRate) || 0);
    for (const entity of this.entities) {
      if (!entity.alive) continue;
      if (this.statusManager.isPinned(entity)) {
        entity.vx = 0;
        entity.vy = 0;
        continue;
      }
      if (steeringRate > 0) this.steerTowardNearestOpponent(entity, steeringRate * dt);
      const moveFactor = this.statusManager.getMoveFactor(entity);
      entity.x += entity.vx * dt * moveFactor;
      entity.y += entity.vy * dt * moveFactor;
      this.arena.constrainBall?.(entity, entity.radius, this.arenaContext);
    }

    // 6. 圆形弹性碰撞与位置纠正（多次迭代保证贴墙时也分离）。
    this.resolveBallCollisions();

    // 7. 速度回复与安全边界：普通运动被碰撞/减速后逐步恢复到基础速度，
    //    高于基础速度的冲刺/击退不受削减，保持台球反弹与技能爆发手感。
    const speedRecoveryRate = Math.max(0, Number(simCfg.speedRecoveryRate) || 0);
    for (const entity of this.entities) {
      if (!entity.alive || this.statusManager.isPinned(entity)) continue;
      if (speedRecoveryRate > 0) this.recoverSpeedTowardBase(entity, speedRecoveryRate * dt);
      const minSpeed = entity.baseSpeed * simCfg.minSpeedFactor;
      const maxSpeed = entity.baseSpeed
        * simCfg.speedCapFactor
        * this.statusManager.getSpeedCapMultiplier(entity);
      enforceSpeedBounds(entity, minSpeed, maxSpeed);
    }

    // 7.5 场地实体（陷阱、炮塔、蜂群、护盾等）更新与到期结算。
    this.fieldSystem.update(dt);
    if (this.deathOccurred) {
      this.finishAfterDeath();
      return true;
    }

    // 7.6 通用近战普攻：接触敌对主战球或可受击召唤物且独立冷却就绪时触发。
    resolveBasicAttacks(this);
    if (this.deathOccurred) {
      this.finishAfterDeath();
      return true;
    }

    // 8. 投射物移动、连续碰撞、墙壁反弹与寿命。
    this.projectileSystem.update(dt);
    if (this.deathOccurred) {
      this.finishAfterDeath();
      return true;
    }

    // 9. 统一时间上限：超时按剩余生命判定，生命相同则平局。
    if (!this.finished && this.time + EPS >= simCfg.maxMatchTime) {
      this.finishByTimeout();
    }
    return true;
  }

  /**
   * 通用自动运动规则：以有限角速度把当前速度方向轻微转向最近的对手。
   * 只改变方向、不改变速度大小，不产生能量；设为 0 即为纯台球轨迹。
   */
  steerTowardNearestOpponent(entity, maxTurn) {
    const opponents = this.opponentsOf(entity);
    if (!opponents.length) return;
    let nearest = opponents[0];
    let nearestDist = Infinity;
    for (const other of opponents) {
      const d = (other.x - entity.x) ** 2 + (other.y - entity.y) ** 2;
      if (d < nearestDist) {
        nearestDist = d;
        nearest = other;
      }
    }
    const speed = Math.hypot(entity.vx, entity.vy);
    if (speed < 1e-9) return;
    const current = Math.atan2(entity.vy, entity.vx);
    const desired = Math.atan2(nearest.y - entity.y, nearest.x - entity.x);
    const next = turnToward(current, desired, maxTurn);
    entity.vx = Math.cos(next) * speed;
    entity.vy = Math.sin(next) * speed;
  }

  /**
   * 普通运动速度回复：只在速度大小低于基础速度时按比例回升到基础速度。
   * 不改变方向、不产生位移突跳，也不影响冲刺/击退等高于基础速度的状态。
   */
  recoverSpeedTowardBase(entity, maxStep) {
    const baseSpeed = Number(entity.baseSpeed) || 0;
    if (!(baseSpeed > 0) || !(maxStep > 0)) return;
    const vx = Number.isFinite(entity.vx) ? entity.vx : 0;
    const vy = Number.isFinite(entity.vy) ? entity.vy : 0;
    const speed = Math.hypot(vx, vy);
    if (speed >= baseSpeed - 1e-9) return;
    const next = speed + (baseSpeed - speed) * Math.min(1, maxStep);
    if (speed < 1e-9) {
      const angle = Number.isFinite(entity.facing) ? entity.facing : 0;
      entity.vx = Math.cos(angle) * next;
      entity.vy = Math.sin(angle) * next;
      return;
    }
    const scale = next / speed;
    entity.vx = vx * scale;
    entity.vy = vy * scale;
  }

  resolveBallCollisions() {
    const simCfg = this.config.simulation;
    const iterations = Math.max(1, Math.floor(simCfg.collisionIterations || 1));
    const restitution = simCfg.ballRestitution;
    for (let iter = 0; iter < iterations; iter += 1) {
      let any = false;
      for (let i = 0; i < this.entities.length; i += 1) {
        const a = this.entities[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < this.entities.length; j += 1) {
          const b = this.entities[j];
          if (!b.alive) continue;
          // 抓取中的双方不参与普通球体碰撞。
          if (this.statusManager.isPinned(a) || this.statusManager.isPinned(b)) continue;
          const hit = resolveCircleCollision(a, b, { restitution });
          if (!hit) continue;
          any = true;
          this.arena.constrainBall?.(a, a.radius, this.arenaContext);
          this.arena.constrainBall?.(b, b.radius, this.arenaContext);
        }
      }
      if (!any) break;
    }
  }

  finishAfterDeath() {
    if (this.finished) return;
    const dead = this.deathOccurred;
    const source = this.deathSource;
    const alive = this.entities.filter((e) => e.alive);
    let winnerId = null;
    if (source && source.alive && source.id !== dead.id) {
      winnerId = source.id;
    } else if (alive.length === 1) {
      winnerId = alive[0].id;
    }
    this.finishBattle({ reason: 'knockout', winnerId, loserId: dead.id });
  }

  finishByTimeout() {
    if (this.finished) return;
    const alive = this.entities.filter((e) => e.alive);
    let winnerId = null;
    if (alive.length === 1) {
      winnerId = alive[0].id;
    } else if (alive.length >= 2) {
      const sorted = [...alive].sort((a, b) => (b.hp - a.hp) || (a.index - b.index));
      if (sorted[0].hp - sorted[1].hp > 1e-6) winnerId = sorted[0].id;
    }
    let loserId = null;
    if (winnerId) {
      const others = this.entities.filter((e) => e.id !== winnerId);
      if (others.length === 1) loserId = others[0].id;
    }
    this.finishBattle({ reason: 'timeout', winnerId, loserId });
  }

  finishBattle({ reason, winnerId = null, loserId = null }) {
    if (this.finished) return;
    this.finished = true;
    this.deathOccurred = null;
    this.deathSource = null;

    // 先清理所有抓取、控制与未完成计时器，再清理卡牌，最后发出结束事件。
    this.statusManager.cleanupForBattleEnd();
    this.projectileSystem.clear();
    this.fieldSystem.clear();
    this.cleanupDefinitions(reason);

    const winner = winnerId ? this.getEntity(winnerId) : null;
    const hp = {};
    const maxHp = {};
    for (const entity of this.entities) {
      hp[entity.id] = entity.hp;
      maxHp[entity.id] = entity.maxHp;
    }
    this.result = {
      reason,
      winnerId: winner ? winner.id : null,
      loserId,
      isDraw: !winner,
      timedOut: reason === 'timeout',
      duration: this.time,
      hp,
      maxHp
    };
    this.emit('battleEnd', { ...this.result });
  }

  /** 通知所有角色定义清理比赛级运行时状态（可选钩子，旧角色无需实现）。 */
  cleanupDefinitions(reason) {
    for (const entity of this.entities) {
      const handler = entity.definition?.onBattleEnd;
      if (typeof handler === 'function') handler(this.ctx, entity, reason);
    }
  }

  /** 立即放弃当前模拟并清理资源（会话重开时使用，不产生新事件）。 */
  abandon() {
    if (this.abandoned) return;
    this.abandoned = true;
    if (!this.finished) {
      this.statusManager.cleanupForBattleEnd();
      this.projectileSystem.clear();
      this.fieldSystem.clear();
    } else {
      this.projectileSystem.clear();
      this.fieldSystem.clear();
    }
    this.cleanupDefinitions('abandon');
    this.deathOccurred = null;
    this.deathSource = null;
    this.finished = true;
  }

  /** 无界面跑到结束（测试、批量模拟使用）。 */
  runToEnd() {
    const simCfg = this.config.simulation;
    const safety = Math.ceil(simCfg.maxMatchTime / simCfg.fixedDt) + 10;
    let stepsRun = 0;
    while (!this.finished && stepsRun < safety) {
      if (!this.step()) break;
      stepsRun += 1;
    }
    if (!this.finished) {
      throw new Error('模拟未能在安全步数内结束');
    }
    return { steps: stepsRun, result: this.result };
  }
}
