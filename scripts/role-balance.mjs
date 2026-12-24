import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfig, resolveBasicAttackConfig, resolveCharacterConfig } from '../src/config/config.js';
import { characterRegistry } from '../src/characters/registry.js';
import { arenaRegistry } from '../src/arenas/registry.js';
import { playHeadlessMatch } from '../src/game/session.js';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');

const MELEE_IDS = ['vampire', 'lancer', 'guardian', 'blade_dancer', 'phantom', 'web_hunter', 'counterpuncher'];
const RANGED_IDS = [
  'magician', 'demolitionist', 'poisoner', 'frost_mage', 'stormcaller',
  'boomeranger', 'engineer', 'cannoneer', 'magnetist', 'swarmkeeper'
];
const DEFAULT_SEEDS = [1000, 2000];
const ARENA_ID = 'square';

const round = (value, digits = 4) => {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
const pct = (value) => `${(value * 100).toFixed(2)}%`;

function parseArgs(argv) {
  const opts = {
    out: 'reports/basic-role-balance.json',
    seeds: [...DEFAULT_SEEDS],
    label: '近战×远程基础定位交叉筛查',
    quiet: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = () => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`参数 ${token} 缺少取值`);
      return value;
    };
    if (token === '--out') opts.out = next();
    else if (token === '--label') opts.label = next();
    else if (token === '--seeds') {
      const seeds = next().split(',').map((s) => Number(s.trim()));
      if (!seeds.length || seeds.some((s) => !Number.isInteger(s) || s < 0 || s > 0xffffffff)) {
        throw new Error('--seeds 需要 1–2 个 0–4294967295 的整数，用逗号分隔');
      }
      opts.seeds = seeds.slice(0, 2);
    } else if (token === '--quiet') opts.quiet = true;
    else if (token === '--help' || token === '-h') {
      console.log([
        '用法：node scripts/role-balance.mjs [选项]',
        '  7 名近战 × 10 名远程全部配对；每个配对的固定种子各交换先后手（P1/P2）一次。',
        '  --seeds 1000,2000  固定种子列表（1–2 个；默认 1000,2000；2 个种子共 280 场）',
        '  --out FILE         JSON 报告输出路径（默认 reports/basic-role-balance.json）',
        '  --label TEXT       报告标签',
        '  --quiet            只输出 JSON 路径'
      ].join('\n'));
      process.exit(0);
    } else {
      throw new Error(`未知参数：${token}`);
    }
  }
  return opts;
}

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  return sorted[base];
}

function durationSummary(durations) {
  const sorted = [...durations].sort((a, b) => a - b);
  const total = durations.reduce((sum, value) => sum + value, 0);
  const mean = durations.length ? total / durations.length : 0;
  return {
    min: round(sorted[0] ?? 0, 3),
    max: round(sorted.at(-1) ?? 0, 3),
    mean: round(mean, 3),
    median: round(quantile(sorted, 0.5), 3),
    p10: round(quantile(sorted, 0.1), 3),
    p90: round(quantile(sorted, 0.9), 3)
  };
}

function rosterEntry(config, id) {
  const definition = characterRegistry.get(id);
  const characterConfig = resolveCharacterConfig(definition, config);
  const basic = resolveBasicAttackConfig(characterConfig, config);
  return {
    id,
    name: definition.name,
    maxHp: Number(characterConfig.maxHp),
    speed: Number(characterConfig.speed),
    radius: Number(characterConfig.radius),
    basicAttack: {
      mode: basic.mode,
      damage: basic.damage,
      cooldown: basic.cooldown,
      ...(basic.mode === 'ranged'
        ? {
            range: basic.range,
            speed: basic.speed,
            hitRadius: basic.hitRadius,
            lifetime: basic.lifetime,
            maxBounces: basic.maxBounces,
            visual: basic.visual ?? null
          }
        : { reach: basic.reach, knockback: basic.knockback })
    }
  };
}

