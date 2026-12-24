import { clamp } from '../physics/circles.js';
import { formatHp } from '../ui/format.js';

const TAU = Math.PI * 2;
const FONT = '"Bahnschrift", "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

function hexToRgba(color, alpha) {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) {
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(190, 160, 255, ${alpha})`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Canvas 2D 渲染器：负责场景背景/边界、角色与投射物绘制调度、
 * 通用血条数字/冷却环/控制标签/抓取血线。角色与场景的特殊美术
 * 由各自模块的 draw / drawProjectile / drawBackdrop 钩子提供。
 */
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (!this.ctx) throw new Error('当前浏览器不支持 Canvas 2D');
    this.arena = null;
    this.worldWidth = 640;
    this.worldHeight = 640;
    this.cssWidth = 0;
    this.cssHeight = 0;
    this.dpr = 1;
  }

  setArena(arena, width, height) {
    this.arena = arena;
    this.worldWidth = width || arena.width || 640;
    this.worldHeight = height || arena.height || 640;
    this.canvas.style.aspectRatio = `${this.worldWidth} / ${this.worldHeight}`;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    let cssWidth = rect.width;
    let cssHeight = rect.height;
    if (!(cssWidth > 0)) return;
    if (!(cssHeight > 0)) {
      cssHeight = (cssWidth * this.worldHeight) / this.worldWidth;
    }
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.dpr = dpr;
  }

  draw(sim, fxTime, effects = null) {
    this.resize();
    const ctx = this.ctx;
    const pixelWidth = this.canvas.width;
    const pixelHeight = this.canvas.height;
    if (pixelWidth < 2 || pixelHeight < 2) return;
    const width = sim.width;
    const height = sim.height;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelWidth, pixelHeight);
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.lineJoin = 'round';

    const view = {
      time: sim.time,
      fxTime,
      width,
      height,
      getEntity: (id) => sim.getEntity(id),
      finished: sim.finished,
      result: sim.result
    };

    // 1. 场景背景
    if (typeof this.arena?.drawBackdrop === 'function') {
      this.arena.drawBackdrop(ctx, view);
    } else {
      ctx.fillStyle = '#0a0e18';
      ctx.fillRect(0, 0, width, height);
    }

    const grabs = this.collectGrabs(sim);
    for (const grab of grabs) this.drawGrabTether(ctx, grab, fxTime);

    // 2. 球体阴影
    for (const entity of sim.entities) {
      ctx.save();
      ctx.translate(entity.x, entity.y);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.ellipse(0, entity.radius * 0.94, entity.radius * 0.82, entity.radius * 0.27, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // 3. 球体：被抓取者先画，抓取者后画，使尖牙夹在目标之上
    const sourceIds = new Set(grabs.map((g) => g.source.id));
    const targetIds = new Set(grabs.map((g) => g.target.id));
    const ordered = sim.entities
      .map((entity, index) => ({
        entity,
        index,
        priority: targetIds.has(entity.id) ? 0 : sourceIds.has(entity.id) ? 2 : 1
      }))
      .sort((a, b) => a.priority - b.priority || a.index - b.index);

    for (const { entity } of ordered) {
      this.drawEntity(ctx, entity, sim, view, fxTime, effects);
    }

    // 3.5 场地实体（陷阱、炮塔、蜂群、护盾、回旋镖等）
    for (const field of sim.fields) {
      if (field.dead) continue;
      this.drawField(ctx, field, sim, view, fxTime, effects);
    }

    // 4. 投射物（先轨迹，再牌面）
    for (const projectile of sim.projectiles) {
      if (projectile.dead) continue;
      this.drawProjectile(ctx, projectile, sim, view, fxTime);
    }

    // 5. 控制状态标签
    for (const entity of sim.entities) {
      this.drawStatusLabel(ctx, entity, sim, view);
    }

    // 6. 场景前景（边框等）
    if (typeof this.arena?.drawForeground === 'function') {
      this.arena.drawForeground(ctx, view);
    }

    // 7. 粒子、血滴、冲击环、浮动数字
    if (effects) effects.draw(ctx, fxTime);
  }

  collectGrabs(sim) {
    const grabs = [];
    for (const target of sim.entities) {
      for (const status of target.statuses) {
        if (status.type !== 'grab' || status.removed) continue;
        const source = sim.getEntity(status.sourceId);
        if (source) grabs.push({ source, target, status });
      }
    }
    return grabs;
  }

  drawEntity(ctx, entity, sim, view, fxTime, effects) {
    const radius = entity.radius;
    ctx.save();
    ctx.translate(entity.x, entity.y);
    if (!entity.alive) ctx.globalAlpha = 0.58;

    ctx.save();
    entity.definition.draw?.(ctx, entity, view);
    ctx.restore();

    // 命中白闪
    const flash = effects ? effects.getFlash(entity.id, fxTime) : 0;
    if (flash > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(0, 0, radius * 0.15, 0, 0, radius);
      glow.addColorStop(0, `rgba(255, 255, 255, ${0.55 * flash})`);
      glow.addColorStop(0.7, `rgba(255, 255, 255, ${0.2 * flash})`);
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // 技能冷却环
    if (entity.alive) {
      const cooldownMax = Number(entity.definition.getCooldownDuration?.(entity.config) ?? 0);
      const cooldown = Math.max(0, Number(entity.cooldown) || 0);
      if (cooldownMax > 0 && cooldown > 0.012) {
        const fraction = clamp(cooldown / cooldownMax, 0, 1);
        const ringRadius = radius + 7.5;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(7, 10, 18, 0.62)';
        ctx.beginPath();
        ctx.arc(0, 0, ringRadius, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = entity.definition.color;
        ctx.shadowColor = entity.definition.color;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(0, 0, ringRadius, -Math.PI / 2, -Math.PI / 2 + TAU * fraction);
        ctx.stroke();
        ctx.restore();
      }

      // 控制状态环
      const controlled = entity.statuses.some((s) => s.control && !s.removed);
      if (controlled) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 186, 104, 0.9)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 4]);
        ctx.lineDashOffset = -fxTime * 20;
        ctx.beginPath();
        ctx.arc(0, 0, radius + 11.5, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 球心实时生命值
    const hpText = formatHp(entity.hp);
    const fontSize = hpText.length > 4 ? 13.5 : hpText.length > 3 ? 15.5 : 18;
    ctx.save();
    ctx.font = `800 ${fontSize}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(10, 6, 16, 0.86)';
    ctx.strokeText(hpText, 0, 1);
    ctx.fillStyle = entity.alive ? '#fffaf6' : '#ffd5d5';
    ctx.fillText(hpText, 0, 1);
    ctx.restore();

    ctx.restore();
  }

  drawProjectile(ctx, projectile, sim, view, fxTime) {
    const owner = sim.getEntity(projectile.sourceId);
    const isBasic = projectile.kind === 'basic' || projectile.data?.attackType === 'basic';
    const color = isBasic
      ? (projectile.data?.color ?? owner?.definition?.color ?? '#fff1dc')
      : (owner?.definition?.color ?? '#a98bff');
    const speed = Math.hypot(projectile.vx, projectile.vy);
    if (speed > 1e-6) {
      const ux = projectile.vx / speed;
      const uy = projectile.vy / speed;
      const trailLength = isBasic
        ? Math.min(54, Math.max(16, speed * 0.07))
        : Math.min(78, Math.max(26, speed * 0.12));
      const x1 = projectile.x - ux * trailLength;
      const y1 = projectile.y - uy * trailLength;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineWidth = isBasic
        ? Math.max(1.5, (projectile.hitRadius || 3) * 0.9)
        : Math.max(3, (projectile.data?.width ?? 20) * 0.46);
      ctx.strokeStyle = hexToRgba(color, 0);
      const gradient = ctx.createLinearGradient(projectile.x, projectile.y, x1, y1);
      gradient.addColorStop(0, hexToRgba(color, 0.5));
      gradient.addColorStop(0.45, hexToRgba(color, 0.2));
      gradient.addColorStop(1, hexToRgba(color, 0));
      ctx.strokeStyle = gradient;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(projectile.x, projectile.y);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      // 沿轨迹的细小光点
      for (let k = 0; k < 4; k += 1) {
        const t = (k + 1) / 5;
        const dist = trailLength * t;
        const sway = Math.sin(fxTime * 9 + k * 1.7 + (projectile.data?.spinPhase ?? 0)) * 4 * t;
        ctx.globalAlpha = 0.42 * (1 - t);
        ctx.fillStyle = isBasic ? (projectile.data?.accent ?? '#ffffff') : '#e8dcff';
        ctx.beginPath();
        ctx.arc(
          projectile.x - ux * dist - uy * sway,
          projectile.y - uy * dist + ux * sway,
          1.5,
          0,
          TAU
        );
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(projectile.x, projectile.y);
    if (isBasic) {
      // 通用普攻投射物使用安全的基础渲染分支，不调用角色专属技能绘制方法。
      this.drawBasicProjectile(ctx, projectile, fxTime);
    } else if (typeof owner?.definition?.drawProjectile === 'function') {
      owner.definition.drawProjectile(ctx, projectile, view);
    } else {
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, projectile.hitRadius, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * 通用普攻投射物渲染：只依赖投射物自身数据（缺失时回退到 orb），
   * 按 visual 与角色配色做轻量区分，不会读取角色技能弹道所需字段。
   */
  drawBasicProjectile(ctx, projectile, fxTime) {
    const data = projectile.data ?? {};
    const r = Math.max(2, Number(projectile.hitRadius) || 4);
    const color = data.color ?? '#fff1dc';
    const accent = data.accent ?? '#ffffff';
    const visual = data.visual ?? 'orb';
    const speed = Math.hypot(projectile.vx, projectile.vy);
    const angle = speed > 1e-6 ? Math.atan2(projectile.vy, projectile.vx) : 0;
    const phase = (projectile.age || 0) * 11 + (String(projectile.id ?? '').length * 1.7);
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;

    if (visual === 'lightning') {
      ctx.rotate(angle);
      const pulse = 0.6 + 0.4 * Math.sin(fxTime * 32 + phase);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 2.4, 0);
      ctx.lineTo(-r * 0.9, -r * 0.75 * pulse);
      ctx.lineTo(0, r * 0.45 * pulse);
      ctx.lineTo(r * 0.9, -r * 0.5 * pulse);
      ctx.lineTo(r * 1.6, 0);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.55, 0, TAU);
      ctx.fill();
    } else if (visual === 'frost') {
      ctx.rotate(angle);
      const grad = ctx.createLinearGradient(-r, -r, r, r);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.5, color);
      grad.addColorStop(1, '#2d7fb5');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(r * 1.7, 0);
      ctx.lineTo(0, r * 0.85);
      ctx.lineTo(-r * 1.15, 0);
      ctx.lineTo(0, -r * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    } else if (visual === 'shell') {
      const shell = ctx.createRadialGradient(-r * 0.3, -r * 0.35, 0.5, 0, 0, r * 1.2);
      shell.addColorStop(0, '#fff0e4');
      shell.addColorStop(0.35, color);
      shell.addColorStop(0.8, '#5b2c22');
      shell.addColorStop(1, '#22100d');
      ctx.fillStyle = shell;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.12, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.3, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(-r * 0.32, -r * 0.34, r * 0.24, 0, TAU);
      ctx.fill();
    } else if (visual === 'poison') {
      const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.5, 0, 0, r);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.45, color);
      grad.addColorStop(1, '#2e6924');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(r * 0.28, -r * 0.3, r * 0.22 + 0.3 * Math.sin(fxTime * 12 + phase), 0, TAU);
      ctx.fill();
    } else if (visual === 'ember') {
      const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 1.25);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.45, color);
      grad.addColorStop(1, 'rgba(255, 95, 50, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.25, 0, TAU);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.42, 0, TAU);
      ctx.fill();
    } else if (visual === 'disc') {
      ctx.rotate(angle + fxTime * 9 + phase);
      ctx.strokeStyle = color;
      ctx.lineWidth = r * 0.72;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.95, -Math.PI * 0.85, Math.PI * 0.15);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.32, -Math.PI * 0.85, Math.PI * 0.15);
      ctx.stroke();
    } else if (visual === 'gear') {
      ctx.rotate(fxTime * 6 + phase);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.85, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 6; i += 1) {
        const a = (i * TAU) / 6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
        ctx.lineTo(Math.cos(a) * r * 1.35, Math.sin(a) * r * 1.35);
        ctx.stroke();
      }
      ctx.fillStyle = '#3c240b';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.32, 0, TAU);
      ctx.fill();
    } else if (visual === 'magnet') {
      const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.5, 0, 0, r);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.5, color);
      grad.addColorStop(1, '#3f8fd4');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.35, 0, TAU);
      ctx.stroke();
    } else if (visual === 'honey') {
      ctx.rotate(fxTime * 5 + phase);
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = (i * TAU) / 6;
        const x = Math.cos(a) * r * 1.15;
        const y = Math.sin(a) * r * 1.15;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5b3b08';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, 0);
      ctx.lineTo(r * 0.8, 0);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, TAU);
      ctx.fill();
    } else {
      // arcane / orb 及其他未知样式：安全的发光圆弹。
      const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.5, 0, 0, r * 1.1);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.45, color);
      grad.addColorStop(1, 'rgba(30, 16, 70, 0.9)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.15, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawField(ctx, field, sim, view, fxTime = 0, effects = null) {
    const owner = sim.getEntity(field.sourceId);
    const color = owner?.definition?.color ?? '#a98bff';
    ctx.save();
    ctx.translate(field.x, field.y);
    if (typeof owner?.definition?.drawField === 'function') {
      owner.definition.drawField(ctx, field, view);
    } else {
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, field.radius), 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // 可受击召唤物：受击白闪与小生命条（未来召唤物同样自动获得）。
    if (field.damageable && field.alive) {
      const flash = effects ? effects.getFlash(field.id, fxTime) : 0;
      if (flash > 0) {
        const r = Math.max(4, field.radius) * 1.25;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const glow = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
        glow.addColorStop(0, `rgba(255, 255, 255, ${0.6 * flash})`);
        glow.addColorStop(0.7, `rgba(255, 255, 255, ${0.22 * flash})`);
        glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      if (field.maxHp > 0) {
        const ratio = clamp(field.hp / field.maxHp, 0, 1);
        const barWidth = Math.max(16, field.radius * 2.4);
        const barHeight = 3;
        const left = -barWidth / 2;
        const top = -(field.radius + 8);
        ctx.save();
        ctx.fillStyle = 'rgba(8, 10, 18, 0.8)';
        ctx.fillRect(left, top, barWidth, barHeight);
        ctx.fillStyle = field.data?.color ?? color;
        if (ratio > 0) ctx.fillRect(left, top, barWidth * ratio, barHeight);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  drawGrabTether(ctx, grab, fxTime) {
    const { source, target, status } = grab;
    const color = source.definition.color ?? '#ff4664';
    const sx = source.x;
    const sy = source.y;
    const tx = target.x;
    const ty = target.y;
    const dx = tx - sx;
    const dy = ty - sy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const wobble = Math.sin(fxTime * 13 + (status.id.length || 0)) * 6;
    const cpx = (sx + tx) / 2 + nx * wobble;
    const cpy = (sy + ty) / 2 + ny * wobble;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.strokeStyle = hexToRgba(color, 0.2);
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(cpx, cpy, sx, sy);
    ctx.stroke();

    const gradient = ctx.createLinearGradient(tx, ty, sx, sy);
    gradient.addColorStop(0, 'rgba(255, 226, 230, 0.95)');
    gradient.addColorStop(0.5, hexToRgba(color, 0.9));
    gradient.addColorStop(1, hexToRgba(color, 0.32));
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(cpx, cpy, sx, sy);
    ctx.stroke();

    // 从目标持续流向吸血鬼的血色光点
    for (let k = 0; k < 7; k += 1) {
      const t = (fxTime * 1.35 + k / 7) % 1;
      const e = t * t * (3 - 2 * t);
      const inv = 1 - e;
      const px = inv * inv * tx + 2 * inv * e * cpx + e * e * sx;
      const py = inv * inv * ty + 2 * inv * e * cpy + e * e * sy;
      ctx.globalAlpha = 0.35 + 0.6 * Math.sin(Math.PI * t);
      ctx.fillStyle = k % 2 === 0 ? '#ffd6dc' : '#ff5d78';
      ctx.beginPath();
      ctx.arc(px, py, 2.3 + 1.1 * Math.sin(t * Math.PI), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawStatusLabel(ctx, entity, sim, view) {
    const control = entity.statuses.find((s) => s.control && !s.removed);
    if (!control) return;
    const isGrab = control.type === 'grab';
    const timeText = `${Math.max(0, control.remaining).toFixed(1)}s`;
    const text = isGrab ? `被咬合 ${timeText}` : `${control.label} ${timeText}`;
    ctx.save();
    ctx.font = `700 12px ${FONT}`;
    const textWidth = ctx.measureText(text).width;
    const pillWidth = Math.max(86, textWidth + 24);
    const pillHeight = 25;
    const x = clamp(entity.x, pillWidth / 2 + 6, view.width - pillWidth / 2 - 6);
    let y = entity.y + entity.radius + 26;
    if (y + pillHeight / 2 > view.height - 8) {
      y = entity.y - entity.radius - 27;
    }
    y = clamp(y, pillHeight / 2 + 6, view.height - pillHeight / 2 - 6);
    const left = x - pillWidth / 2;
    const top = y - pillHeight / 2;
    ctx.fillStyle = 'rgba(12, 9, 18, 0.9)';
    ctx.strokeStyle = isGrab ? 'rgba(255, 122, 142, 0.8)' : 'rgba(255, 186, 104, 0.8)';
    ctx.lineWidth = 1.2;
    roundRectPath(ctx, left, top, pillWidth, pillHeight, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe6e2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y - 2.5);
    // 剩余时间进度条
    const progress = clamp(control.duration > 0 ? control.remaining / control.duration : 0, 0, 1);
    const barWidth = pillWidth - 16;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(left + 8, top + pillHeight - 4.5);
    ctx.lineTo(left + 8 + barWidth, top + pillHeight - 4.5);
    ctx.stroke();
    ctx.strokeStyle = isGrab ? '#ff6b84' : '#ffb86b';
    ctx.beginPath();
    ctx.moveTo(left + 8, top + pillHeight - 4.5);
    ctx.lineTo(left + 8 + barWidth * progress, top + pillHeight - 4.5);
    ctx.stroke();
    ctx.restore();
  }
}
