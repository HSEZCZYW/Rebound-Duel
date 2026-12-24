import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS } from '../physics/circles.js';
import { TAU, clampToArena } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.engineer;
const TOWER_TYPES = ['shoot', 'heal', 'trap'];
const TOWER_LABELS = { shoot: '射击塔', heal: '医疗塔', trap: '陷阱塔' };
const DEFAULT_TOWER_COLORS = { shoot: '#ffb347', heal: '#5fe3a1', trap: '#a98bff' };

/** 使用对局 seeded RNG 按权重抽取塔类型：默认射击 50% / 医疗 25% / 陷阱 25%。 */
export function pickTowerType(rng, skill) {
  const weights = skill?.towerWeights ?? {};
  const entries = TOWER_TYPES.map((type) => ({
    type,
    weight: Math.max(0, Number(weights[type]) || 0)
  }));
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (!(total > 0)) return 'shoot';
  let roll = rng.next() * total;
  let lastPositive = entries.find((entry) => entry.weight > 0)?.type ?? 'shoot';
  for (const entry of entries) {
    if (!(entry.weight > 0)) continue;
    lastPositive = entry.type;
    if (roll < entry.weight) return entry.type;
    roll -= entry.weight;
  }
  return lastPositive;
}

function drawEngineerBody(ctx, ball, view) {
  const R = ball.radius;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 179, 71, 0.8)';
  ctx.shadowBlur = 14;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#fff0cf');
  body.addColorStop(0.32, '#ffb347');
  body.addColorStop(0.72, '#9a611f');
  body.addColorStop(1, '#3c240b');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 244, 222, 0.78)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 齿轮徽记
  ctx.save();
  ctx.rotate(view.fxTime * 0.8);
  ctx.strokeStyle = 'rgba(54, 31, 7, 0.75)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 8; i += 1) {
    const a = (i * TAU) / 8;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * R * 0.34, Math.sin(a) * R * 0.34);
    ctx.lineTo(Math.cos(a) * R * 0.62, Math.sin(a) * R * 0.62);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.38, 0, TAU);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(255, 245, 220, 0.85)';
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.15, 0, TAU);
  ctx.fill();
  // 护目镜高光
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.beginPath();
  ctx.ellipse(-R * 0.34, -R * 0.4, R * 0.26, R * 0.12, -0.55, 0, TAU);
  ctx.fill();
}

function updateShootTower(fieldCtx, tower, dt, owner, skill) {
  const cfg = skill.shoot ?? {};
  const color = cfg.color || skill.color || DEFAULT_TOWER_COLORS.shoot;
  tower.data.flash = Math.max(0, (Number(tower.data.flash) || 0) - dt);
  tower.data.fireTimer = (Number(tower.data.fireTimer) || 0) - dt;
  const range = Math.max(20, Number(cfg.fireRange) || 270);
  let target = null;
  let bestDist = range;
  for (const enemy of fieldCtx.opponents(owner)) {
    if (!enemy || !enemy.alive) continue;
    const d = Math.hypot(enemy.x - tower.x, enemy.y - tower.y);
    if (d <= bestDist) {
      bestDist = d;
      target = enemy;
    }
  }
  if (!target) {
    tower.data.fireTimer = Math.min(tower.data.fireTimer, 0.12);
    return;
  }
  tower.data.angle = Math.atan2(target.y - tower.y, target.x - tower.x);
  if (tower.data.fireTimer > 0) return;
  const interval = Math.max(0.12, Number(cfg.fireInterval) || 0.55);
  tower.data.fireTimer = interval;
  tower.data.flash = 0.12;
  const pSpeed = Math.max(1, Number(cfg.projectileSpeed) || 420);
  const pHit = Math.max(1.5, Number(cfg.projectileRadius) || 5);
  const cos = Math.cos(tower.data.angle);
  const sin = Math.sin(tower.data.angle);
  const muzzle = tower.radius + 6;
  fieldCtx.emit('turretFire', {
    sourceId: owner.id,
    fieldId: tower.id,
    towerId: tower.id,
    towerType: 'shoot',
    x: tower.x + cos * muzzle,
    y: tower.y + sin * muzzle,
    angle: tower.data.angle,
    color
  });
  fieldCtx.spawnProjectile({
    kind: 'towerBolt',
    sourceId: owner.id,
    x: tower.x + cos * muzzle,
    y: tower.y + sin * muzzle,
    vx: cos * pSpeed,
    vy: sin * pSpeed,
    speed: pSpeed,
    hitRadius: pHit,
    wallRadius: pHit,
    lifetime: Math.max(0.1, Number(cfg.projectileLifetime) || 1.7),
    maxBounces: 0,
    data: {
      skillId: skill.id,
      label: skill.name,
      color,
      width: pHit * 2,
      towerId: tower.id,
      towerType: 'shoot'
    },
    onHit(hitCtx, projectile, enemy, hitPoint) {
      const shooter = hitCtx.getEntity(projectile.sourceId);
      if (!shooter || !enemy || !enemy.alive) return;
      const damage = Number(cfg.damage) || 0;
      hitCtx.emit('hit', {
        sourceId: shooter.id,
        targetId: enemy.id,
        targetType: enemy.isSummon ? 'summon' : 'fighter',
        ownerId: enemy.isSummon ? (enemy.ownerId ?? enemy.sourceId ?? null) : enemy.id,
        skillId: skill.id,
        kind: 'turret',
        towerType: 'shoot',
        attackType: 'skill',
        amount: damage,
        x: hitPoint.x,
        y: hitPoint.y
      });
      hitCtx.dealDamage(shooter, enemy, damage, {
        skillId: skill.id,
        kind: 'turret',
        towerType: 'shoot',
        attackType: 'skill',
        label: skill.name,
        color
      });
    }
  });
}