function runScreening(opts) {
  const config = createConfig();
  const startedAt = Date.now();
  const overall = { meleeWins: 0, rangedWins: 0, draws: 0, timeouts: 0, knockouts: 0 };
  const durations = [];
  const durationsByRoleWin = { melee: [], ranged: [], draw: [] };
  const characterStats = new Map();
  for (const id of [...MELEE_IDS, ...RANGED_IDS]) {
    characterStats.set(id, {
      id,
      name: characterRegistry.get(id).name,
      role: MELEE_IDS.includes(id) ? 'melee' : 'ranged',
      games: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      timeouts: 0,
      durationTotal: 0
    });
  }
  const pairs = [];

  for (const meleeId of MELEE_IDS) {
    for (const rangedId of RANGED_IDS) {
      const pairStats = {
        meleeId,
        meleeName: characterRegistry.get(meleeId).name,
        rangedId,
        rangedName: characterRegistry.get(rangedId).name,
        games: 0,
        meleeWins: 0,
        rangedWins: 0,
        draws: 0,
        durationTotal: 0
      };
      for (const seed of opts.seeds) {
        for (const meleeSlot of [0, 1]) {
          const fighterIds = meleeSlot === 0 ? [meleeId, rangedId] : [rangedId, meleeId];
          const sim = playHeadlessMatch({
            seed,
            fighterIds,
            arenaId: ARENA_ID,
            config,
            characterRegistry,
            arenaRegistry
          });
          const result = sim.result;
          const meleeEntity = sim.entities[meleeSlot];
          const rangedEntity = sim.entities[1 - meleeSlot];
          const meleeWon = result.winnerId === meleeEntity.id;
          const rangedWon = result.winnerId === rangedEntity.id;
          pairStats.games += 1;
          pairStats.durationTotal += result.duration;
          overall.timeouts += result.timedOut ? 1 : 0;
          overall.knockouts += result.timedOut ? 0 : 1;
          durations.push(result.duration);

          const mStats = characterStats.get(meleeId);
          const rStats = characterStats.get(rangedId);
          for (const [stats, won] of [[mStats, meleeWon], [rStats, rangedWon]]) {
            stats.games += 1;
            stats.durationTotal += result.duration;
            stats.timeouts += result.timedOut ? 1 : 0;
            if (result.winnerId === null) stats.draws += 1;
            else if (won) stats.wins += 1;
            else stats.losses += 1;
          }
          if (meleeWon) {
            overall.meleeWins += 1;
            pairStats.meleeWins += 1;
            durationsByRoleWin.melee.push(result.duration);
          } else if (rangedWon) {
            overall.rangedWins += 1;
            pairStats.rangedWins += 1;
            durationsByRoleWin.ranged.push(result.duration);
          } else {
            overall.draws += 1;
            pairStats.draws += 1;
            durationsByRoleWin.draw.push(result.duration);
          }
        }
      }
      pairStats.durationMean = round(pairStats.durationTotal / pairStats.games, 3);
      delete pairStats.durationTotal;
      pairs.push(pairStats);
    }
  }

  const totalGames = overall.meleeWins + overall.rangedWins + overall.draws;
  const nonDraw = totalGames - overall.draws;
  const elapsedMs = Date.now() - startedAt;
  const characters = [...characterStats.values()].map((stats) => {
    const winRate = stats.games ? stats.wins / stats.games : 0;
    const nonDrawGames = stats.games - stats.draws;
    return {
      ...stats,
      winRate: round(winRate, 4),
      nonDrawWinRate: round(nonDrawGames ? stats.wins / nonDrawGames : 0, 4),
      durationMean: round(stats.games ? stats.durationTotal / stats.games : 0, 3),
      durationTotal: undefined,
      extreme: winRate > 0.65 || winRate < 0.35
    };
  }).map(({ durationTotal, ...rest }) => rest);

  const sortedByWin = [...characters].sort((a, b) => b.winRate - a.winRate || a.id.localeCompare(b.id));
  const strong = sortedByWin.filter((c) => c.winRate >= 0.65).map((c) => c.id);
  const weak = sortedByWin.filter((c) => c.winRate <= 0.35).map((c) => c.id);
  const meleeWinRate = totalGames ? overall.meleeWins / totalGames : 0;
  const rangedWinRate = totalGames ? overall.rangedWins / totalGames : 0;

  return {
    schemaVersion: 1,
    label: opts.label,
    generatedAt: new Date().toISOString(),
    arenaId: ARENA_ID,
    seeds: opts.seeds,
    orientations: ['melee-p1', 'melee-p2'],
    pairingCount: MELEE_IDS.length * RANGED_IDS.length,
    gamesPerPair: opts.seeds.length * 2,
    totalGames,
    runtimeMs: elapsedMs,
    config: {
      simulation: {
        fixedDt: config.simulation.fixedDt,
        maxMatchTime: config.simulation.maxMatchTime,
        speedCapFactor: config.simulation.speedCapFactor,
        minSpeedFactor: config.simulation.minSpeedFactor,
        speedRecoveryRate: config.simulation.speedRecoveryRate
      },
      battle: {
        initialAimJitter: config.battle.initialAimJitter,
        steeringRate: config.battle.steeringRate
      },
      combat: {
        basicAttack: { ...config.combat.basicAttack },
        rangedBasicAttack: { ...config.combat.rangedBasicAttack }
      },
      meleeRoster: MELEE_IDS.map((id) => rosterEntry(config, id)),
      rangedRoster: RANGED_IDS.map((id) => rosterEntry(config, id))
    },
    overall: {
      meleeWins: overall.meleeWins,
      rangedWins: overall.rangedWins,
      draws: overall.draws,
      timeouts: overall.timeouts,
      knockouts: overall.knockouts,
      meleeWinRate: round(meleeWinRate, 4),
      rangedWinRate: round(rangedWinRate, 4),
      drawRate: round(totalGames ? overall.draws / totalGames : 0, 4),
      meleeNonDrawWinRate: round(nonDraw ? overall.meleeWins / nonDraw : 0, 4),
      rangedNonDrawWinRate: round(nonDraw ? overall.rangedWins / nonDraw : 0, 4)
    },
    durationSeconds: {
      overall: durationSummary(durations),
      whenMeleeWins: durationSummary(durationsByRoleWin.melee),
      whenRangedWins: durationSummary(durationsByRoleWin.ranged)
    },
    balanceChecks: {
      bothRolesWithin40to60: meleeWinRate >= 0.4 && meleeWinRate <= 0.6
        && rangedWinRate >= 0.4 && rangedWinRate <= 0.6,
      noAnomalies: overall.meleeWins + overall.rangedWins + overall.draws === totalGames,
      withinGameBudget: totalGames >= 140 && totalGames <= 280
    },
    extremes: {
      threshold: 0.35,
      strong,
      weak,
      highest: sortedByWin.slice(0, 3).map((c) => ({ id: c.id, role: c.role, winRate: c.winRate })),
      lowest: sortedByWin.slice(-3).reverse().map((c) => ({ id: c.id, role: c.role, winRate: c.winRate }))
    },
    characters,
    pairs
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const report = runScreening(opts);
  const outPath = path.resolve(ROOT, opts.out);
  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  await fsp.writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  if (!opts.quiet) {
    const o = report.overall;
    console.log(`[role-balance] ${report.label}：${report.totalGames} 场（${report.pairingCount} 配对 × ${report.gamesPerPair} 场，种子 ${report.seeds.join(',')}，交换先后手）`);
    console.log(`[role-balance] 近战 ${o.meleeWins} 胜（${pct(o.meleeWinRate)}） · 远程 ${o.rangedWins} 胜（${pct(o.rangedWinRate)}） · 平局 ${o.draws} · 超时 ${o.timeouts}`);
    console.log(`[role-balance] 时长：均值 ${report.durationSeconds.overall.mean}s，中位 ${report.durationSeconds.overall.median}s，P10–P90 ${report.durationSeconds.overall.p10}–${report.durationSeconds.overall.p90}s`);
    console.log('[role-balance] 各角色跨类型胜率：');
    for (const role of ['melee', 'ranged']) {
      const group = report.characters.filter((c) => c.role === role);
      console.log(`  ${role === 'melee' ? '近战' : '远程'}：${group.map((c) => `${c.name} ${(c.winRate * 100).toFixed(1)}%`).join(' · ')}`);
    }
    console.log(`[role-balance] 明显偏强（≥65%）：${report.extremes.strong.join(', ') || '无'}；明显偏弱（≤35%）：${report.extremes.weak.join(', ') || '无'}`);
    console.log(`[role-balance] 40%–60% 检查：${report.balanceChecks.bothRolesWithin40to60 ? '通过' : '未通过'} · 耗时 ${report.runtimeMs} ms`);
    console.log(`[role-balance] JSON：${path.relative(ROOT, outPath).replaceAll('\\', '/')}`);
  }
}

main().catch((error) => {
  console.error(`[role-balance] 失败：${error.message}`);
  process.exitCode = 1;
});
