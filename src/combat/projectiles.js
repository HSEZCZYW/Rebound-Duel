import { sweepPointCircle } from '../physics/sweep.js';
import { EPS } from '../physics/circles.js';

/**
 * 通用投射物系统。投射物携带实体碰撞形状（若干沿速度方向排列的圆，
 * 可近似矩形/胶囊）、墙体反弹次数、寿命与命中回调。
 * 命中检测使用连续扫掠，不会因单步位移过大而穿透。
 */
export class ProjectileSystem {
  constructor(sim) {
    this.sim = sim;
    this.items = [];
    this.seq = 0;
  }

  spawn(spec) {
    const sim = this.sim;
    if (sim.finished) return null;
    if (!spec || typeof spec !== 'object') throw new TypeError('投射物定义必须是对象');
    const speed = spec.speed ?? Math.hypot(spec.vx ?? 0, spec.vy ?? 0);
    const hitRadius = Number(spec.hitRadius);
    if (!(hitRadius > 0)) throw new RangeError('投射物 hitRadius 必须大于 0');
    const projectile = {
      id: `proj-${++this.seq}`,
      kind: spec.kind ?? 'projectile',
      sourceId: spec.sourceId,
      x: Number(spec.x) || 0,
      y: Number(spec.y) || 0,
      vx: Number(spec.vx) || 0,
      vy: Number(spec.vy) || 0,
      speed,
      hitRadius,
      offsets: Array.isArray(spec.offsets) && spec.offsets.length ? [...spec.offsets] : [0],
      wallRadius: Number.isFinite(spec.wallRadius) ? spec.wallRadius : hitRadius,
      lifetime: Number.isFinite(spec.lifetime) ? spec.lifetime : Infinity,
      maxBounces: Math.max(0, Math.floor(Number.isFinite(spec.maxBounces) ? spec.maxBounces : 0)),
      damage: spec.damage ?? null,
      data: spec.data ?? {},
      onHit: typeof spec.onHit === 'function' ? spec.onHit : null,
      // 记录生成时的模拟步：角色阶段生成的投射物从下一步才开始推进与计时，
      // 这样「施法事件时间 + lifetime」正好等于到期时间，不会少算一步。
      spawnStep: sim.steps,
      age: 0,
      bounces: 0,
      dead: false
    };
    this.items.push(projectile);
    return projectile;
  }

  update(dt) {
    const sim = this.sim;
    if (sim.finished) return;
    for (const projectile of [...this.items]) {
      if (projectile.dead) continue;
      if (projectile.spawnStep === sim.steps) continue;
      projectile.age += dt;
      const stepDistance = projectile.speed * dt;
      // 把一步拆成至多 8 小步，保证先反弹再命中也能在同一步内结算。
      const substeps = Math.max(1, Math.min(8, Math.ceil(stepDistance / 3)));
      const subDt = dt / substeps;
      for (let i = 0; i < substeps; i += 1) {
        if (projectile.dead) break;
        this.stepMotion(projectile, subDt);
        if (sim.deathOccurred) break;
      }
      if (sim.deathOccurred) break;
      if (!projectile.dead && projectile.age + EPS >= projectile.lifetime) {
        this.destroy(projectile, 'lifetime');
      }
    }
    this.items = this.items.filter((p) => !p.dead);
  }