function updateHealTower(fieldCtx, tower, dt, owner, skill) {
  const cfg = skill.heal ?? {};
  const color = cfg.color || DEFAULT_TOWER_COLORS.heal;
  tower.data.healFlash = Math.max(0, (Number(tower.data.healFlash) || 0) - dt);
  if (tower.data.healTimer > 0) tower.data.healTimer = Math.max(0, tower.data.healTimer - dt);
  if (tower.data.healTimer > 0) return;
  if (!owner || !owner.alive) return;
  // 只在需要治疗时结算：满血时不产生治疗事件、计时保持待命。
  if (!(owner.hp < owner.maxHp - 1e-9)) return;
  const range = Math.max(10, Number(cfg.range) || 150);
  if (Math.hypot(owner.x - tower.x, owner.y - tower.y) > range) return;
  const interval = Math.max(0.1, Number(cfg.interval) || 0.85);
  const amount = Math.max(0, Number(cfg.amount) || 0);
  const healed = amount > 0
    ? fieldCtx.heal(owner, owner, amount, {
      skillId: skill.id,
      kind: 'healTower',
      attackType: 'skill',
      towerType: 'heal',
      label: skill.name,
      color,
      towerId: tower.id
    })
    : 0;
  tower.data.healTimer = interval;
  if (healed > 0) {
    tower.data.healFlash = 0.34;
    tower.data.healCount = (Number(tower.data.healCount) || 0) + 1;
    fieldCtx.emit('healPulse', {
      sourceId: owner.id,
      targetId: owner.id,
      fieldId: tower.id,
      towerId: tower.id,
      towerType: 'heal',
      skillId: skill.id,
      x: tower.x,
      y: tower.y,
      targetX: owner.x,
      targetY: owner.y,
      range,
      amount: healed,
      color
    });
  }
}

