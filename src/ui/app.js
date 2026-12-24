import { BattleSession, SESSION_STATUS } from '../game/session.js';
import { parseSeed, randomSeed } from '../core/rng.js';
import { clamp } from '../physics/circles.js';
import { Renderer } from '../rendering/renderer.js';
import { Effects } from '../rendering/effects.js';
import { AudioEngine } from '../rendering/audio.js';
import { buildMenuOptions, fillSelectOptions } from './menu.js';
import { getBasicAttackHud, getSkillHud } from './hud.js';
import { formatAmount, formatHp, formatTime } from './format.js';

const STATUS_TEXT = {
  [SESSION_STATUS.IDLE]: { hud: '等待开始', pill: '待开始' },
  [SESSION_STATUS.RUNNING]: { hud: '自动对战中', pill: '自动对战' },
  [SESSION_STATUS.PAUSED]: { hud: '已暂停', pill: '已暂停' },
  [SESSION_STATUS.FINISHED]: { hud: '对战结束', pill: '已结束' }
};

const FIGHTER_SKELETON = `
  <div class="fighter-top">
    <span class="fighter-dot" aria-hidden="true"></span>
    <span class="fighter-name"></span>
    <span class="fighter-slot"></span>
  </div>
  <div class="fighter-hp-row">
    <div class="hp-track" aria-hidden="true"><i class="hp-fill"></i></div>
    <span class="fighter-hp"></span>
  </div>
  <div class="skill-line">
    <span class="skill-name"></span>
    <span class="skill-state"></span>
  </div>
  <div class="skill-track" aria-hidden="true"><i class="skill-fill"></i></div>
  <div class="basic-line">
    <span class="basic-name"></span>
    <span class="basic-state"></span>
  </div>
  <div class="draw-line">
    <span class="draw-label"></span>
    <span class="draw-chips"></span>
  </div>
`;

function formatBasicValue(value) {
  const num = Math.max(0, Number(value) || 0);
  return String(Math.round(num * 100) / 100);
}

function byId(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`页面缺少必要元素 #${id}`);
  return node;
}

/**
 * 界面控制器：只负责 DOM 交互、菜单、HUD 与把会话事件接到特效/音效。
 * 对局状态、固定步进与清理逻辑全部在 BattleSession / BattleSimulation 内。
 */
export class ArenaApp {
  constructor({ config, characterRegistry, arenaRegistry }) {
    this.config = config;
    this.characterRegistry = characterRegistry;
    this.arenaRegistry = arenaRegistry;

    this.root = byId('app');
    this.canvas = byId('arena-canvas');
    this.stage = byId('stage');
    this.hudStatus = byId('hud-status');
    this.hudTime = byId('hud-time');
    this.hudSeed = byId('hud-seed');
    this.hudFighters = [byId('hud-fighter-0'), byId('hud-fighter-1')];
    this.arenaDesc = byId('arena-desc');
    this.toast = byId('toast');
    this.resultOverlay = byId('result-overlay');
    this.resultKicker = byId('result-kicker');
    this.resultTitle = byId('result-title');
    this.resultReason = byId('result-reason');
    this.resultHp = byId('result-hp');
    this.btnRematch = byId('btn-rematch');
    this.btnRematchNew = byId('btn-rematch-new');
    this.sessionPill = byId('session-pill');
    this.btnToggle = byId('btn-toggle');
    this.btnToggleIcon = byId('btn-toggle-icon');
    this.btnToggleLabel = byId('btn-toggle-label');
    this.btnRestart = byId('btn-restart');
    this.btnNewSeed = byId('btn-new-seed');
    this.speedGroup = byId('speed-group');
    this.speedReadout = byId('speed-readout');
    this.seedInput = byId('seed-input');
    this.btnApplySeed = byId('btn-apply-seed');
    this.selectFighterA = byId('fighter-a');
    this.selectFighterB = byId('fighter-b');
    this.selectArena = byId('arena-select');
    this.btnSpectate = byId('btn-spectate');
    this.btnSpectateLabel = byId('btn-spectate-label');
    this.btnMute = byId('btn-mute');
    this.btnMuteIcon = byId('btn-mute-icon');
    this.btnMuteLabel = byId('btn-mute-label');
    this.spectateExit = byId('spectate-exit');

    this.session = null;
    this.renderer = new Renderer(this.canvas);
    this.effects = new Effects();
    this.audio = new AudioEngine();
    this.hudRefs = [null, null];
    this.lastTimestamp = null;
    this.lastRenderedStatus = null;
    this.lastClockText = '';
    this.lastHudSeed = null;
    this.toastTimer = null;
    this.spectating = false;
    this._raf = null;

    this.frame = this.frame.bind(this);
    this.onClick = this.onClick.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onFirstGesture = this.onFirstGesture.bind(this);
  }

