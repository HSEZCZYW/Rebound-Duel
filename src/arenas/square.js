import { bounceInRect } from '../physics/bounds.js';

const TAU = Math.PI * 2;

/**
 * 标准正方形竞技场：四面墙反弹、左右分离出生点、极简深色网格表现。
 */
export const squareArena = {
  id: 'square',
  name: '正方形竞技场',
  description: '四面镜墙 · 640 × 640 · 经典对决',
  width: 640,
  height: 640,
  defaults: { width: 640, height: 640 },
  // 可选场景数据：障碍物/危险区/环境效果由场景自身的 constrain*/update 钩子解释
  obstacles: [],
  hazards: [],
  environment: {},
  spawnPoints: [
    { x: 150, y: 320 },
    { x: 490, y: 320 }
  ],

  getSpawnPoints(count, rng, arenaConfig) {
    const width = arenaConfig?.width ?? this.width;
    const height = arenaConfig?.height ?? this.height;
    if (count === 2) {
      return [
        { x: width * 0.234375, y: height * 0.5 },
        { x: width * 0.765625, y: height * 0.5 }
      ];
    }
    // 为未来 3 个以上角色提供环形出生点。
    const cx = width / 2;
    const cy = height / 2;
    const ring = Math.min(width, height) * 0.33;
    const phase = rng ? rng.range(0, TAU) : 0;
    return Array.from({ length: count }, (_, i) => {
      const angle = -Math.PI / 2 + phase + (i / count) * TAU;
      return { x: cx + Math.cos(angle) * ring, y: cy + Math.sin(angle) * ring };
    });
  },

  /** 球体四面墙反弹。由核心在移动后调用。 */
  constrainBall(ball, radius, context) {
    const hit = bounceInRect(
      ball,
      radius,
      context.width,
      context.height,
      context.restitution ?? 1
    );
    // 可选的通用墙壁碰撞通知：只对真正发生速度反向的墙面接触回调，
    // 旧场景契约仍只返回 boolean，不实现回调的场景完全兼容。
    if (hit.rebounded && typeof context?.onWallContact === 'function') {
      for (const contact of hit.contacts) {
        context.onWallContact(ball, {
          ...contact,
          radius,
          time: context.time,
          arenaId: this.id
        });
      }
    }
    return hit.bounced;
  },

  /** 卡牌等投射物的墙壁反弹；margin 为视觉/碰撞外接半径。 */
  constrainProjectile(projectile, context) {
    const margin = projectile.wallRadius ?? projectile.hitRadius ?? 0;
    return bounceInRect(
      projectile,
      margin,
      context.width,
      context.height,
      context.restitution ?? 1
    ).bounced;
  },

  /** 可选的模拟钩子：当前正方形场景没有额外环境效果。 */
  update() {},

  drawBackdrop(ctx, view) {
    const { width, height, fxTime } = view;
    const cx = width / 2;
    const cy = height / 2;

    // 深色基底
    ctx.fillStyle = '#070a12';
    ctx.fillRect(0, 0, width, height);
    const floor = ctx.createRadialGradient(cx, cy * 0.82, 20, cx, cy, width * 0.74);
    floor.addColorStop(0, '#1a2238');
    floor.addColorStop(0.42, '#111827');
    floor.addColorStop(0.8, '#0a0e19');
    floor.addColorStop(1, '#060810');
    ctx.fillStyle = floor;
    ctx.fillRect(0, 0, width, height);

    // 两束极淡的斜向灯光，增加空间层次
    ctx.save();
    const sweep = Math.sin(fxTime * 0.22) * 26;
    const beam = ctx.createLinearGradient(0, 0, width, height * 0.7);
    beam.addColorStop(0, 'rgba(126, 145, 255, 0.075)');
    beam.addColorStop(0.45, 'rgba(126, 145, 255, 0.012)');
    beam.addColorStop(1, 'rgba(126, 145, 255, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(width * 0.46 + sweep, 0);
    ctx.lineTo(width * 0.12 + sweep, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();
    const beam2 = ctx.createLinearGradient(width, 0, 0, height * 0.8);
    beam2.addColorStop(0, 'rgba(255, 88, 118, 0.045)');
    beam2.addColorStop(0.5, 'rgba(255, 88, 118, 0.008)');
    beam2.addColorStop(1, 'rgba(255, 88, 118, 0)');
    ctx.fillStyle = beam2;
    ctx.beginPath();
    ctx.moveTo(width, 0);
    ctx.lineTo(width * 0.62 - sweep, 0);
    ctx.lineTo(width * 0.96 - sweep, height);
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 64 单位细网格
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(148, 163, 205, 0.055)';
    ctx.beginPath();
    for (let x = 64; x < width; x += 64) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 64; y < height; y += 64) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    // 中轴与四等分线略强
    ctx.strokeStyle = 'rgba(165, 180, 225, 0.085)';
    ctx.beginPath();
    ctx.moveTo(cx + 0.5, 0);
    ctx.lineTo(cx + 0.5, height);
    ctx.moveTo(0, cy + 0.5);
    ctx.lineTo(width, cy + 0.5);
    ctx.stroke();

    // 中央徽记：同心圆、菱形与准星
    ctx.strokeStyle = 'rgba(164, 180, 230, 0.10)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, 78, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(164, 180, 230, 0.065)';
    ctx.beginPath();
    ctx.arc(cx, cy, 148, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(164, 180, 230, 0.12)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 148);
    ctx.lineTo(cx, cy - 118);
    ctx.moveTo(cx, cy + 118);
    ctx.lineTo(cx, cy + 148);
    ctx.moveTo(cx - 148, cy);
    ctx.lineTo(cx - 118, cy);
    ctx.moveTo(cx + 118, cy);
    ctx.lineTo(cx + 148, cy);
    ctx.stroke();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = 'rgba(164, 180, 230, 0.11)';
    ctx.strokeRect(-30, -30, 60, 60);
    ctx.strokeStyle = 'rgba(164, 180, 230, 0.06)';
    ctx.strokeRect(-52, -52, 104, 104);
    ctx.restore();
    ctx.fillStyle = 'rgba(200, 212, 245, 0.16)';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.4, 0, TAU);
    ctx.fill();
    ctx.restore();

    // 边缘压暗
    const vignette = ctx.createRadialGradient(cx, cy, width * 0.3, cx, cy, width * 0.72);
    vignette.addColorStop(0, 'rgba(3, 5, 10, 0)');
    vignette.addColorStop(0.72, 'rgba(3, 5, 10, 0.16)');
    vignette.addColorStop(1, 'rgba(3, 5, 10, 0.58)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);

    // 场地四角的细小标尺
    ctx.save();
    ctx.fillStyle = 'rgba(172, 186, 224, 0.32)';
    ctx.font = '500 10px "Bahnschrift", "Segoe UI", monospace';
    ctx.textBaseline = 'top';
    ctx.fillText('SQUARE // 640', 18, 17);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('BALL ARENA · AUTO', width - 18, height - 15);
    ctx.restore();
  },

  drawForeground(ctx, view) {
    const { width, height } = view;
    ctx.save();

    // 内框与角标：压在球体边缘之上，让场地更利落
    const frameGradient = ctx.createLinearGradient(0, 0, width, height);
    frameGradient.addColorStop(0, 'rgba(196, 208, 245, 0.42)');
    frameGradient.addColorStop(0.5, 'rgba(138, 154, 200, 0.2)');
    frameGradient.addColorStop(1, 'rgba(196, 208, 245, 0.34)');
    ctx.strokeStyle = frameGradient;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(1.25, 1.25, width - 2.5, height - 2.5);

    ctx.strokeStyle = 'rgba(206, 218, 250, 0.55)';
    ctx.lineWidth = 2;
    const inset = 12;
    const len = 24;
    ctx.beginPath();
    // 左上
    ctx.moveTo(inset, inset + len);
    ctx.lineTo(inset, inset);
    ctx.lineTo(inset + len, inset);
    // 右上
    ctx.moveTo(width - inset - len, inset);
    ctx.lineTo(width - inset, inset);
    ctx.lineTo(width - inset, inset + len);
    // 左下
    ctx.moveTo(inset, height - inset - len);
    ctx.lineTo(inset, height - inset);
    ctx.lineTo(inset + len, height - inset);
    // 右下
    ctx.moveTo(width - inset - len, height - inset);
    ctx.lineTo(width - inset, height - inset);
    ctx.lineTo(width - inset, height - inset - len);
    ctx.stroke();

    // 四边中点的短刻度
    ctx.strokeStyle = 'rgba(206, 218, 250, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width / 2, 2);
    ctx.lineTo(width / 2, 12);
    ctx.moveTo(width / 2, height - 2);
    ctx.lineTo(width / 2, height - 12);
    ctx.moveTo(2, height / 2);
    ctx.lineTo(12, height / 2);
    ctx.moveTo(width - 2, height / 2);
    ctx.lineTo(width - 12, height / 2);
    ctx.stroke();
    ctx.restore();
  }
};