function updateTrapTower(fieldCtx, tower, dt, owner, skill) {
  const cfg = skill.trap ?? {};
  const color = cfg.color || DEFAULT_TOWER_COLORS.trap;
  tower.data.trapFlash = Math.max(0, (Number(tower.data.trapFlash) || 0) - dt);
  tower.data.triggerCooldown = Math.max(0, (Number(tower.data.triggerCooldown) || 0) - dt);
  if (tower.data.trapTimer > 0) tower.data.trapTimer = Math.max(0, tower.data.trapTimer - dt);
  if (tower.data.trapTimer > 0) return;
  if (tower.data.triggerCooldown > 0) return;
  const maxTraps = Math.max(1, Math.floor(Number(cfg.maxTraps) || 2));
  const ownTraps = fieldCtx.fieldsOf(owner.id, 'trap').filter(
    (trap) => !trap.dead && trap.data?.towerId === tower.id
  ).length;
  if (ownTraps >= maxTraps) return;
  const trapRadius = Math.max(6, Number(cfg.trapRadius) || 20);
  const lead = Math.max(0, Number(cfg.leadTime) || 0.35);
  // 在敌人可能经过的位置布置：以最近敌人的速度提前量预测落点，并限制在场景内。
  let target = null;
  let bestDist = Infinity;
  for (const enemy of fieldCtx.opponents(owner)) {
    if (!enemy || !enemy.alive) continue;
    const d = Math.hypot(enemy.x - tower.x, enemy.y - tower.y);
    if (d < bestDist) {
      bestDist = d;
      target = enemy;
    }
  }
  let px;
  let py;
  if (target) {
    const tvx = Number.isFinite(target.vx) ? target.vx : 0;
    const tvy = Number.isFinite(target.vy) ? target.vy : 0;
    px = target.x + tvx * lead;
    py = target.y + tvy * lead;
  } else {
    const a = Number(tower.data.angle) || 0;
    px = tower.x + Math.cos(a) * 40;
    py = tower.y + Math.sin(a) * 40;
  }
  const placed = Number(tower.data.trapsPlaced) || 0;
  if (placed > 0) {
    // 同一塔的后续陷阱错开一点，避免完全重叠。
    const off = placed * 2.1 + 0.7;
    px += Math.cos(off) * trapRadius * 0.8;
    py += Math.sin(off) * trapRadius * 0.8;
  }
  const point = clampToArena(fieldCtx, px, py, trapRadius + 2);
  const trapLifetime = Math.max(0.5, Number(cfg.lifetime) || 4);
  const rootDuration = Math.max(0.1, Number(cfg.triggerRoot) || 0.6);
  const immunityDuration = Math.max(rootDuration, Number(cfg.rootImmunity) || 1.8);
  const triggerCooldown = Math.max(0, Number(cfg.triggerCooldown) || 1.0);
  let trapField = null;
  trapField = fieldCtx.spawnField({
    kind: 'trap',
    sourceId: owner.id,
    x: point.x,
    y: point.y,
    radius: trapRadius,
    lifetime: trapLifetime,
    data: {
      towerId: tower.id,
      towerType: 'trap',
      root: rootDuration,
      immunity: immunityDuration,
      triggerCooldown,
      color,
      phase: placed
    },
    onUpdate(trapCtx, trap) {
      const trapOwner = trapCtx.getEntity(trap.sourceId);
      if (!trapOwner || !trapOwner.alive) return;
      for (const enemy of trapCtx.hostileTargets(trapOwner)) {
        if (!enemy || !enemy.alive || enemy.isSummon) continue;
        const dist = Math.hypot(enemy.x - trap.x, enemy.y - trap.y);
        if (dist > trap.radius + enemy.radius + 1e-9) continue;
        // 防止多个陷阱衔接成永久控制：已处于陷阱定身或免疫期时本次不触发。
        const guarded = enemy.statuses.some(
          (s) => !s.removed && (s.type === 'trapRoot' || s.type === 'trapImmunity')
        );
        if (guarded) continue;
        const root = Math.max(0.1, Number(trap.data.root) || rootDuration);
        const immunity = Math.max(root, Number(trap.data.immunity) || immunityDuration);
        trapCtx.applyStatus(enemy, {
          type: 'trapRoot',
          label: '陷阱定身',
          sourceId: trapOwner.id,
          duration: root,
          preventsMovement: true,
          preventsSkills: true,
          control: true,
          color: trap.data.color
        });
        trapCtx.applyStatus(enemy, {
          type: 'trapImmunity',
          label: '陷阱免疫',
          sourceId: trapOwner.id,
          duration: immunity,
          data: { root }
        });
        const towerField = trapCtx.fieldsOf(trapOwner.id, 'tower').find(
          (f) => f.id === trap.data.towerId && !f.dead
        );
        if (towerField?.data) {
          towerField.data.triggerCooldown = Math.max(
            Number(towerField.data.triggerCooldown) || 0,
            Number(trap.data.triggerCooldown) || triggerCooldown
          );
          towerField.data.trapFlash = 0.3;
        }
        trapCtx.emit('trapTrigger', {
          sourceId: trapOwner.id,
          targetId: enemy.id,
          fieldId: trap.id,
          towerId: trap.data.towerId,
          x: trap.x,
          y: trap.y,
          radius: trap.radius,
          rootDuration: root,
          color: trap.data.color
        });
        trapCtx.removeField(trap, 'triggered');
        return;
      }
    }
  });
  if (!trapField) return;
  tower.data.trapsPlaced = placed + 1;
  tower.data.trapTimer = Math.max(0.2, Number(cfg.layInterval) || 1.4);
  tower.data.trapFlash = 0.32;
  fieldCtx.emit('trapPlace', {
    sourceId: owner.id,
    fieldId: trapField.id,
    towerId: tower.id,
    x: point.x,
    y: point.y,
    radius: trapRadius,
    lifetime: trapLifetime,
    color
  });
}

