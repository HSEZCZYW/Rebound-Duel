import { BattleSimulation } from '../core/simulation.js';
import { normalizeSeed } from '../core/rng.js';

export const SESSION_STATUS = Object.freeze({
  IDLE: 'idle',
  RUNNING: 'running',
  PAUSED: 'paused',
  FINISHED: 'finished'
});

/**
 * 对战会话：把固定步长模拟与真实时间解耦，负责开始/暂停/重开/倍速/
 * 事件游标与视觉时钟。界面层只读取会话状态，不直接管理模拟计时器。
 */
export class BattleSession {
  constructor({
    seed,
    fighterIds,
    arenaId,
    config,
    characterRegistry,
    arenaRegistry,
    speed,
    autoStart = false
  }) {
    this.config = config;
    this.characterRegistry = characterRegistry;
    this.arenaRegistry = arenaRegistry;
    this.fighterIds = [...fighterIds];
    this.arenaId = arenaId;
    this.seed = normalizeSeed(seed);
    const speeds = this.config?.ui?.speeds ?? [0.5, 1, 2, 4];
    this.speed = speeds.includes(speed) ? speed : speeds.includes(1) ? 1 : speeds[0];
    this.sim = null;
    this.status = SESSION_STATUS.IDLE;
    this.accumulator = 0;
    this.eventCursor = 0;
    this.fxTime = 0;
    this.restart({ autoStart });
  }

  _buildSim(seed, fighterIds, arenaId) {
    return new BattleSimulation({
      seed,
      fighterIds,
      arenaId,
      config: this.config,
      characterRegistry: this.characterRegistry,
      arenaRegistry: this.arenaRegistry
    });
  }

  /**
   * 用给定参数创建全新模拟，并彻底清理上一局残留（抓取、状态、卡牌、计时器、事件游标）。
   * 默认沿用当前种子/角色/场景并自动开始。
   */
  restart({
    seed = this.seed,
    fighterIds = this.fighterIds,
    arenaId = this.arenaId,
    autoStart = true
  } = {}) {
    const nextSeed = normalizeSeed(seed);
    const nextIds = Array.isArray(fighterIds) ? [...fighterIds] : this.fighterIds;
    if (!Array.isArray(nextIds) || nextIds.length < 2) {
      throw new RangeError('至少需要选择两个角色');
    }
    const nextSim = this._buildSim(nextSeed, nextIds, arenaId);
    const oldSim = this.sim;
    this.seed = nextSeed;
    this.fighterIds = nextIds;
    this.arenaId = arenaId;
    this.sim = nextSim;
    this.accumulator = 0;
    this.eventCursor = 0;
    this.fxTime = 0;
    this.status = autoStart ? SESSION_STATUS.RUNNING : SESSION_STATUS.IDLE;
    if (oldSim) oldSim.abandon();
    return this;
  }

  start() {
    if (this.status === SESSION_STATUS.IDLE || this.status === SESSION_STATUS.PAUSED) {
      this.status = SESSION_STATUS.RUNNING;
      return true;
    }
    return false;
  }

  pause() {
    if (this.status === SESSION_STATUS.RUNNING) {
      this.status = SESSION_STATUS.PAUSED;
      return true;
    }
    return false;
  }

  togglePause() {
    if (this.status === SESSION_STATUS.RUNNING) {
      this.pause();
    } else {
      this.start();
    }
    return this.status;
  }

  setSpeed(speed) {
    const allowed = this.config?.ui?.speeds ?? [0.5, 1, 2, 4];
    const value = Number(speed);
    if (!allowed.includes(value)) {
      throw new RangeError(`不支持的播放速度：${speed}`);
    }
    this.speed = value;
    return this.speed;
  }

  /**
   * 推进真实时间。只有 running 状态才累加模拟时间；
   * 一帧最多处理 maxFrameDelta 秒与 maxStepsPerAdvance 个固定步。
   * 返回本次新产生的事件（按顺序）。
   */
  advance(realDt) {
    const simCfg = this.sim.config.simulation;
    const maxFrameDelta = simCfg.maxFrameDelta ?? 0.05;
    const dtReal = Math.min(Math.max(Number(realDt) || 0, 0), maxFrameDelta);

    if (this.status === SESSION_STATUS.FINISHED) {
      // 结算后仍让胜利/死亡特效缓慢播放，但比赛时间不再推进。
      this.fxTime += dtReal * Math.min(this.speed, 1);
      return [];
    }
    if (this.status !== SESSION_STATUS.RUNNING) return [];

    const fixedDt = simCfg.fixedDt;
    this.accumulator += dtReal * this.speed;
    const events = [];
    let steps = 0;
    const maxSteps = Math.max(1, simCfg.maxStepsPerAdvance ?? 48);
    while (this.accumulator + 1e-12 >= fixedDt && steps < maxSteps) {
      this.sim.step();
      steps += 1;
      this.accumulator -= fixedDt;
      const batch = this.sim.events.since(this.eventCursor);
      if (batch.events.length) events.push(...batch.events);
      this.eventCursor = batch.cursor;
      if (this.sim.finished) {
        this.status = SESSION_STATUS.FINISHED;
        this.accumulator = 0;
        break;
      }
    }
    if (steps >= maxSteps) {
      // 防止卡顿后累积过多模拟债务。
      this.accumulator = Math.min(this.accumulator, fixedDt);
    }
    this.fxTime += dtReal * this.speed;
    return events;
  }
}

/** 无界面直接跑完一场，返回模拟实例（测试与统计脚本使用）。 */
export function playHeadlessMatch({
  seed,
  fighterIds,
  arenaId,
  config,
  characterRegistry,
  arenaRegistry
}) {
  const sim = new BattleSimulation({
    seed,
    fighterIds,
    arenaId,
    config,
    characterRegistry,
    arenaRegistry
  });
  sim.runToEnd();
  return sim;
}