  init() {
    const characterOptions = buildMenuOptions(this.characterRegistry, this.config);
    const arenaOptions = buildMenuOptions(this.arenaRegistry);
    fillSelectOptions(this.selectFighterA, characterOptions);
    fillSelectOptions(this.selectFighterB, characterOptions);
    fillSelectOptions(this.selectArena, arenaOptions);
    this.buildSpeedButtons();
    this.bindEvents();

    const defaults = this.config.defaultMatch ?? {};
    let fighterIds = Array.isArray(defaults.fighterIds) ? defaults.fighterIds.slice(0, 2) : [];
    if (
      fighterIds.length < 2 ||
      fighterIds.some((id) => !this.characterRegistry.has(id))
    ) {
      fighterIds = this.characterRegistry.ids().slice(0, 2);
    }
    const parsedSeed = parseSeed(defaults.seed);
    const seed = parsedSeed.ok ? parsedSeed.seed : 1;
    const arenaId = this.arenaRegistry.has(defaults.arenaId)
      ? defaults.arenaId
      : this.arenaRegistry.ids()[0];

    this.session = new BattleSession({
      seed,
      fighterIds,
      arenaId,
      config: this.config,
      characterRegistry: this.characterRegistry,
      arenaRegistry: this.arenaRegistry,
      speed: this.config.ui.defaultSpeed,
      autoStart: true
    });
    this.syncMuteButton();
    this.resetPresentation();
    this.lastTimestamp = null;
    this._raf = requestAnimationFrame(this.frame);
  }