function spawnTower(ctx, self, towerType, skill, index) {
  const shoot = skill.shoot ?? {};
  const heal = skill.heal ?? {};
  const trap = skill.trap ?? {};
  const towerRadius = towerType === 'heal'
    ? Math.max(8, Number(heal.radius) || 14)
    : Math.max(8, Number(skill.towerRadius) || 13);
  const color = towerType === 'shoot'
    ? (shoot.color || DEFAULT_TOWER_COLORS.shoot)
    : towerType === 'heal'
      ? (heal.color || DEFAULT_TOWER_COLORS.heal)
      : (trap.color || DEFAULT_TOWER_COLORS.trap);
  // 在工程师身侧错位展开，避免多座塔完全重叠。
  const perp = (self.facing || 0) + Math.PI / 2;
  const side = index % 2 === 0 ? -1 : 1;
  const spread = index === 0 ? 0 : Math.ceil(index / 2) * (towerRadius * 2 + 6) * side;
  const point = clampToArena(
    ctx,
    self.x - Math.cos(self.facing || 0) * (self.radius * 0.35) + Math.cos(perp) * spread,
    self.y - Math.sin(self.facing || 0) * (self.radius * 0.35) + Math.sin(perp) * spread,
    towerRadius + 2
  );
  const data = {
    towerType,
    label: TOWER_LABELS[towerType] ?? '塔',
    color,
    angle: self.facing || 0
  };
  if (towerType === 'shoot') {
    data.fireTimer = 0.25;
    data.flash = 0;
  } else if (towerType === 'heal') {
    data.healTimer = Math.max(0, Number(heal.initialDelay) || 0.25);
    data.healFlash = 0;
    data.healCount = 0;
  } else {
    data.trapTimer = Math.max(0, Number(trap.initialDelay) || 0.4);
    data.triggerCooldown = 0;
    data.triggerCooldownMax = Math.max(0, Number(trap.triggerCooldown) || 1.0);
    data.trapFlash = 0;
    data.trapsPlaced = 0;
  }
  return ctx.spawnField({
    kind: 'tower',
    sourceId: self.id,
    x: point.x,
    y: point.y,
    radius: towerRadius,
    lifetime: Math.max(0.05, Number(skill.towerLifetime) || 6.5),
    data,
    onUpdate(fieldCtx, tower, dt) {
      const owner = fieldCtx.getEntity(tower.sourceId);
      if (!owner || !owner.alive) return;
      if (tower.data.towerType === 'shoot') updateShootTower(fieldCtx, tower, dt, owner, skill);
      else if (tower.data.towerType === 'heal') updateHealTower(fieldCtx, tower, dt, owner, skill);
      else updateTrapTower(fieldCtx, tower, dt, owner, skill);
    }
  });
}

function drawLifeRing(ctx, field, radius, color) {
  const lifeRatio = Math.max(0, Math.min(1, 1 - field.age / Math.max(0.01, field.lifetime)));
  ctx.strokeStyle = 'rgba(7, 10, 18, 0.5)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, radius + 5, -Math.PI / 2, -Math.PI / 2 + TAU);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, radius + 5, -Math.PI / 2, -Math.PI / 2 + TAU * lifeRatio);
  ctx.stroke();
}

function drawShootTower(ctx, field, view) {
  const r = field.radius;
  const angle = Number(field.data?.angle) || 0;
  const flash = Number(field.data?.flash) || 0;
  const color = field.data?.color ?? DEFAULT_TOWER_COLORS.shoot;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 179, 71, 0.75)';
  ctx.shadowBlur = 10;
  // 八角形炮塔底座
  ctx.fillStyle = '#3d2c18';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const a = (i * TAU) / 8 + Math.PI / 8;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  // 炮管
  ctx.save();
  ctx.rotate(angle);
  ctx.fillStyle = '#d9a34a';
  ctx.strokeStyle = 'rgba(40, 25, 8, 0.8)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.rect(0, -3.4, r + 11, 6.8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff0c2';
  ctx.beginPath();
  ctx.arc(r + 10, 0, 3.1, 0, TAU);
  ctx.fill();
  if (flash > 0) {
    ctx.globalAlpha = Math.min(1, flash / 0.12);
    ctx.fillStyle = '#fff2a6';
    ctx.beginPath();
    ctx.arc(r + 14, 0, 7, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // 炮塔核心
  ctx.fillStyle = flash > 0 ? '#fff3b0' : color;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.42, 0, TAU);
  ctx.fill();
  // 射击标志：三角准星
  ctx.strokeStyle = '#fff3c4';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, TAU);
  ctx.stroke();
  ctx.restore();
  void view;
}

