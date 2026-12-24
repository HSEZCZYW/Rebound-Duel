import { DEFAULT_CONFIG } from '../config/defaults.js';
import { EPS, turnToward } from '../physics/circles.js';
import { TAU } from './shared.js';

const FALLBACK = DEFAULT_CONFIG.characters.magnetist;

function polarityColor(skill, polarity) {
  return polarity === 'attract'
    ? (skill.colorAttract || '#ff5fa2')
    : (skill.colorRepel || '#5fb8ff');
}

function drawMagnetistBody(ctx, ball, view) {
  const R = ball.radius;
  const polarity = ball.state?.polarity === 'repel' ? 'repel' : 'attract';
  const accent = polarity === 'attract' ? '#ff87bd' : '#8bd4ff';
  const pulse = 0.5 + 0.5 * Math.sin(view.fxTime * 5);
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = 14 + pulse * 5;
  const body = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.08, 0, 0, R * 1.05);
  body.addColorStop(0, '#f6e8ff');
  body.addColorStop(0.32, polarity === 'attract' ? '#d84f92' : '#3f8fd4');
  body.addColorStop(0.72, '#44306e');
  body.addColorStop(1, '#1c1238');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(242, 232, 255, 0.74)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R - 0.8, 0, TAU);
  ctx.stroke();
  // 马蹄磁铁徽记
  ctx.save();
  ctx.rotate(Math.PI);
  ctx.strokeStyle = '#ff6a9f';
  ctx.lineWidth = R * 0.26;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.4, 0, Math.PI, false);
  ctx.stroke();
  ctx.strokeStyle = '#65bdf5';
  ctx.lineWidth = R * 0.26;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.4, Math.PI, TAU, false);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = accent;
  ctx.font = `800 ${R * 0.62}px "Bahnschrift", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(polarity === 'attract' ? '−' : '+', 0, R * 0.04);
}

export const magnetistDefinition = {
  id: 'magnetist',
  name: '磁力师',
  title: '两极操控者',
  role: '吸引排斥 · 路径干扰',
  description: '交替释放吸引场与排斥场：在力场内扭曲敌人移动方向，并每次脉冲造成伤害。',
  color: '#d45a9d',
  accent: '#d9e9ff',
  menuOrder: 15,
  hud: { detailLabel: '磁极', detailText: '吸引/排斥交替 · 扭曲移动方向' },
  defaults: FALLBACK,

  getInitialCooldown(characterConfig) {
    const value = Number(characterConfig.skill.initialCooldown);
    return Number.isFinite(value) && value > 0 ? value : 0;
  },

  getCooldownDuration(characterConfig) {
    return Number(characterConfig.skill.cooldown) || 0;
  },

  createState() {
    return { polarity: 'attract', pulses: 0 };
  },

  update(ctx, self) {
    const skill = self.config.skill;
    if (ctx.isSkillBlocked(self)) return;
    if (self.cooldown > EPS) return;
    const maxActive = Math.max(1, Math.floor(Number(skill.maxActive) || 1));
    if (ctx.fieldsOf(self.id, 'magnetField').length >= maxActive) return;
    const polarity = self.state.polarity === 'repel' ? 'repel' : 'attract';
    const color = polarityColor(skill, polarity);
    const fieldRadius = Math.max(20, Number(skill.fieldRadius) || 190);
    const field = ctx.spawnField({
      kind: 'magnetField',
      sourceId: self.id,
      x: self.x,
      y: self.y,
      radius: fieldRadius,
      lifetime: Math.max(0.1, Number(skill.fieldDuration) || 0.9),
      data: { polarity, color, hitSet: new Set() },
      onUpdate(fieldCtx, magnet, dt) {
        const owner = fieldCtx.getEntity(magnet.sourceId);
        if (!owner || !owner.alive) return;
        magnet.x = owner.x;
        magnet.y = owner.y;
        const turnRate = Math.max(0, Number(skill.pullTurnRate) || 5.2);
        const damage = Number(skill.damage) || 0;
        for (const enemy of fieldCtx.hostileTargets(owner)) {
          if (!enemy.alive) continue;
          const dx = owner.x - enemy.x;
          const dy = owner.y - enemy.y;
          const dist = Math.hypot(dx, dy);
          if (dist > magnet.radius + enemy.radius * 0.3) continue;
          if (!magnet.data.hitSet.has(enemy.id)) {
            const dealt = fieldCtx.dealDamage(owner, enemy, damage, {
              skillId: skill.id,
              kind: polarity === 'attract' ? 'magnetAttract' : 'magnetRepel',
              polarity,
              label: skill.name,
              color
            });
            if (dealt > 0) {
              magnet.data.hitSet.add(enemy.id);
              fieldCtx.emit('hit', {
                sourceId: owner.id,
                targetId: enemy.id,
                skillId: skill.id,
                kind: polarity === 'attract' ? 'magnetAttract' : 'magnetRepel',
                polarity,
                amount: damage,
                x: enemy.x,
                y: enemy.y
              });
            }
            if (fieldCtx.finished) return;
          }
          if (!enemy.alive) continue;
          if (enemy.isSummon) continue;
          // 吸引：朝磁力师转向；排斥：背离磁力师转向。保持速度大小不变。
          const desired = polarity === 'attract'
            ? Math.atan2(owner.y - enemy.y, owner.x - enemy.x)
            : Math.atan2(enemy.y - owner.y, enemy.x - owner.x);
          const speed = Math.hypot(enemy.vx, enemy.vy);
          if (speed > 1e-6) {
            const current = Math.atan2(enemy.vy, enemy.vx);
            const next = turnToward(current, desired, turnRate * dt);
            enemy.vx = Math.cos(next) * speed;
            enemy.vy = Math.sin(next) * speed;
          }
        }
      }
    });
    if (!field) return;
    self.state.polarity = polarity === 'attract' ? 'repel' : 'attract';
    self.state.pulses += 1;
    self.cooldown = Math.max(0, Number(skill.cooldown) || 0);
    ctx.emit('cast', {
      entityId: self.id,
      characterId: self.characterId,
      skillId: skill.id,
      label: skill.name,
      polarity,
      phase: polarity,
      x: self.x,
      y: self.y,
      color
    });
  },

  draw(ctx, ball, view) {
    drawMagnetistBody(ctx, ball, view);
  },

  drawField(ctx, field, view) {
    const polarity = field.data?.polarity === 'repel' ? 'repel' : 'attract';
    const color = field.data?.color ?? (polarity === 'attract' ? '#ff5fa2' : '#5fb8ff');
    const r = field.radius;
    const life = Math.max(0.01, field.lifetime);
    const fade = Math.max(0, Math.min(1, (life - field.age) / 0.25));
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = (polarity === 'attract' ? 1 : -1) * view.fxTime * 55;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = fade * 0.22;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = fade * 0.85;
    ctx.lineWidth = 1.8;
    // 场线：吸引时向内收束，排斥时向外扩散
    for (let i = 0; i < 10; i += 1) {
      const base = (i * TAU) / 10 + view.fxTime * 0.35;
      const phase = (view.fxTime * 0.85 + i * 0.17) % 1;
      const t = polarity === 'attract' ? 1 - phase : phase;
      const start = r * (0.28 + t * 0.62);
      const len = r * 0.14;
      const end = polarity === 'attract' ? start - len : start + len;
      ctx.beginPath();
      ctx.moveTo(Math.cos(base) * start, Math.sin(base) * start);
      ctx.lineTo(Math.cos(base + 0.05) * end, Math.sin(base + 0.05) * end);
      ctx.stroke();
    }
    // 中心极性符号
    ctx.globalAlpha = fade;
    ctx.fillStyle = color;
    ctx.font = `800 ${Math.max(22, r * 0.2)}px "Bahnschrift", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(polarity === 'attract' ? '−' : '+', 0, 0);
    ctx.restore();
  }
};