  bindEvents() {
    this.root.addEventListener('click', this.onClick);
    this.selectFighterA.addEventListener('change', () => this.onSelectChange());
    this.selectFighterB.addEventListener('change', () => this.onSelectChange());
    this.selectArena.addEventListener('change', () => this.onSelectChange());
    this.seedInput.addEventListener('input', () => this.clearSeedInvalid());
    this.seedInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.applySeedFromInput();
      }
    });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('pointerdown', this.onFirstGesture, { passive: true });
    document.addEventListener('visibilitychange', () => {
      // 回到页面时重新计时，避免把后台时间一次性灌入模拟。
      this.lastTimestamp = null;
    });
  }

  buildSpeedButtons() {
    this.speedGroup.replaceChildren();
    for (const speed of this.config.ui.speeds) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'speed-btn';
      button.dataset.action = 'speed';
      button.dataset.speed = String(speed);
      button.setAttribute('aria-pressed', 'false');
      button.textContent = `${speed}×`;
      button.title = `${speed} 倍播放速度`;
      this.speedGroup.append(button);
    }
  }

  buildHud() {
    const sim = this.session.sim;
    this.hudRefs = [null, null];
    for (let i = 0; i < 2; i += 1) {
      const root = this.hudFighters[i];
      const entity = sim.entities[i];
      if (!entity) {
        root.replaceChildren();
        continue;
      }
      root.style.setProperty('--fighter-color', entity.definition.color ?? '#7f95c7');
      root.dataset.character = entity.characterId;
      root.dataset.skillState = 'ready';
      root.dataset.basicMode = entity.basicAttack?.mode ?? 'melee';
      root.innerHTML = FIGHTER_SKELETON;
      const query = (selector) => root.querySelector(selector);
      const hud = {
        root,
        nameEl: query('.fighter-name'),
        slotEl: query('.fighter-slot'),
        hpFill: query('.hp-fill'),
        hpText: query('.fighter-hp'),
        skillName: query('.skill-name'),
        skillState: query('.skill-state'),
        skillFill: query('.skill-fill'),
        basicName: query('.basic-name'),
        basicState: query('.basic-state'),
        drawLabel: query('.draw-label'),
        drawChips: query('.draw-chips'),
        _hpWidth: null,
        _hpText: null,
        _skillLabel: null,
        _skillState: null,
        _skillFill: null,
        _basicLabel: null,
        _basicState: null
      };
      hud.nameEl.textContent = entity.name;
      hud.slotEl.textContent = `P${entity.slot}`;
      hud.skillName.textContent = entity.config.skill?.name ?? '技能';
      const basicHud = getBasicAttackHud(entity);
      hud.basicName.textContent = `${basicHud.roleLabel}普攻 ${formatBasicValue(basicHud.damage)} · ${formatBasicValue(basicHud.cooldownMax)}s`;
      const rangeNote = basicHud.mode === 'ranged' && entity.basicAttack?.range
        ? `，射程 ${formatBasicValue(entity.basicAttack.range)}`
        : '';
      hud.basicName.title = `${basicHud.roleLabel}普攻：${formatBasicValue(basicHud.damage)} 点伤害，冷却 ${formatBasicValue(basicHud.cooldownMax)} 秒${rangeNote}（独立于技能）`;
      hud.drawLabel.textContent = entity.definition.hud?.detailLabel ?? '技能';
      const note = document.createElement('span');
      note.className = 'draw-note';
      note.textContent = entity.definition.hud?.detailText ?? entity.definition.description ?? '';
      hud.drawChips.replaceChildren(note);
      this.hudRefs[i] = hud;
    }
  }

  resetPresentation() {
    const sim = this.session.sim;
    this.effects.reset();
    this.renderer.setArena(sim.arena, sim.width, sim.height);
    this.buildHud();
    this.hideResult();
    this.clearToast();
    this.arenaDesc.textContent = sim.arena.description ?? sim.arena.name;
    this.lastClockText = '';
    this.lastHudSeed = null;
    this.lastRenderedStatus = this.session.status;
    this.syncSetupSelects();
    this.syncSeedDisplay();
    this.syncSpeedButtons();
    this.updateSessionUi();
    this.updateHud(sim, true);
    this.renderer.resize();
  }

  syncSetupSelects() {
    const [a, b] = this.session.fighterIds;
    if (a != null) this.selectFighterA.value = a;
    if (b != null) this.selectFighterB.value = b;
    this.selectArena.value = this.session.arenaId;
  }

  syncSeedDisplay() {
    const seedText = String(this.session.seed);
    this.seedInput.value = seedText;
    this.hudSeed.textContent = seedText;
    this.lastHudSeed = seedText;
    this.clearSeedInvalid();
  }

  clearSeedInvalid() {
    this.seedInput.classList.remove('is-invalid');
    this.seedInput.removeAttribute('aria-invalid');
  }

  syncSpeedButtons() {
    const current = this.session.speed;
    for (const button of this.speedGroup.querySelectorAll('.speed-btn')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === current));
    }
    this.speedReadout.textContent = `${current}×`;
  }

  syncMuteButton() {
    const muted = this.audio.muted;
    this.btnMute.setAttribute('aria-pressed', String(muted));
    this.btnMuteLabel.textContent = muted ? '声音 关' : '声音 开';
    this.btnMuteIcon.textContent = muted ? '×' : '♪';
    this.btnMute.title = muted ? '取消静音（快捷键 M）' : '静音程序合成音效（快捷键 M）';
  }

  updateSessionUi() {
    const status = this.session.status;
    const text = STATUS_TEXT[status] ?? STATUS_TEXT[SESSION_STATUS.IDLE];
    this.hudStatus.textContent = text.hud;
    this.hudStatus.dataset.status = status;
    this.sessionPill.textContent = text.pill;
    this.sessionPill.dataset.status = status;

    if (status === SESSION_STATUS.RUNNING) {
      this.btnToggleLabel.textContent = '暂停';
      this.btnToggleIcon.textContent = '❚❚';
      this.btnToggle.disabled = false;
      this.btnToggle.dataset.mode = 'pause';
      this.btnToggle.title = '暂停对局（空格）';
    } else if (status === SESSION_STATUS.PAUSED) {
      this.btnToggleLabel.textContent = '继续对战';
      this.btnToggleIcon.textContent = '▶';
      this.btnToggle.disabled = false;
      this.btnToggle.dataset.mode = 'start';
      this.btnToggle.title = '从暂停处继续（空格）';
    } else if (status === SESSION_STATUS.IDLE) {
      this.btnToggleLabel.textContent = '开始对战';
      this.btnToggleIcon.textContent = '▶';
      this.btnToggle.disabled = false;
      this.btnToggle.dataset.mode = 'start';
      this.btnToggle.title = '开始模拟（空格）';
    } else {
      this.btnToggleLabel.textContent = '对局已结束';
      this.btnToggleIcon.textContent = '■';
      this.btnToggle.disabled = true;
      this.btnToggle.dataset.mode = 'finished';
      this.btnToggle.title = '对局已结束，请再战或重新开始';
    }
  }

  updateHud(sim, force = false) {
    if (!sim) return;
    for (let i = 0; i < 2; i += 1) {
      const hud = this.hudRefs[i];
      const entity = sim.entities[i];
      if (!hud || !entity) continue;

      const hpPercent = clamp(entity.hp / entity.maxHp, 0, 1) * 100;
      const width = `${hpPercent.toFixed(2)}%`;
      if (force || hud._hpWidth !== width) {
        hud.hpFill.style.width = width;
        hud.hpFill.style.opacity = hpPercent <= 0.001 ? '0.35' : '1';
        hud._hpWidth = width;
      }
      const hpText = formatHp(entity.hp);
      if (force || hud._hpText !== hpText) {
        hud.hpText.textContent = hpText;
        hud.hpText.title = `生命值 ${hpText} / ${formatHp(entity.maxHp)}`;
        hud._hpText = hpText;
      }

      const skill = getSkillHud(entity);
      const skillLabel = skill.label;
      if (force || hud._skillLabel !== skillLabel) {
        hud.skillState.textContent = skillLabel;
        hud._skillLabel = skillLabel;
      }
      if (force || hud._skillState !== skill.state) {
        hud.root.dataset.skillState = skill.state;
        hud._skillState = skill.state;
      }
      const fill = `${(clamp(skill.fill, 0, 1) * 100).toFixed(1)}%`;
      if (force || hud._skillFill !== fill) {
        hud.skillFill.style.width = fill;
        hud._skillFill = fill;
      }

      const basic = getBasicAttackHud(entity);
      if (force || hud._basicLabel !== basic.label) {
        hud.basicState.textContent = basic.label;
        hud._basicLabel = basic.label;
      }
      if (force || hud._basicState !== basic.state) {
        hud.root.dataset.basicState = basic.state;
        hud._basicState = basic.state;
      }
    }

    const clock = formatTime(sim.time);
    if (force || this.lastClockText !== clock) {
      this.hudTime.textContent = clock;
      this.lastClockText = clock;
    }
    if (force || this.lastHudSeed !== String(this.session.seed)) {
      this.hudSeed.textContent = String(this.session.seed);
      this.lastHudSeed = String(this.session.seed);
    }
  }

  applyCastToHud(event) {
    const index = this.session.sim.entities.findIndex((e) => e.id === event.entityId);
    const hud = this.hudRefs[index];
    if (!hud) return;
    const cards = Array.isArray(event.cards) ? event.cards : [];
    const chips = cards.map((card) => {
      const chip = document.createElement('span');
      chip.className = `rank-chip${card.high ? ' is-high' : ''}`;
      chip.textContent = String(card.rank);
      chip.title = `点数 ${card.rank} · 伤害 ${formatAmount(card.damage)}${card.high ? '（高牌加成）' : ''}`;
      return chip;
    });
    hud.drawChips.replaceChildren(...chips);
  }

  consumeEvents(events) {
    for (const event of events) {
      this.effects.handleEvent(event, this.session.sim, this.session.fxTime);
      this.audio.playEvent(event);
      if (event.type === 'cast' && Array.isArray(event.cards)) this.applyCastToHud(event);
    }
  }

  handleStatusChange() {
    const status = this.session.status;
    if (status === this.lastRenderedStatus) return;
    this.lastRenderedStatus = status;
    this.updateSessionUi();
    if (status === SESSION_STATUS.FINISHED) this.showResult();
  }

  frame(timestamp) {
    if (this.lastTimestamp == null) this.lastTimestamp = timestamp;
    const realDt = Math.max(0, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;

    const events = this.session.advance(realDt);
    if (events.length) this.consumeEvents(events);
    this.handleStatusChange();
    this.effects.prune(this.session.fxTime);
    this.renderer.draw(this.session.sim, this.session.fxTime, this.effects);
    this.updateHud(this.session.sim);
    this._raf = requestAnimationFrame(this.frame);
  }

  restartSame() {
    this.session.restart({ autoStart: true });
    this.resetPresentation();
  }

  startWithNewSeed() {
    let seed = randomSeed();
    if (seed === this.session.seed) seed = (seed + 1) >>> 0;
    this.session.restart({ seed, autoStart: true });
    this.resetPresentation();
    this.showToast(`新种子 ${seed} · 已重新开局`, 2100);
  }

  applySeedFromInput() {
    const parsed = parseSeed(this.seedInput.value);
    if (!parsed.ok) {
      this.seedInput.classList.add('is-invalid');
      this.seedInput.setAttribute('aria-invalid', 'true');
      this.showToast(parsed.error, 2400);
      return;
    }
    this.clearSeedInvalid();
    this.session.restart({ seed: parsed.seed, autoStart: true });
    this.resetPresentation();
    this.showToast(`已应用种子 ${parsed.seed}`, 1900);
  }

  onSelectChange() {
    const fighterIds = [this.selectFighterA.value, this.selectFighterB.value];
    const arenaId = this.selectArena.value;
    if (fighterIds.some((id) => !this.characterRegistry.has(id)) || !this.arenaRegistry.has(arenaId)) {
      this.syncSetupSelects();
      this.showToast('选择的角色或场景不存在，已恢复当前配置', 2200);
      return;
    }
    try {
      this.session.restart({
        seed: this.session.seed,
        fighterIds,
        arenaId,
        autoStart: true
      });
    } catch (error) {
      this.syncSetupSelects();
      this.showToast(`无法开局：${error.message}`, 2600);
      return;
    }
    this.resetPresentation();
    const nameA = this.characterRegistry.get(fighterIds[0]).name;
    const nameB = this.characterRegistry.get(fighterIds[1]).name;
    const arenaName = this.arenaRegistry.get(arenaId).name;
    this.showToast(`${nameA} vs ${nameB} · ${arenaName}`, 1900);
  }

  togglePause() {
    const status = this.session.status;
    if (status === SESSION_STATUS.RUNNING) {
      this.session.pause();
    } else if (status === SESSION_STATUS.PAUSED || status === SESSION_STATUS.IDLE) {
      this.session.start();
    } else if (status === SESSION_STATUS.FINISHED) {
      this.showToast('对局已结束，请点击「再战」或「重新开始」', 1900);
      return;
    }
    this.handleStatusChange();
  }

  setSpeed(speed) {
    try {
      this.session.setSpeed(speed);
    } catch {
      return;
    }
    this.syncSpeedButtons();
  }

  toggleMute() {
    const next = !this.audio.muted;
    this.audio.setMuted(next);
    this.syncMuteButton();
    if (!next) this.audio.unlock();
  }

  setSpectate(enabled) {
    if (this.spectating === enabled) return;
    this.spectating = enabled;
    document.body.classList.toggle('spectate', enabled);
    this.btnSpectate.setAttribute('aria-pressed', String(enabled));
    this.btnSpectateLabel.textContent = enabled ? '退出观战' : '纯观战';
    this.clearToast();
    if (enabled) {
      this.showToast('纯观战模式 · 按 Esc 或右上角按钮退出', 2400);
    }
    requestAnimationFrame(() => this.renderer.resize());
  }

  showToast(message, duration = 2000) {
    this.clearToast();
    this.toast.textContent = message;
    this.toast.hidden = false;
    this.toastTimer = window.setTimeout(() => {
      this.toast.hidden = true;
      this.toastTimer = null;
    }, duration);
  }

  clearToast() {
    if (this.toastTimer != null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.toast.hidden = true;
  }

  showResult() {
    const sim = this.session.sim;
    const result = sim.result;
    if (!result) return;
    const entities = sim.entities;
    const winner = result.winnerId ? sim.getEntity(result.winnerId) : null;
    const mirror =
      entities.length === 2 && entities[0].characterId === entities[1].characterId;
    const winnerLabel = winner ? (mirror ? `${winner.name}（P${winner.slot}）` : winner.name) : '';

    this.resultKicker.textContent = result.timedOut ? '超时判定' : '对战结束';
    this.resultTitle.textContent = winner ? `${winnerLabel} 胜利` : '平局';
    this.resultTitle.style.color = winner ? winner.definition.color ?? '#f8faff' : '#f8faff';

    if (result.reason === 'knockout') {
      const loser = result.loserId ? sim.getEntity(result.loserId) : null;
      if (mirror && loser) {
        this.resultReason.textContent = `P${loser.slot} 生命归零 · 用时 ${result.duration.toFixed(1)} 秒`;
      } else {
        this.resultReason.textContent = `${loser ? `${loser.name} 生命归零` : '击倒'} · 用时 ${result.duration.toFixed(1)} 秒`;
      }
    } else {
      const limit = Number(sim.config.simulation.maxMatchTime).toFixed(1);
      this.resultReason.textContent = winner
        ? `达到 ${limit} 秒上限 · 剩余生命更高者获胜`
        : `达到 ${limit} 秒上限 · 双方剩余生命相同，判定平局`;
    }

    this.resultHp.replaceChildren();
    for (const entity of entities) {
      const item = document.createElement('span');
      item.className = 'result-hp-item';
      item.style.setProperty('--dot-color', entity.definition.color ?? '#8fa4d6');
      const dot = document.createElement('i');
      dot.className = 'result-hp-dot';
      dot.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.textContent = mirror ? `P${entity.slot} ${entity.name}` : entity.name;
      const hp = document.createElement('b');
      hp.textContent = `${formatHp(entity.hp)} / ${formatHp(entity.maxHp)}`;
      item.append(dot, name, hp);
      this.resultHp.append(item);
    }
    this.resultOverlay.hidden = false;
  }

  hideResult() {
    this.resultOverlay.hidden = true;
  }

  onClick(event) {
    const button = event.target.closest?.('[data-action]');
    if (!button || !this.root.contains(button) || button.disabled) return;
    this.audio.unlock();
    switch (button.dataset.action) {
      case 'toggle':
        this.togglePause();
        break;
      case 'restart':
        this.restartSame();
        break;
      case 'new-seed':
        this.startWithNewSeed();
        break;
      case 'apply-seed':
        this.applySeedFromInput();
        break;
      case 'speed':
        this.setSpeed(Number(button.dataset.speed));
        break;
      case 'mute':
        this.toggleMute();
        break;
      case 'spectate':
        this.setSpectate(true);
        break;
      case 'exit-spectate':
        this.setSpectate(false);
        break;
      case 'rematch':
        this.restartSame();
        break;
      case 'rematch-new-seed':
        this.startWithNewSeed();
        break;
      default:
        break;
    }
  }

  onFirstGesture() {
    if (!this.audio.muted) this.audio.unlock();
  }

  onKeyDown(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    const tag = target?.tagName;
    const isTyping =
      tag === 'INPUT' ||
      tag === 'SELECT' ||
      tag === 'TEXTAREA' ||
      Boolean(target?.isContentEditable);
    if (isTyping) return;
    // 焦点在按钮上时，空格/回车留给按钮自身，避免重复触发。
    if ((tag === 'BUTTON' || tag === 'A') && (event.code === 'Space' || event.key === 'Enter')) {
      return;
    }
    if (!this.audio.muted) this.audio.unlock();

    if (event.code === 'Space') {
      event.preventDefault();
      this.togglePause();
    } else if (event.key === 'Escape') {
      if (this.spectating) {
        event.preventDefault();
        this.setSpectate(false);
      }
    } else if (event.key === 'r' || event.key === 'R') {
      this.restartSame();
    } else if (event.key === 'm' || event.key === 'M') {
      this.toggleMute();
    } else if (event.key === 's' || event.key === 'S') {
      this.setSpectate(!this.spectating);
    }
  }
}