function drawHealTower(ctx, field, view) {
  const r = field.radius;
  const color = field.data?.color ?? DEFAULT_TOWER_COLORS.heal;
  const pulse = 0.5 + 0.5 * Math.sin((view?.fxTime ?? 0) * 4.6);
  const flash = Math.max(0, Math.min(1, (Number(field.data?.healFlash) || 0) / 0.34));
  ctx.save();
  ctx.shadowColor = 'rgba(95, 227, 161, 0.8)';
  ctx.shadowBlur = 10 + flash * 12;
  // 圆角方形医疗塔底座
  const half = r * 0.86;
  ctx.fillStyle = '#14382b';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(-half, -half, half * 2, half * 2, 5) : ctx.rect(-half, -half, half * 2, half * 2);
  ctx.fill();
  ctx.stroke();
  // 循环治疗脉冲圈
  ctx.globalAlpha = 0.28 + pulse * 0.2 + flash * 0.4;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r + 8 + pulse * 4, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // 白色十字标志
  ctx.fillStyle = flash > 0 ? '#ffffff' : '#d8ffe9';
  ctx.shadowBlur = 6;
  const arm = r * 0.22;
  const len = r * 0.62;
  ctx.fillRect(-arm, -len, arm * 2, len * 2);
  ctx.fillRect(-len, -arm, len * 2, arm * 2);
  // 治疗成功时的上升脉冲环与加号粒子
  if (flash > 0) {
    ctx.globalAlpha = flash;
    ctx.strokeStyle = '#b9ffd9';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + (1 - flash) * 22, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#eafff3';
    for (let i = 0; i < 3; i += 1) {
      const a = (i * TAU) / 3 + flash * 1.4;
      const d = r + 6 + (1 - flash) * 16;
      ctx.fillRect(Math.cos(a) * d - 1.2, Math.sin(a) * d - 5, 2.4, 10);
      ctx.fillRect(Math.cos(a) * d - 5, Math.sin(a) * d - 1.2, 10, 2.4);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawTrapTower(ctx, field, view) {
  const r = field.radius;
  const color = field.data?.color ?? DEFAULT_TOWER_COLORS.trap;
  const flash = Math.max(0, Math.min(1, (Number(field.data?.trapFlash) || 0) / 0.32));
  const cooldown = Math.max(0, Number(field.data?.triggerCooldown) || 0);
  ctx.save();
  ctx.shadowColor = 'rgba(169, 139, 255, 0.85)';
  ctx.shadowBlur = 10 + flash * 12;
  // 六边形陷阱塔底座
  ctx.fillStyle = '#241a44';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * TAU) / 6 + Math.PI / 6;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 旋转的捕兽夹锯齿
  ctx.save();
  ctx.rotate((view?.fxTime ?? 0) * 1.6);
  ctx.strokeStyle = '#e6dcff';
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i += 1) {
    const a = (i * TAU) / 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.32);
    ctx.lineTo(Math.cos(a) * r * 0.68, Math.sin(a) * r * 0.68);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.68, Math.sin(a) * r * 0.68, 2.2, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
  // 中心陷阱标志
  ctx.fillStyle = flash > 0 ? '#ffffff' : color;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.3, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#1a1133';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-r * 0.16, r * 0.12);
  ctx.lineTo(0, -r * 0.14);
  ctx.lineTo(r * 0.16, r * 0.12);
  ctx.stroke();
  // 触发冷却进度（弧形）
  if (cooldown > 0) {
    const total = Math.max(0.1, Number(field.data?.triggerCooldownMax) || 1);
    const ratio = Math.max(0, Math.min(1, cooldown / total));
    ctx.strokeStyle = '#d9ccff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r + 2, -Math.PI / 2, -Math.PI / 2 + TAU * ratio);
    ctx.stroke();
  }
  if (flash > 0) {
    ctx.globalAlpha = flash;
    ctx.strokeStyle = '#f1ebff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + (1 - flash) * 20, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawTrapField(ctx, field, view) {
  const r = field.radius;
  const color = field.data?.color ?? DEFAULT_TOWER_COLORS.trap;
  const pulse = 0.5 + 0.5 * Math.sin((view?.fxTime ?? 0) * 5 + (Number(field.data?.phase) || 0));
  const lifeRatio = Math.max(0, Math.min(1, 1 - field.age / Math.max(0.01, field.lifetime)));
  ctx.save();
  ctx.globalAlpha = 0.16 + pulse * 0.08;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  // 网/锁链外环
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  // 放射锁链与网格
  ctx.strokeStyle = 'rgba(230, 220, 255, 0.8)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i += 1) {
    const a = (i * TAU) / 8 + pulse * 0.2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.28, Math.sin(a) * r * 0.28);
    ctx.lineTo(Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.62, 0, TAU);
  ctx.stroke();
  // 外缘锯齿（捕兽夹）
  ctx.fillStyle = '#efe8ff';
  for (let i = 0; i < 8; i += 1) {
    const a = (i * TAU) / 8;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r + 5), Math.sin(a) * (r + 5));
    ctx.lineTo(Math.cos(a + 0.22) * r, Math.sin(a + 0.22) * r);
    ctx.lineTo(Math.cos(a - 0.22) * r, Math.sin(a - 0.22) * r);
    ctx.closePath();
    ctx.fill();
  }
  // 中心锁扣
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.26, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#1a1133';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.11, 0, TAU);
  ctx.fill();
  // 剩余寿命弧
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r + 8, -Math.PI / 2, -Math.PI / 2 + TAU * lifeRatio);
  ctx.stroke();
  ctx.restore();
}

