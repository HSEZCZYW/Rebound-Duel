import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfig } from '../src/config/config.js';
import { characterRegistry } from '../src/characters/registry.js';
import { arenaRegistry } from '../src/arenas/registry.js';
import { playHeadlessMatch } from '../src/game/session.js';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');

const pct = (value) => `${(value * 100).toFixed(2)}%`;
const round = (value, digits = 4) => {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function parseValue(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function setDeep(target, dottedPath, value) {
  const keys = dottedPath.split('.').filter(Boolean);
  if (!keys.length) throw new Error('空的覆盖路径');
  let cursor = target;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = keys[i];
    if (cursor[key] == null || typeof cursor[key] !== 'object' || Array.isArray(cursor[key])) {
      cursor[key] = {};
    }
    cursor = cursor[key];
  }
  cursor[keys[keys.length - 1]] = value;
}

function parseArgs(argv) {
  const opts = {
    games: 240,
    seedStart: 1000,
    seedEnd: null,
    out: 'reports/balance.json',
    md: 'reports/balance.md',
    label: '当前配置',
    compare: null,
    overrides: {},
    quiet: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = () => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`参数 ${token} 缺少取值`);
      return value;
    };
    if (token === '--games') opts.games = Number(next());
    else if (token === '--seed-start') opts.seedStart = Number(next());
    else if (token === '--seed-end') opts.seedEnd = Number(next());
    else if (token === '--out') opts.out = next();
    else if (token === '--md') opts.md = next();
    else if (token === '--label') opts.label = next();
    else if (token === '--compare') opts.compare = next();
    else if (token === '--set') {
      const raw = next();
      const eq = raw.indexOf('=');
      if (eq <= 0) throw new Error(`--set 需要 path=value 形式：${raw}`);
      setDeep(opts.overrides, raw.slice(0, eq), parseValue(raw.slice(eq + 1)));
    } else if (token === '--quiet') opts.quiet = true;
    else if (token === '--help' || token === '-h') {
      console.log(
        [
          '用法：node scripts/simulate.mjs [选项]',
          '  --games N            对局数量（默认 240）',
          '  --seed-start N       起始固定种子（默认 1000；对局使用 seedStart..seedStart+N-1）',
          '  --seed-end N         结束固定种子（含）；给出时覆盖 --games',
          '  --out FILE           JSON 报告输出路径（默认 reports/balance.json）',
          '  --md FILE            Markdown 报告输出路径（默认 reports/balance.md）',
          '  --label TEXT         报告标签（默认「当前配置」）',
          '  --set a.b.c=value    临时覆盖配置，可重复；value 按 JSON 解析',
          '  --compare FILE       与另一份统计 JSON（相同种子集）做对比',
          '  --quiet              只输出 JSON 路径与简要结论'
        ].join('\n')
      );
      process.exit(0);
    } else {
      throw new Error(`未知参数：${token}`);
    }
  }
  if (!Number.isInteger(opts.games) || opts.games < 1) throw new Error('--games 必须为正整数');
  if (!Number.isInteger(opts.seedStart) || opts.seedStart < 0 || opts.seedStart > 0xffffffff) {
    throw new Error('--seed-start 必须为 0–4294967295 的整数');
  }
  if (opts.seedEnd != null && (!Number.isInteger(opts.seedEnd) || opts.seedEnd < opts.seedStart)) {
    throw new Error('--seed-end 必须为不小于 seed-start 的整数');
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

const HISTOGRAM_EDGES = [0, 15, 30, 45, 60, 75, 90, 105, 120];

function buildDurationStats(durations) {
  const sorted = [...durations].sort((a, b) => a - b);
  const total = durations.reduce((sum, value) => sum + value, 0);
  const mean = total / durations.length;
  const variance = durations.reduce((sum, value) => sum + (value - mean) ** 2, 0) / durations.length;
  const histogram = [];
  for (let i = 0; i < HISTOGRAM_EDGES.length - 1; i += 1) {
    const lo = HISTOGRAM_EDGES[i];
    const hi = HISTOGRAM_EDGES[i + 1];
    const last = i === HISTOGRAM_EDGES.length - 2;
    const count = sorted.filter((value) => value >= lo && (last ? value <= hi + 1e-9 : value < hi)).length;
    histogram.push({ label: `${lo}–${hi} 秒`, min: lo, max: hi, count, share: count / sorted.length });
  }
  const countInRange = (lo, hi) => sorted.filter((value) => value >= lo && value <= hi).length;
  return {
    min: round(sorted[0], 3),
    max: round(sorted.at(-1), 3),
    mean: round(mean, 3),
    median: round(quantile(sorted, 0.5), 3),
    stdev: round(Math.sqrt(variance), 3),
    p10: round(quantile(sorted, 0.1), 3),
    p25: round(quantile(sorted, 0.25), 3),
    p75: round(quantile(sorted, 0.75), 3),
    p90: round(quantile(sorted, 0.9), 3),
    target20to90Count: countInRange(20, 90),
    target20to90Rate: round(countInRange(20, 90) / sorted.length, 4),
    histogram
  };
}

function inspectAnomalies(sim, seed, config) {
  const anomalies = [];
  const add = (message) => anomalies.push({ seed, message });
  const events = sim.events.all();
  const [p1, p2] = sim.entities;
  const result = sim.result;
  const simCfg = config.simulation;
  const characters = [p1, p2];

  if (!sim.finished) add('模拟未结束');
  if (!result) add('缺少 result');
  if (!events.length || events[0].type !== 'battleStart') add('首个事件不是 battleStart');
  if (!events.length || events.at(-1).type !== 'battleEnd') add('末个事件不是 battleEnd');
  if (events.filter((event) => event.type === 'battleStart').length !== 1) add('battleStart 数量不为 1');
  if (events.filter((event) => event.type === 'battleEnd').length !== 1) add('battleEnd 数量不为 1');
  const endIndex = events.findIndex((event) => event.type === 'battleEnd');
  if (endIndex >= 0 && endIndex !== events.length - 1) add('battleEnd 之后仍有事件');

  for (const entity of characters) {
    const values = [entity.x, entity.y, entity.vx, entity.vy, entity.hp, entity.maxHp, entity.facing, entity.cooldown];
    if (!values.every(Number.isFinite)) add(`${entity.id} 存在非有限数值`);
    if (!(entity.hp >= 0 && entity.hp <= entity.maxHp + 1e-9)) add(`${entity.id} 最终生命越界：${entity.hp}`);
    if (entity.statuses.length !== 0) add(`${entity.id} 结束后残留 ${entity.statuses.length} 个状态`);
    if (entity.state?.activeGrab) add(`${entity.id} 结束后仍持有抓取引用`);
    const damageTaken = events
      .filter((event) => event.type === 'damage' && event.targetId === entity.id)
      .reduce((sum, event) => sum + event.amount, 0);
    const healed = events
      .filter((event) => event.type === 'heal' && event.targetId === entity.id)
      .reduce((sum, event) => sum + event.amount, 0);
    const expected = entity.maxHp - damageTaken + healed;
    if (Math.abs(expected - entity.hp) > 1e-5) {
      add(`${entity.id} 生命不守恒：expected=${expected}, actual=${entity.hp}`);
    }
  }
  if (sim.projectiles.length !== 0) add(`结束后残留 ${sim.projectiles.length} 个投射物`);

  if (result) {
    if (!Number.isFinite(result.duration) || result.duration <= 0) add(`非法时长 ${result.duration}`);
    if (result.duration > simCfg.maxMatchTime + 1e-6) add(`时长超过上限：${result.duration}`);
    if (!['knockout', 'timeout'].includes(result.reason)) add(`未知结束原因 ${result.reason}`);
    if (result.timedOut !== (result.reason === 'timeout')) add('timedOut 与 reason 不一致');
    if (result.isDraw !== (result.winnerId === null)) add('isDraw 与 winnerId 不一致');
    if (result.winnerId !== null && !['p1', 'p2'].includes(result.winnerId)) add(`非法 winnerId ${result.winnerId}`);
    if (result.reason === 'knockout') {
      const loser = sim.getEntity(result.loserId);
      if (!loser || loser.hp !== 0 || loser.alive !== false) add('击倒结算的败者未死亡或生命不为 0');
      if (events.filter((event) => event.type === 'death').length !== 1) add('击倒对局的 death 事件数量不为 1');
    } else {
      const deaths = events.filter((event) => event.type === 'death').length;
      if (deaths !== 0) add('超时对局不应出现 death 事件');
    }
  }

  // 伤害/治疗范围与生命夹紧
  for (const event of events) {
    if (event.type === 'damage' || event.type === 'heal') {
      if (!Number.isFinite(event.amount) || event.amount <= 0) add(`${event.type} 金额非法：${event.amount}`);
      if (!Number.isFinite(event.hpAfter) || event.hpAfter < 0 || event.hpAfter > event.maxHp + 1e-9) {
        add(`${event.type} 后生命越界：${event.hpAfter}/${event.maxHp}`);
      }
      if (event.type === 'damage' && event.hpAfter > event.hpBefore + 1e-9) add('伤害后生命升高');
      if (event.type === 'heal' && event.hpAfter < event.hpBefore - 1e-9) add('治疗后生命降低');
    }
  }

  // 卡牌：最多命中一次、最多反弹 maxBounces 次
  const cardHits = events.filter((event) => event.type === 'hit' && event.kind === 'card');
  const hitIds = cardHits.map((event) => event.projectileId);
  if (new Set(hitIds).size !== hitIds.length) add('存在同一张卡牌多次命中');
  const cardDamages = events.filter((event) => event.type === 'damage' && event.kind === 'card');
  if (new Set(cardDamages.map((event) => event.projectileId)).size !== cardDamages.length) {
    add('存在同一张卡牌多次结算伤害');
  }
  const bounceCounts = new Map();
  for (const event of events.filter((item) => item.type === 'projectileBounce')) {
    bounceCounts.set(event.projectileId, (bounceCounts.get(event.projectileId) ?? 0) + 1);
  }
  const maxBounces = config.characters.magician.skill.cardBounces;
  for (const [id, count] of bounceCounts) {
    if (count > maxBounces) add(`卡牌 ${id} 反弹 ${count} 次超过上限 ${maxBounces}`);
  }
  for (const event of events.filter((item) => item.type === 'projectileExpire' && item.kind === 'card' && item.reason === 'wall')) {
    if ((bounceCounts.get(event.projectileId) ?? 0) !== maxBounces) {
      add(`撞墙销毁的卡牌 ${event.projectileId} 反弹次数不为 ${maxBounces}`);
    }
  }

  // 抓取：尖牙命中 = 控制施加 = 控制解除；吸血跳数不超过配置
  const fangHits = events.filter((event) => event.type === 'hit' && event.kind === 'fang');
  const grabApplies = events.filter((event) => event.type === 'statusApply' && event.statusType === 'grab');
  const grabRemoves = events.filter((event) => event.type === 'statusRemove' && event.statusType === 'grab');
  if (fangHits.length !== grabApplies.length) add(`尖牙命中 ${fangHits.length} 次但施加抓取 ${grabApplies.length} 次`);
  if (grabApplies.length !== grabRemoves.length) add(`施加抓取 ${grabApplies.length} 次但解除 ${grabRemoves.length} 次`);
  if (new Set(grabApplies.map((event) => event.statusId)).size !== grabApplies.length) add('抓取状态 id 重复');
  const ticksTotal = Math.floor(
    config.characters.vampire.skill.controlTime / config.characters.vampire.skill.drainInterval + 1e-9
  );
  for (const apply of grabApplies) {
    const remove = grabRemoves.find((event) => event.statusId === apply.statusId);
    if (!remove) {
      add(`抓取 ${apply.statusId} 未解除`);
      continue;
    }
    if (remove.time < apply.time) add(`抓取 ${apply.statusId} 解除早于施加`);
    const ticks = events.filter(
      (event) =>
        event.type === 'hit' &&
        event.kind === 'drain' &&
        event.targetId === apply.targetId &&
        event.time >= apply.time - 1e-9 &&
        event.time <= remove.time + 1e-9
    );
    if (ticks.length > ticksTotal) add(`抓取 ${apply.statusId} 吸血 ${ticks.length} 次超过上限 ${ticksTotal}`);
    if (remove.reason === 'expired' && ticks.length !== ticksTotal) {
      add(`正常到期的抓取 ${apply.statusId} 吸血 ${ticks.length} 次，应为 ${ticksTotal}`);
    }
  }

  return anomalies;
}

function aggregate(sim, events, config) {
  const hit = (kind) => events.filter((event) => event.type === 'hit' && event.kind === kind);
  const damage = (kind) => events.filter((event) => event.type === 'damage' && event.kind === kind);
  const casts = events.filter((event) => event.type === 'cast');
  const cardHits = hit('card');
  const cardDamages = damage('card');
  const drainHits = hit('drain');
  const drainDamages = damage('drain');
  const heals = events.filter((event) => event.type === 'heal' && event.kind === 'drainHeal');
  const bounceEvents = events.filter((event) => event.type === 'projectileBounce' && event.kind === 'card');
  const expires = events.filter((event) => event.type === 'projectileExpire' && event.kind === 'card');
  const rankCounts = Array.from({ length: 14 }, (_, index) => (index === 0 ? null : 0));
  let cardsThrown = 0;
  let highCardsThrown = 0;
  let castsWithHighCard = 0;
  for (const cast of casts) {
    cardsThrown += cast.count;
    if (cast.cards.some((card) => card.high)) castsWithHighCard += 1;
    for (const card of cast.cards) {
      rankCounts[card.rank] += 1;
      if (card.high) highCardsThrown += 1;
    }
  }
  if (rankCounts[0] === null) rankCounts.shift();
  return {
    vampire: {
      bites: hit('fang').length,
      drainTicks: drainHits.length,
      drainDamage: round(drainDamages.reduce((sum, event) => sum + event.amount, 0), 4),
      drainHealEvents: heals.length,
      drainHealAmount: round(heals.reduce((sum, event) => sum + event.amount, 0), 4),
      fullBites: events.filter(
        (event) => event.type === 'statusRemove' && event.statusType === 'grab' && event.reason === 'expired'
      ).length,
      bitesEndingByDeath: events.filter(
        (event) => event.type === 'statusRemove' && event.statusType === 'grab' && event.reason === 'death'
      ).length,
      bitesEndingByTimeout: events.filter(
        (event) => event.type === 'statusRemove' && event.statusType === 'grab' && event.reason === 'end'
      ).length
    },
    magician: {
      casts: casts.length,
      cardsThrown,
      cardsPerCast: casts.length ? round(cardsThrown / casts.length, 4) : 0,
      castsWithHighCard,
      highCardsThrown,
      highCardRate: cardsThrown ? round(highCardsThrown / cardsThrown, 4) : 0,
      cardHits: cardHits.length,
      cardHitRate: cardsThrown ? round(cardHits.length / cardsThrown, 4) : 0,
      highCardHits: cardHits.filter((event) => event.high).length,
      cardDamage: round(cardDamages.reduce((sum, event) => sum + event.amount, 0), 4),
      highCardDamage: round(
        cardDamages.filter((event) => event.high).reduce((sum, event) => sum + event.amount, 0),
        4
      ),
      cardBounces: bounceEvents.length,
      cardsExpiredByLifetime: expires.filter((event) => event.reason === 'lifetime').length,
      cardsDestroyedByWall: expires.filter((event) => event.reason === 'wall').length,
      rankCounts
    }
  };
}

function sumWithRanges(perGame, pick) {
  const values = perGame.map(pick);
  const total = values.reduce((sum, value) => sum + value, 0);
  return {
    total: round(total, 4),
    perGame: round(total / values.length, 4),
    min: round(Math.min(...values), 4),
    max: round(Math.max(...values), 4)
  };
}

function runBatch(opts) {
  const config = createConfig(opts.overrides);
  const seedStart = opts.seedStart;
  const seedEnd = opts.seedEnd != null ? opts.seedEnd : seedStart + opts.games - 1;
  const seeds = [];
  for (let seed = seedStart; seed <= seedEnd; seed += 1) {
    if (seed > 0xffffffff) throw new Error('种子超出 32 位范围');
    seeds.push(seed);
  }

  const fighterIds = ['vampire', 'magician'];
  const arenaId = 'square';
  const startedAt = Date.now();
  const games = [];
  const anomalies = [];
  const durations = [];
  const perGame = [];
  let p1Wins = 0;
  let p2Wins = 0;
  let draws = 0;
  let timeouts = 0;
  let timeoutsP1 = 0;
  let timeoutsP2 = 0;
  let timeoutsDraw = 0;
  let kills = 0;

  for (const seed of seeds) {
    const sim = playHeadlessMatch({
      seed,
      fighterIds,
      arenaId,
      config,
      characterRegistry,
      arenaRegistry
    });
    const result = sim.result;
    const events = sim.events.all();
    const outcome = result.winnerId === 'p1' ? 'p1' : result.winnerId === 'p2' ? 'p2' : 'draw';
    if (outcome === 'p1') p1Wins += 1;
    else if (outcome === 'p2') p2Wins += 1;
    else draws += 1;
    if (result.timedOut) {
      timeouts += 1;
      if (outcome === 'p1') timeoutsP1 += 1;
      else if (outcome === 'p2') timeoutsP2 += 1;
      else timeoutsDraw += 1;
    } else {
      kills += 1;
    }
    durations.push(result.duration);
    const stats = aggregate(sim, events, config);
    perGame.push(stats);
    games.push({
      seed,
      seedString: String(seed),
      winnerId: result.winnerId,
      loserId: result.loserId,
      outcome,
      reason: result.reason,
      timedOut: result.timedOut,
      isDraw: result.isDraw,
      duration: round(result.duration, 3),
      steps: sim.steps,
      finalHp: { p1: round(sim.entities[0].hp, 3), p2: round(sim.entities[1].hp, 3) },
      stats
    });
    anomalies.push(...inspectAnomalies(sim, seed, config));
  }
  const elapsedMs = Date.now() - startedAt;
  const totalGames = seeds.length;
  const durationStats = buildDurationStats(durations);
  const p1 = sumWithRanges(perGame, (g) => g.vampire.bites);
  const drainTicks = sumWithRanges(perGame, (g) => g.vampire.drainTicks);
  const drainDamage = sumWithRanges(perGame, (g) => g.vampire.drainDamage);
  const drainHealAmount = sumWithRanges(perGame, (g) => g.vampire.drainHealAmount);
  const fullBites = sumWithRanges(perGame, (g) => g.vampire.fullBites);
  const casts = sumWithRanges(perGame, (g) => g.magician.casts);
  const cardsThrown = sumWithRanges(perGame, (g) => g.magician.cardsThrown);
  const cardHits = sumWithRanges(perGame, (g) => g.magician.cardHits);
  const highCardsThrown = sumWithRanges(perGame, (g) => g.magician.highCardsThrown);
  const highCardHits = sumWithRanges(perGame, (g) => g.magician.highCardHits);
  const cardDamage = sumWithRanges(perGame, (g) => g.magician.cardDamage);
  const cardBounces = sumWithRanges(perGame, (g) => g.magician.cardBounces);
  const cardsExpiredByLifetime = sumWithRanges(perGame, (g) => g.magician.cardsExpiredByLifetime);
  const cardsDestroyedByWall = sumWithRanges(perGame, (g) => g.magician.cardsDestroyedByWall);
  const rankCounts = Array.from({ length: 14 }, (_, index) => (index === 0 ? null : 0));
  for (const stats of perGame) {
    for (let rank = 1; rank <= 13; rank += 1) rankCounts[rank] += stats.magician.rankCounts[rank - 1];
  }
  rankCounts.shift();

  const totalCardsThrown = cardsThrown.total;
  const totalCardHits = cardHits.total;
  const totalCasts = casts.total;

  return {
    schemaVersion: 1,
    label: opts.label,
    generatedAt: new Date().toISOString(),
    seedStart,
    seedEnd,
    games: totalGames,
    fixedSeeds: { start: seedStart, end: seedEnd, count: totalGames, note: '对局种子即这些整数；相同种子与配置逐事件一致' },
    matchup: {
      p1: { id: 'vampire', name: characterRegistry.get('vampire').name },
      p2: { id: 'magician', name: characterRegistry.get('magician').name },
      arenaId,
      arenaName: arenaRegistry.get(arenaId).name
    },
    runtimeMs: elapsedMs,
    msPerGame: round(elapsedMs / totalGames, 2),
    config,
    outcomes: {
      p1Wins,
      p2Wins,
      draws,
      p1WinRate: round(p1Wins / totalGames, 4),
      p2WinRate: round(p2Wins / totalGames, 4),
      drawRate: round(draws / totalGames, 4),
      nonDrawWinRateP1: round(p1Wins / Math.max(1, totalGames - draws), 4),
      nonDrawWinRateP2: round(p2Wins / Math.max(1, totalGames - draws), 4),
      timeouts,
      timeoutRate: round(timeouts / totalGames, 4),
      timeoutsByWinner: { p1: timeoutsP1, p2: timeoutsP2, draw: timeoutsDraw },
      knockouts: kills,
      knockoutRate: round(kills / totalGames, 4)
    },
    durationSeconds: durationStats,
    skills: {
      vampire: {
        bites: p1,
        drainTicks,
        drainDamage,
        drainHealAmount,
        fullBites,
        averageDrainPerBite: p1.total > 0 ? round(drainDamage.total / p1.total, 4) : 0,
        averageHealPerBite: p1.total > 0 ? round(drainHealAmount.total / p1.total, 4) : 0
      },
      magician: {
        casts,
        cardsThrown,
        cardsPerCast: totalCasts > 0 ? round(totalCardsThrown / totalCasts, 4) : 0,
        highCardsThrown: { ...highCardsThrown, rate: totalCardsThrown > 0 ? round(highCardsThrown.total / totalCardsThrown, 4) : 0 },
        cardHits: { ...cardHits, rate: totalCardsThrown > 0 ? round(totalCardHits / totalCardsThrown, 4) : 0 },
        highCardHits: { ...highCardHits, rate: totalCardHits > 0 ? round(highCardHits.total / totalCardHits, 4) : 0 },
        cardDamage: {
          ...cardDamage,
          averagePerHit: totalCardHits > 0 ? round(cardDamage.total / totalCardHits, 4) : 0,
          averagePerCast: totalCasts > 0 ? round(cardDamage.total / totalCasts, 4) : 0
        },
        cardBounces,
        cardsExpiredByLifetime,
        cardsDestroyedByWall,
        rankCounts
      }
    },
    balanceChecks: {
      winRate40to60: p1Wins / totalGames >= 0.4 && p1Wins / totalGames <= 0.6 && p2Wins / totalGames >= 0.4 && p2Wins / totalGames <= 0.6,
      durationMostly20to90: durationStats.target20to90Rate >= 0.8,
      noAnomalies: anomalies.length === 0
    },
    anomalies: {
      count: anomalies.length,
      items: anomalies.slice(0, 50)
    }
  };
}

function describeConfig(config) {
  const sim = config.simulation;
  const battle = config.battle;
  const v = config.characters.vampire;
  const vs = v.skill;
  const m = config.characters.magician;
  const ms = m.skill;
  return {
    simulation: [
      `固定步长 ${round(sim.fixedDt, 6)} 秒（1/${Math.round(1 / sim.fixedDt)}）`,
      `对局上限 ${sim.maxMatchTime} 秒`,
      `球体/墙壁恢复系数 ${sim.ballRestitution} / ${sim.wallRestitution}`,
      `速度上下限系数 ${sim.minSpeedFactor} / ${sim.speedCapFactor}`,
      `转向速率 steeringRate = ${battle.steeringRate} rad/s`,
      `初始方向扰动 ±${battle.initialAimJitter} rad`
    ],
    vampire: [
      `生命 ${v.maxHp}，半径 ${v.radius}，速度 ${v.speed}`,
      `控制 ${vs.controlTime} 秒，每 ${vs.drainInterval} 秒吸取 ${round(vs.drainRatio * 100, 3)}% 最大生命，共 ${Math.floor(vs.controlTime / vs.drainInterval + 1e-9)} 次`,
      `恢复倍率 ${vs.healMultiplier}，冷却 ${vs.cooldown} 秒`,
      `牙齿长度 ${vs.fangLength}，接触距离 ${vs.holdDistance}，分离速度 ${vs.releaseSpeed}，转向 ${vs.fangTurnRate} rad/s`
    ],
    magician: [
      `生命 ${m.maxHp}，半径 ${m.radius}，速度 ${m.speed}`,
      `施法周期 ${ms.castInterval} 秒（首次冷却 ${ms.initialCooldown} 秒），抽牌 ${ms.countMin}–${ms.countMax} 张，点数 ${ms.rankMin}–${ms.rankMax}`,
      `伤害：基础 ${ms.baseDamage}，点数 ≥ ${ms.highRankThreshold} 额外 +${ms.highRankBonus}`,
      `卡牌速度 ${ms.cardSpeed}，扇形 ${ms.fanAngleDeg}°，反弹 ${ms.cardBounces} 次，寿命 ${ms.cardLifetime} 秒`,
      `牌面尺寸 ${ms.cardWidth}×${ms.cardHeight}，碰撞宽度系数 ${ms.hitWidthScale}`
    ]
  };
}

function renderMarkdown(report, baseline) {
  const o = report.outcomes;
  const d = report.durationSeconds;
  const v = report.skills.vampire;
  const m = report.skills.magician;
  const cfg = describeConfig(report.config);
  const lines = [];
  lines.push(`# BALL 自动战斗竞技场 · 批量模拟统计（${report.label}）`);
  lines.push('');
  lines.push(`- 生成时间：${report.generatedAt}`);
  lines.push(`- 对局数：${report.games}（固定种子 ${report.seedStart}–${report.seedEnd}，连续整数种子）`);
  lines.push(`- 对局：${report.matchup.p1.name}（P1） vs ${report.matchup.p2.name}（P2） · ${report.matchup.arenaName}`);
  lines.push(`- 耗时：${report.runtimeMs} ms（约 ${report.msPerGame} ms/局，无界面 Node 模拟）`);
  lines.push('- 复现命令：`npm run simulate`（或 `node scripts/simulate.mjs`）');
  lines.push('');
  lines.push('## 1. 胜负、平局与超时');
  lines.push('');
  lines.push('| 指标 | 数量 | 比例 |');
  lines.push('| --- | ---: | ---: |');
  lines.push(`| ${report.matchup.p1.name}（P1）胜 | ${o.p1Wins} | ${pct(o.p1WinRate)} |`);
  lines.push(`| ${report.matchup.p2.name}（P2）胜 | ${o.p2Wins} | ${pct(o.p2WinRate)} |`);
  lines.push(`| 平局（draw） | ${o.draws} | ${pct(o.drawRate)} |`);
  lines.push(`| 超时判定（timeout，含胜/平） | ${o.timeouts} | ${pct(o.timeoutRate)} |`);
  lines.push(`| 击倒（knockout） | ${o.knockouts} | ${pct(o.knockoutRate)} |`);
  lines.push('');
  lines.push(
    `超时判定分布：P1 胜 ${o.timeoutsByWinner.p1} 场，P2 胜 ${o.timeoutsByWinner.p2} 场，平局 ${o.timeoutsByWinner.draw} 场。超时规则：达到 \`simulation.maxMatchTime\`（${report.config.simulation.maxMatchTime} 秒）时比较剩余生命，高者胜；完全相同则平局。`
  );
  lines.push('');
  lines.push('## 2. 比赛时长分布（秒）');
  lines.push('');
  lines.push('| 统计量 | 数值 |');
  lines.push('| --- | ---: |');
  lines.push(`| 最短 | ${d.min} |`);
  lines.push(`| P10 | ${d.p10} |`);
  lines.push(`| P25 | ${d.p25} |`);
  lines.push(`| 中位数 | ${d.median} |`);
  lines.push(`| 平均值 | ${d.mean} |`);
  lines.push(`| P75 | ${d.p75} |`);
  lines.push(`| P90 | ${d.p90} |`);
  lines.push(`| 最长 | ${d.max} |`);
  lines.push(`| 标准差 | ${d.stdev} |`);
  lines.push(`| 20–90 秒内 | ${d.target20to90Count} 场（${pct(d.target20to90Rate)}） |`);
  lines.push('');
  lines.push('| 时长区间 | 场数 | 占比 |');
  lines.push('| --- | ---: | ---: |');
  for (const bucket of d.histogram) lines.push(`| ${bucket.label} | ${bucket.count} | ${pct(bucket.share)} |`);
  lines.push('');
  lines.push('## 3. 技能触发统计');
  lines.push('');
  lines.push('| 技能指标 | 总计 | 场均 | 单局最少 | 单局最多 |');
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  const row = (label, entry) => lines.push(`| ${label} | ${entry.total} | ${entry.perGame} | ${entry.min} | ${entry.max} |`);
  row('吸血鬼 · 血之咬合触发次数（尖牙命中）', v.bites);
  row('吸血鬼 · 完整到期咬合次数', v.fullBites);
  row('吸血鬼 · 吸血结算跳数', v.drainTicks);
  row('吸血鬼 · 吸血实际伤害', v.drainDamage);
  row('吸血鬼 · 实际治疗量', v.drainHealAmount);
  row('魔术师 · 施法次数', m.casts);
  row('魔术师 · 抛出卡牌数', m.cardsThrown);
  row('魔术师 · 卡牌命中次数', m.cardHits);
  row('魔术师 · 卡牌实际伤害', m.cardDamage);
  row('魔术师 · 高牌（点数 ≥ ' + report.config.characters.magician.skill.highRankThreshold + '）抛出数', m.highCardsThrown);
  row('魔术师 · 高牌命中次数', m.highCardHits);
  row('魔术师 · 墙壁反弹次数', m.cardBounces);
  row('魔术师 · 寿命到期销毁数', m.cardsExpiredByLifetime);
  row('魔术师 · 第二次撞墙销毁数', m.cardsDestroyedByWall);
  lines.push('');
  lines.push('| 派生指标 | 数值 |');
  lines.push('| --- | ---: |');
  lines.push(`| 魔术师平均每次抽牌数 | ${m.cardsPerCast} |`);
  lines.push(`| 抽到高牌的比例 | ${pct(m.highCardsThrown.rate)} |`);
  lines.push(`| 卡牌命中率（命中数 / 抛出数） | ${pct(m.cardHits.rate)} |`);
  lines.push(`| 命中牌中高牌占比 | ${pct(m.highCardHits.rate)} |`);
  lines.push(`| 每次命中平均实际伤害 | ${m.cardDamage.averagePerHit} |`);
  lines.push(`| 每次施法平均实际伤害 | ${m.cardDamage.averagePerCast} |`);
  lines.push(`| 每次咬合平均吸血伤害 | ${v.averageDrainPerBite} |`);
  lines.push(`| 每次咬合平均实际治疗 | ${v.averageHealPerBite} |`);
  lines.push('');
  lines.push('卡牌点数分布（1–13）：');
  lines.push('');
  lines.push('| 点数 | ' + Array.from({ length: 13 }, (_, i) => i + 1).join(' | ') + ' |');
  lines.push('| --- | ' + Array.from({ length: 13 }, () => '---:').join(' | ') + ' |');
  lines.push('| 次数 | ' + m.rankCounts.join(' | ') + ' |');
  lines.push('');
  lines.push('## 4. 异常状态检查');
  lines.push('');
  lines.push(`异常计数：**${report.anomalies.count}**`);
  lines.push('');
  lines.push(
    '检查项：非有限数值、生命越界、结束后残留状态/抓取/卡牌、事件首尾与唯一性、时长上限、胜负与结束原因一致性、死亡与超时事件、HP 守恒、单张卡牌多次命中或多次伤害、反弹次数超限、撞墙销毁次数、尖牙命中与控制数量不一致、同一咬合多次控制、吸血跳数超限或未按到期结算。'
  );
  if (report.anomalies.count > 0) {
    lines.push('');
    for (const item of report.anomalies.items) lines.push(`- seed ${item.seed}：${item.message}`);
  }
  lines.push('');
  lines.push('## 5. 平衡目标核对');
  lines.push('');
  lines.push(`- 两角色胜率均在 40%–60%：${report.balanceChecks.winRate40to60 ? '通过' : '未通过'}（P1 ${pct(o.p1WinRate)}，P2 ${pct(o.p2WinRate)}）`);
  lines.push(`- 至少 80% 对局落在 20–90 秒：${report.balanceChecks.durationMostly20to90 ? '通过' : '未通过'}（${pct(d.target20to90Rate)}）`);
  lines.push(`- 异常计数为 0：${report.balanceChecks.noAnomalies ? '通过' : '未通过'}（${report.anomalies.count}）`);
  lines.push('');
  lines.push('## 6. 本次统计使用的参数');
  lines.push('');
  lines.push('### 模拟与通用');
  for (const line of cfg.simulation) lines.push(`- ${line}`);
  lines.push('');
  lines.push(`### ${report.matchup.p1.name}`);
  for (const line of cfg.vampire) lines.push(`- ${line}`);
  lines.push('');
  lines.push(`### ${report.matchup.p2.name}`);
  for (const line of cfg.magician) lines.push(`- ${line}`);
  lines.push('');
  lines.push('完整生效配置见同名 JSON 报告的 `config` 字段；所有数值的单一来源为 `src/config/defaults.js`。');
  lines.push('');

  if (baseline) {
    lines.push('## 7. 与基线对比（相同种子集）');
    lines.push('');
    if (baseline.seedStart !== report.seedStart || baseline.games !== report.games || baseline.seedEnd !== report.seedEnd) {
      lines.push(
        `> 注意：基线使用种子 ${baseline.seedStart}–${baseline.seedEnd}（${baseline.games} 场），当前使用 ${report.seedStart}–${report.seedEnd}（${report.games} 场），并非同一组种子，对比仅供参考。`
      );
      lines.push('');
    }
    const b = baseline.outcomes;
    const bd = baseline.durationSeconds;
    const bv = baseline.skills.vampire;
    const bm = baseline.skills.magician;
    lines.push('| 指标 | 基线：' + baseline.label + ' | 当前：' + report.label + ' |');
    lines.push('| --- | ---: | ---: |');
    lines.push(`| 对局数 / 种子 | ${baseline.games}（${baseline.seedStart}–${baseline.seedEnd}） | ${report.games}（${report.seedStart}–${report.seedEnd}） |`);
    lines.push(`| ${baseline.matchup.p1.name}（P1）胜率 | ${pct(b.p1WinRate)} | ${pct(o.p1WinRate)} |`);
    lines.push(`| ${baseline.matchup.p2.name}（P2）胜率 | ${pct(b.p2WinRate)} | ${pct(o.p2WinRate)} |`);
    lines.push(`| 平局 | ${b.draws}（${pct(b.drawRate)}） | ${o.draws}（${pct(o.drawRate)}） |`);
    lines.push(`| 超时 | ${b.timeouts}（${pct(b.timeoutRate)}） | ${o.timeouts}（${pct(o.timeoutRate)}） |`);
    lines.push(`| 平均时长（秒） | ${bd.mean} | ${d.mean} |`);
    lines.push(`| 中位时长（秒） | ${bd.median} | ${d.median} |`);
    lines.push(`| P10 / P90（秒） | ${bd.p10} / ${bd.p90} | ${d.p10} / ${d.p90} |`);
    lines.push(`| 20–90 秒占比 | ${pct(bd.target20to90Rate)} | ${pct(d.target20to90Rate)} |`);
    lines.push(`| 场均咬合次数 | ${bv.bites.perGame} | ${v.bites.perGame} |`);
    lines.push(`| 场均吸血伤害 | ${bv.drainDamage.perGame} | ${v.drainDamage.perGame} |`);
    lines.push(`| 场均施法 / 抛牌 | ${bm.casts.perGame} / ${bm.cardsThrown.perGame} | ${m.casts.perGame} / ${m.cardsThrown.perGame} |`);
    lines.push(`| 卡牌命中率 | ${pct(bm.cardHits.rate)} | ${pct(m.cardHits.rate)} |`);
    lines.push(`| 场均卡牌实际伤害 | ${bm.cardDamage.perGame} | ${m.cardDamage.perGame} |`);
    lines.push(`| 异常计数 | ${baseline.anomalies.count} | ${report.anomalies.count} |`);
    lines.push('');
    const changed = [];
    const diffConfig = (prefix, a, bobj) => {
      for (const key of new Set([...Object.keys(a ?? {}), ...Object.keys(bobj ?? {})])) {
        const av = a?.[key];
        const bvValue = bobj?.[key];
        if (av && bvValue && typeof av === 'object' && typeof bvValue === 'object' && !Array.isArray(av) && !Array.isArray(bvValue)) {
          diffConfig(`${prefix}.${key}`, av, bvValue);
        } else if (JSON.stringify(av) !== JSON.stringify(bvValue)) {
          changed.push(`- \`${prefix}.${key}\`：${JSON.stringify(av)} → ${JSON.stringify(bvValue)}`);
        }
      }
    };
    diffConfig('simulation', baseline.config.simulation, report.config.simulation);
    diffConfig('battle', baseline.config.battle, report.config.battle);
    diffConfig('characters.vampire', baseline.config.characters.vampire, report.config.characters.vampire);
    diffConfig('characters.magician', baseline.config.characters.magician, report.config.characters.magician);
    lines.push('配置差异（基线 → 当前）：');
    lines.push('');
    if (changed.length) lines.push(...changed);
    else lines.push('- 无差异');
    lines.push('');
  }
  lines.push('## 8. 说明');
  lines.push('');
  lines.push('- 所有统计来自真实固定步模拟（步长 1/120 秒），不是解析估算或手工填写。');
  lines.push('- 相同种子与配置逐事件一致；本报告的对局种子为可手动输入的十进制整数，可在界面「对战种子」中复现单场。');
  lines.push('- 时长区间按左闭右开统计，最后一个区间包含 120 秒整。');
  lines.push('- 每局结果与技能计数保存在 JSON 的 `games` 数组；平衡调整后请使用同一 `--seed-start` / `--games` 重跑并对比。');
  lines.push('');
  return `${lines.join('\n')}\n`;
}

async function writeFileEnsured(filePath, content) {
  const absolute = path.resolve(ROOT, filePath);
  await fsp.mkdir(path.dirname(absolute), { recursive: true });
  await fsp.writeFile(absolute, content, 'utf8');
  return absolute;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const report = runBatch(opts);
  let baseline = null;
  if (opts.compare) {
    const comparePath = path.resolve(ROOT, opts.compare);
    try {
      baseline = JSON.parse(await fsp.readFile(comparePath, 'utf8'));
    } catch (error) {
      throw new Error(`无法读取对比报告 ${opts.compare}：${error.message}`);
    }
  }
  const jsonPath = await writeFileEnsured(opts.out, `${JSON.stringify(report, null, 2)}\n`);
  const mdPath = await writeFileEnsured(opts.md, renderMarkdown(report, baseline));

  if (!opts.quiet) {
    const o = report.outcomes;
    const d = report.durationSeconds;
    console.log(`[simulate] ${report.label}：${report.games} 场，种子 ${report.seedStart}–${report.seedEnd}`);
    console.log(
      `[simulate] ${report.matchup.p1.name} 胜 ${o.p1Wins}（${pct(o.p1WinRate)}） · ${report.matchup.p2.name} 胜 ${o.p2Wins}（${pct(o.p2WinRate)}） · 平局 ${o.draws} · 超时 ${o.timeouts}`
    );
    console.log(
      `[simulate] 时长：均值 ${d.mean}s，中位 ${d.median}s，P10–P90 ${d.p10}–${d.p90}s，20–90 秒占比 ${pct(d.target20to90Rate)}`
    );
    console.log(
      `[simulate] 场均：咬合 ${report.skills.vampire.bites.perGame} 次，施法 ${report.skills.magician.casts.perGame} 次，抛牌 ${report.skills.magician.cardsThrown.perGame} 张，命中率 ${pct(report.skills.magician.cardHits.rate)}`
    );
    console.log(`[simulate] 异常：${report.anomalies.count} 项 · 耗时 ${report.runtimeMs} ms`);
    if (baseline) {
      const b = baseline.outcomes;
      console.log(
        `[simulate] 对比基线「${baseline.label}」：${pct(b.p1WinRate)} / ${pct(b.p2WinRate)} → ${pct(o.p1WinRate)} / ${pct(o.p2WinRate)}；均值 ${baseline.durationSeconds.mean}s → ${d.mean}s`
      );
    }
    console.log(`[simulate] JSON：${path.relative(ROOT, jsonPath).replaceAll('\\', '/')}`);
    console.log(`[simulate] 报告：${path.relative(ROOT, mdPath).replaceAll('\\', '/')}`);
    const allOk = Object.values(report.balanceChecks).every(Boolean);
    console.log(`[simulate] 平衡与异常检查：${allOk ? '全部通过' : '存在未通过项，详见报告'}`);
    if (!allOk) process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`[simulate] 失败：${error.message}`);
  process.exitCode = 1;
});