  stepMotion(projectile, dt) {
    const sim = this.sim;
    const speed = Math.hypot(projectile.vx, projectile.vy);
    if (speed < 1e-9) return;
    const ux = projectile.vx / speed;
    const uy = projectile.vy / speed;
    const p0 = { x: projectile.x, y: projectile.y };
    const p1 = { x: projectile.x + projectile.vx * dt, y: projectile.y + projectile.vy * dt };

    // 护盾等场地实体可以在飞行路径上拦截投射物（不会拦截来源者自己的投射物）。
    const blocked = sim.fieldSystem?.interceptProjectile(projectile, p0, p1);
    if (blocked) {
      projectile.x = blocked.x;
      projectile.y = blocked.y;
      projectile.dead = true;
      const field = blocked.field;
      field.onBlock?.(sim.ctx, field, projectile, blocked);
      sim.emit('projectileBlock', {
        projectileId: projectile.id,
        kind: projectile.kind,
        sourceId: projectile.sourceId,
        blockerId: field.sourceId,
        fieldId: field.id,
        fieldKind: field.kind,
        x: blocked.x,
        y: blocked.y
      });
      return;
    }

    // 连续扫掠：对所有敌对可受击目标（主战球 + 可受击召唤物）做检测，取最早命中。
    // hostileTargets 已按主战角色在前、召唤物在后排列，同距离时优先命中主战球。
    let best = null;
    for (const target of sim.hostileTargets(projectile.sourceId)) {
      const radius = target.radius + projectile.hitRadius;
      let earliest = Infinity;
      for (const offset of projectile.offsets) {
        const a = { x: p0.x + ux * offset, y: p0.y + uy * offset };
        const b = { x: p1.x + ux * offset, y: p1.y + uy * offset };
        const t = sweepPointCircle(a, b, target, radius);
        if (t !== null && t < earliest) earliest = t;
      }
      if (earliest < Infinity && (!best || earliest < best.t - 1e-12)) {
        best = { target, t: earliest };
      }
    }

    if (best) {
      const hitPoint = {
        x: p0.x + (p1.x - p0.x) * best.t,
        y: p0.y + (p1.y - p0.y) * best.t
      };
      projectile.x = hitPoint.x;
      projectile.y = hitPoint.y;
      projectile.dead = true;
      this.resolveHit(projectile, best.target, hitPoint);
      return;
    }

    projectile.x = p1.x;
    projectile.y = p1.y;
    const bounced = sim.arena.constrainProjectile
      ? Boolean(sim.arena.constrainProjectile(projectile, sim.arenaContext))
      : false;
    if (!bounced) return;

    if (projectile.bounces >= projectile.maxBounces) {
      this.destroy(projectile, 'wall');
      return;
    }
    projectile.bounces += 1;
    sim.emit('projectileBounce', {
      projectileId: projectile.id,
      sourceId: projectile.sourceId,
      kind: projectile.kind,
      bounces: projectile.bounces,
      remainingBounces: projectile.maxBounces - projectile.bounces,
      x: projectile.x,
      y: projectile.y
    });
  }

  resolveHit(projectile, target, hitPoint) {
    const sim = this.sim;
    if (projectile.onHit) {
      projectile.onHit(sim.ctx, projectile, target, hitPoint);
      return;
    }
    if (projectile.damage != null) {
      const source = sim.getEntity(projectile.sourceId);
      sim.emit('hit', {
        sourceId: projectile.sourceId,
        targetId: target.id,
        targetType: target.isSummon ? 'summon' : 'fighter',
        ownerId: target.isSummon ? (target.ownerId ?? target.sourceId ?? null) : target.id,
        skillId: projectile.data.skillId ?? projectile.kind,
        kind: projectile.kind,
        attackType: 'skill',
        amount: projectile.damage,
        x: hitPoint.x,
        y: hitPoint.y
      });
      sim.ctx.dealDamage(source, target, projectile.damage, {
        kind: projectile.kind,
        attackType: 'skill',
        skillId: projectile.data.skillId ?? projectile.kind
      });
    }
  }

  destroy(projectile, reason) {
    if (projectile.dead) return;
    projectile.dead = true;
    this.sim.emit('projectileExpire', {
      projectileId: projectile.id,
      sourceId: projectile.sourceId,
      kind: projectile.kind,
      reason,
      x: projectile.x,
      y: projectile.y
    });
  }

  clear() {
    for (const projectile of this.items) projectile.dead = true;
    this.items = [];
  }

  list() {
    return this.items.filter((p) => !p.dead);
  }
}