export const engineerDefinition = {
  id: 'engineer',
  name: '工程师',
  title: '机巧技师',
  role: '随机三塔 · 火力治疗控制',
  description: '每次施法用可复现随机权重部署一种塔：射击塔 50%（自动炮塔 5 伤害 / 0.55 秒）、医疗塔 25%（范围 170 内每 0.8 秒治疗 4，仅受伤时结算）、陷阱塔 25%（每 1.4 秒在敌人路径布置陷阱，最多 2 个，触发定身 0.6 秒后消耗）。三种塔共享最多 3 座、寿命 6.2 秒、冷却 3.0 秒，均不可被攻击；普攻保留齿轮弹。',
  color: '#f0a53a',
  accent: '#fff0cf',
  menuOrder: 11,
  hud: { detailLabel: '三塔', detailText: '射击50%/医疗25%/陷阱25% · 最多3座 · 持续6.2s · 塔不可被攻击' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { deployed: 0, counts: { shoot: 0, heal: 0, trap: 0 } };
  },

  update(ctx, self) {
    const skill = self.config.skill;
    if (ctx.isSkillBlocked(self) || ctx.isPinned(self)) return;
    if (self.cooldown > EPS) return;
    const maxTowers = Math.max(1, Math.floor(Number(skill.maxTowers) || 3));
    // 三种塔共享活跃数量上限。
    const active = ctx.fieldsOf(self.id, 'tower').length;
    if (active >= maxTowers) return;
    const towerType = pickTowerType(ctx.rng, skill);
    const field = spawnTower(ctx, self, towerType, skill, active);
    if (!field) return;
    self.state.deployed = (Number(self.state.deployed) || 0) + 1;
    if (!self.state.counts) self.state.counts = { shoot: 0, heal: 0, trap: 0 };
    self.state.counts[towerType] = (Number(self.state.counts[towerType]) || 0) + 1;
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      phase: 'deploy',
      towerType,
      towerLabel: TOWER_LABELS[towerType],
      fieldId: field.id,
      x: field.x,
      y: field.y,
      color: field.data?.color ?? skill.color
    });
  },

  draw(ctx, ball, view) {
    drawEngineerBody(ctx, ball, view);
  },

  drawField(ctx, field, view) {
    if (field.kind === 'tower') {
      const towerType = field.data?.towerType ?? 'shoot';
      if (towerType === 'shoot') drawShootTower(ctx, field, view);
      else if (towerType === 'heal') drawHealTower(ctx, field, view);
      else drawTrapTower(ctx, field, view);
      drawLifeRing(ctx, field, field.radius, field.data?.color ?? '#ffb347');
      return;
    }
    if (field.kind === 'trap') drawTrapField(ctx, field, view);
  },

  drawProjectile(ctx, projectile) {
    if (projectile.kind !== 'towerBolt') return;
    const r = projectile.hitRadius;
    const color = projectile.data?.color ?? '#ffb347';
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#fff0c2';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fff8e0';
    ctx.beginPath();
    ctx.arc(-r * 0.2, -r * 0.2, r * 0.3, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
};
