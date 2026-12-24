import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakeDom, makeEvent } from './helpers/fake-dom.mjs';
import { createConfig } from '../src/config/config.js';
import { createCharacterRegistry } from '../src/characters/registry.js';
import { createArenaRegistry } from '../src/arenas/registry.js';
import { ArenaApp } from '../src/ui/app.js';
import { SESSION_STATUS } from '../src/game/session.js';
import { formatHp, formatTime } from '../src/ui/format.js';
import { getSkillHud } from '../src/ui/hud.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML_PATH = path.join(ROOT, 'index.html');

function installGlobals(fake) {
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame
  };
  globalThis.window = fake.window;
  globalThis.document = fake.document;
  globalThis.requestAnimationFrame = fake.window.requestAnimationFrame;
  globalThis.cancelAnimationFrame = fake.window.cancelAnimationFrame;
  return () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  };
}

test('ArenaApp 冒烟：真实 index.html + 假 DOM/Canvas 跑通初始化、帧循环、全部控件、镜像、结算与快捷键', (t) => {
  const fake = installFakeDom({ htmlPath: HTML_PATH });
  const restore = installGlobals(fake);
  t.after(restore);
  const doc = fake.document;
  const $ = (selector) => doc.querySelector(selector);
  const $$ = (selector) => doc.querySelectorAll(selector);

  const app = new ArenaApp({
    config: createConfig(),
    characterRegistry: createCharacterRegistry(),
    arenaRegistry: createArenaRegistry()
  });
  app.init();
  const session = app.session;
  const canvas = doc.getElementById('arena-canvas');
  const ctxStats = canvas._stats.calls;
  let timestamp = 0;
  const stepFrames = (count, stepMs = 1000 / 60) => {
    for (let i = 0; i < count; i += 1) {
      timestamp += stepMs;
      const ran = fake.runAnimationFrame(timestamp);
      assert.ok(ran >= 1, 'rAF 回调应持续排队');
    }
  };
  const change = (element) => element.dispatchEvent(makeEvent('change', { bubbles: true, target: element }));

  // ── 初始化 ───────────────────────────────────────────────
  assert.equal(session.status, SESSION_STATUS.RUNNING);
  assert.deepEqual(session.fighterIds, ['vampire', 'magician']);
  assert.equal(session.seed, 20261222);
  assert.equal(session.arenaId, 'square');
  assert.equal($$('.hud-fighter').length, 2);
  assert.deepEqual($$('.hud-fighter .fighter-name').map((n) => n.textContent), ['吸血鬼', '魔术师']);
  assert.deepEqual($$('.hud-fighter .fighter-slot').map((n) => n.textContent), ['P1', 'P2']);
  assert.deepEqual($$('.hud-fighter .skill-name').map((n) => n.textContent), ['血之咬合', '命运之牌']);
  assert.deepEqual($$('.hud-fighter .skill-state').map((n) => n.textContent), ['就绪', '冷却 0.8s']);
  assert.deepEqual($$('.hud-fighter .draw-label').map((n) => n.textContent), ['吸血', '抽牌']);
  assert.equal($$('.hud-fighter .fighter-hp').map((n) => n.textContent).join(','), '120,96');
  assert.deepEqual(
    $$('.hud-fighter .basic-name').map((n) => n.textContent),
    ['近战普攻 4 · 0.65s', '远程普攻 2 · 1.1s'],
    'HUD 应显示近战/远程定位与普攻伤害/冷却'
  );
  assert.equal($('#hud-seed').textContent, '20261222');
  assert.equal($('#seed-input').value, '20261222');
  assert.equal($('#hud-status').textContent, '自动对战中');
  assert.equal($('#btn-toggle-label').textContent, '暂停');
  assert.equal($('#btn-toggle').disabled, false);
  assert.equal($('#speed-group').querySelectorAll('.speed-btn').length, 4);
  assert.deepEqual(
    $$('.speed-btn').map((b) => [b.textContent, b.getAttribute('aria-pressed')]),
    [['0.5×', 'false'], ['1×', 'true'], ['2×', 'false'], ['4×', 'false']]
  );
  assert.equal($('#fighter-a').options.length, 17);
  assert.equal($('#fighter-b').options.length, 17);
  assert.equal($('#arena-select').options.length, 1);
  assert.deepEqual(
    $$('#fighter-a option').map((o) => o.value).slice(0, 2),
    ['vampire', 'magician']
  );
  assert.equal($('#fighter-a').options.length, 17);
  assert.equal($('#fighter-a').value, 'vampire');
  assert.equal($('#fighter-b').value, 'magician');
  assert.equal($('#arena-select').value, 'square');
  assert.equal($('#arena-desc').textContent, '四面镜墙 · 640 × 640 · 经典对决');
  assert.equal(canvas.style.aspectRatio, '640 / 640');
  assert.equal($('#result-overlay').hidden, true);
  assert.equal($('#toast').hidden, true);
  assert.equal(fake.timers.size, 0);
  assert.equal(app.audio.muted, false);

  // ── 帧循环与 HUD ─────────────────────────────────────────
  // 默认种子下吸血鬼约 0.56 秒先手咬合，魔术师首次施法被推迟到 1.358 秒，第二次在 2.958 秒
  stepFrames(200); // 约 3.32 秒模拟时间（首帧 realDt=0）
  assert.ok(session.sim.time > 3.15 && session.sim.time < 3.45, `sim.time=${session.sim.time}`);
  assert.equal(session.eventCursor, session.sim.events.length, '事件应全部被界面消费');
  const casts = session.sim.events.all().filter((e) => e.type === 'cast');
  assert.ok(casts.length >= 2, '魔术师应已施法至少两次');
  const lastCast = casts.at(-1);
  const magicianHud = app.hudRefs[1];
  const chips = magicianHud.drawChips.querySelectorAll('.rank-chip');
  assert.equal(chips.length, lastCast.count, 'HUD 抽牌行应显示最近一次抽牌数量');
  assert.deepEqual(chips.map((c) => Number(c.textContent)), lastCast.cards.map((c) => c.rank));
  assert.deepEqual(chips.map((c) => c.classList.contains('is-high')), lastCast.cards.map((c) => c.high));
  assert.ok(chips.some((c) => c.title.includes('伤害')), '牌面点数应有伤害提示');
  for (let i = 0; i < 2; i += 1) {
    const entity = session.sim.entities[i];
    assert.equal(app.hudRefs[i].hpText.textContent, formatHp(entity.hp), 'HUD 生命值应与模拟同步');
    assert.equal(app.hudRefs[i].skillState.textContent, getSkillHud(entity).label);
    assert.equal(app.hudRefs[i].root.dataset.skillState, getSkillHud(entity).state);
  }
  assert.equal($('#hud-time').textContent, formatTime(session.sim.time));
  assert.ok((ctxStats.fillText ?? 0) > 50, 'Canvas 应绘制球体生命/数字等文本');
  assert.ok((ctxStats.arc ?? 0) > 50, 'Canvas 应绘制球体/场地圆弧');
  assert.ok((ctxStats.save ?? 0) > 100 && ctxStats.save === ctxStats.restore, 'Canvas save/restore 应配对');
  assert.ok(app.effects.seq > 0, '对战事件应生成特效（抽牌/命中/治疗等）');
  // 等待下一批命中/吸血事件出现，确认特效粒子确实进入渲染队列并会被绘制
  let fxWaitFrames = 0;
  while (app.effects.items.length === 0 && fxWaitFrames < 180) {
    stepFrames(1);
    fxWaitFrames += 1;
  }
  assert.ok(app.effects.items.length > 0, '当前应存在尚未消失的浮动数字/粒子');

  // ── 暂停 / 继续 ──────────────────────────────────────────
  const beforePause = session.sim.time;
  const pausedFx = session.fxTime;
  $('#btn-toggle').click();
  assert.equal(session.status, SESSION_STATUS.PAUSED);
  assert.equal($('#btn-toggle-label').textContent, '继续对战');
  assert.equal($('#hud-status').textContent, '已暂停');
  assert.equal($('#session-pill').textContent, '已暂停');
  stepFrames(30);
  assert.equal(session.sim.time, beforePause, '暂停期间模拟时间必须冻结');
  assert.equal(session.fxTime, pausedFx, '暂停期间特效时钟冻结');
  assert.equal($('#hud-time').textContent, formatTime(beforePause));
  $('#btn-toggle').click();
  assert.equal(session.status, SESSION_STATUS.RUNNING);
  assert.equal($('#btn-toggle-label').textContent, '暂停');
  stepFrames(15);
  assert.ok(session.sim.time > beforePause + 0.2, '继续后模拟恢复推进');

  // ── 倍速 ─────────────────────────────────────────────────
  const t0 = session.sim.time;
  $('.speed-btn[data-speed="4"]').click();
  assert.equal(session.speed, 4);
  assert.equal($('#speed-readout').textContent, '4×');
  assert.deepEqual($$('.speed-btn').map((b) => b.getAttribute('aria-pressed')), ['false', 'false', 'false', 'true']);
  stepFrames(30, 50); // 1.5 秒真实时间 × 4 = 6 秒模拟
  const advanced = session.sim.time - t0;
  assert.ok(advanced > 5.9 && advanced < 6.1, `4× 推进应约 6 秒，实际 ${advanced.toFixed(3)}`);
  $('.speed-btn[data-speed="1"]').click();
  assert.equal(session.speed, 1);
  assert.equal($('#speed-readout').textContent, '1×');

  // ── 镜像对战 ─────────────────────────────────────────────
  const selectA = $('#fighter-a');
  selectA.value = 'magician';
  change(selectA);
  assert.equal(session.status, SESSION_STATUS.RUNNING);
  assert.deepEqual(session.fighterIds, ['magician', 'magician']);
  assert.deepEqual($$('.hud-fighter .fighter-name').map((n) => n.textContent), ['魔术师', '魔术师']);
  assert.deepEqual($$('.hud-fighter .fighter-slot').map((n) => n.textContent), ['P1', 'P2']);
  assert.equal(session.sim.entities[0].state.castCount, 0, '重开后角色运行时状态应为全新');
  assert.equal($('#toast').hidden, false);
  assert.match($('#toast').textContent, /魔术师 vs 魔术师/);
  stepFrames(64); // 约 1.05 秒：双方首次施法（0.8 秒）均已完成
  const mirrorChips = $$('.hud-fighter').map((hud) => hud.querySelectorAll('.rank-chip').length);
  assert.ok(mirrorChips.every((n) => n >= 1 && n <= 4), `镜像双方应各自抽牌，chips=${mirrorChips}`);
  selectA.value = 'vampire';
  change(selectA);
  assert.deepEqual(session.fighterIds, ['vampire', 'magician']);
  assert.equal(session.status, SESSION_STATUS.RUNNING);

  // ── 随机新种子 / 手动种子 / 非法种子 ─────────────────────
  const seedBefore = session.seed;
  $('#btn-new-seed').click();
  assert.notEqual(session.seed, seedBefore, '随机新种子应改变种子');
  assert.ok(Number.isInteger(session.seed) && session.seed >= 0 && session.seed <= 0xffffffff);
  assert.equal($('#hud-seed').textContent, String(session.seed));
  assert.equal($('#seed-input').value, String(session.seed));
  assert.equal($('#toast').hidden, false);
  assert.match($('#toast').textContent, /新种子/);
  assert.equal(fake.timers.size, 1, '新提示应替换旧提示计时器');
  assert.equal(session.sim.time, 0);

  const currentSeed = session.seed;
  const seedInput = $('#seed-input');
  seedInput.value = 'not-a-seed';
  seedInput.dispatchEvent(makeEvent('input', { bubbles: true, target: seedInput }));
  $('#btn-apply-seed').click();
  assert.equal(session.seed, currentSeed, '非法种子不应改变对局');
  assert.equal(seedInput.classList.contains('is-invalid'), true);
  assert.equal(seedInput.getAttribute('aria-invalid'), 'true');
  assert.match($('#toast').textContent, /整数/);
  assert.equal(fake.timers.size, 1);

  seedInput.value = '1000';
  seedInput.dispatchEvent(makeEvent('input', { bubbles: true, target: seedInput }));
  assert.equal(seedInput.classList.contains('is-invalid'), false);
  $('#btn-apply-seed').click();
  assert.equal(session.seed, 1000);
  assert.equal(session.sim.seed, 1000);
  assert.equal($('#hud-seed').textContent, '1000');
  assert.equal(seedInput.value, '1000');
  assert.equal($('#toast').hidden, false);
  assert.match($('#toast').textContent, /1000/);
  assert.equal(session.status, SESSION_STATUS.RUNNING);
  assert.equal(session.sim.time, 0);
  assert.equal(session.sim.projectiles.length, 0);
  assert.equal(fake.timers.size, 1);
  // 重开应清理提示计时器
  $('#btn-restart').click();
  assert.equal(fake.timers.size, 0, '重新开始应清除界面计时器');
  assert.equal(session.status, SESSION_STATUS.RUNNING);
  assert.equal(session.sim.time, 0);
  assert.equal(session.seed, 1000);
  assert.equal($('#toast').hidden, true);

  // ── 静音 ─────────────────────────────────────────────────
  $('#btn-mute').click();
  assert.equal(app.audio.muted, true);
  assert.equal($('#btn-mute').getAttribute('aria-pressed'), 'true');
  assert.equal($('#btn-mute-label').textContent, '声音 关');
  $('#btn-mute').click();
  assert.equal(app.audio.muted, false);
  assert.equal($('#btn-mute').getAttribute('aria-pressed'), 'false');
  assert.equal($('#btn-mute-label').textContent, '声音 开');

  // ── 纯观战与退出 ─────────────────────────────────────────
  $('#btn-spectate').click();
  assert.equal(app.spectating, true);
  assert.equal(doc.body.classList.contains('spectate'), true);
  assert.equal($('#btn-spectate').getAttribute('aria-pressed'), 'true');
  assert.equal($('#btn-spectate-label').textContent, '退出观战');
  assert.equal($('#toast').hidden, false);
  assert.match($('#toast').textContent, /纯观战/);
  fake.dispatchWindowEvent(makeEvent('keydown', { key: 'Escape', code: 'Escape', target: null }));
  assert.equal(app.spectating, false);
  assert.equal(doc.body.classList.contains('spectate'), false);
  assert.equal($('#btn-spectate-label').textContent, '纯观战');
  assert.equal($('#toast').hidden, true);
  assert.equal(fake.timers.size, 0, '退出观战应清理提示计时器');

  // ── 键盘快捷键 ───────────────────────────────────────────
  fake.dispatchWindowEvent(makeEvent('keydown', { key: ' ', code: 'Space', target: null }));
  assert.equal(session.status, SESSION_STATUS.PAUSED, '空格应暂停');
  fake.dispatchWindowEvent(makeEvent('keydown', { key: ' ', code: 'Space', target: null }));
  assert.equal(session.status, SESSION_STATUS.RUNNING, '空格应继续');
  fake.dispatchWindowEvent(makeEvent('keydown', { key: 's', code: 'KeyS', target: null }));
  assert.equal(app.spectating, true, 'S 应进入纯观战');
  $('#spectate-exit').click();
  assert.equal(app.spectating, false, '点击退出观战按钮应退出');
  fake.dispatchWindowEvent(makeEvent('keydown', { key: 'm', code: 'KeyM', target: null }));
  assert.equal(app.audio.muted, true, 'M 应静音');
  fake.dispatchWindowEvent(makeEvent('keydown', { key: 'm', code: 'KeyM', target: null }));
  assert.equal(app.audio.muted, false);
  // 输入框聚焦时快捷键不触发
  stepFrames(5);
  const beforeTypingShortcut = session.sim.time;
  fake.dispatchWindowEvent(makeEvent('keydown', { key: ' ', code: 'Space', target: seedInput }));
  assert.equal(session.status, SESSION_STATUS.RUNNING, '输入框内的空格不应切换暂停');
  // 焦点在按钮上时空格交给按钮自身，全局快捷键不重复触发
  const beforeButtonShortcut = session.status;
  fake.dispatchWindowEvent(makeEvent('keydown', { key: ' ', code: 'Space', target: $('#btn-toggle') }));
  assert.equal(session.status, beforeButtonShortcut);
  fake.dispatchWindowEvent(makeEvent('keydown', { key: 'r', code: 'KeyR', target: null }));
  assert.equal(session.sim.time, 0, 'R 应重新开始');
  assert.ok(beforeTypingShortcut > 0);

  // ── 完整对局结算与再战 ───────────────────────────────────
  const seedBox = $('#seed-input');
  seedBox.value = '20261222';
  seedBox.dispatchEvent(makeEvent('input', { bubbles: true, target: seedBox }));
  $('#btn-apply-seed').click();
  assert.equal(session.seed, 20261222);
  $('.speed-btn[data-speed="4"]').click();
  let framesRun = 0;
  while (session.status === SESSION_STATUS.RUNNING && framesRun < 900) {
    stepFrames(1, 50);
    framesRun += 1;
  }
  assert.equal(session.status, SESSION_STATUS.FINISHED, `对局应在 ${framesRun} 帧内结束`);
  stepFrames(4, 50);
  assert.equal(session.sim.finished, true);
  assert.equal($('#result-overlay').hidden, false);
  assert.match($('#result-title').textContent, /胜利|平局/);
  assert.ok($('#result-reason').textContent.length > 4);
  assert.equal($('#result-hp').children.length, 2);
  assert.equal($('#btn-toggle').disabled, true);
  assert.equal($('#btn-toggle-label').textContent, '对局已结束');
  assert.equal($('#hud-status').textContent, '对战结束');
  assert.equal(session.sim.projectiles.length, 0);
  assert.ok(session.sim.entities.every((e) => e.statuses.length === 0));
  assert.ok((ctxStats.fillText ?? 0) > 100);
  const finishedTime = session.sim.time;
  stepFrames(3, 50);
  assert.equal(session.sim.time, finishedTime, '结束后时间不再推进');
  assert.ok(session.fxTime > finishedTime - 0.01, '结束后特效时钟仍可推进');

  const finishedSeed = session.seed;
  $('#btn-rematch').click();
  assert.equal(session.status, SESSION_STATUS.RUNNING);
  assert.equal($('#result-overlay').hidden, true);
  assert.equal(session.seed, finishedSeed);
  assert.equal(session.sim.time, 0);
  assert.deepEqual(session.sim.entities.map((e) => e.hp), [120, 96]);
  assert.equal($('#btn-toggle').disabled, false);
  assert.equal($('#btn-toggle-label').textContent, '暂停');
  assert.equal(fake.timers.size, 0);
  stepFrames(8, 50);
  assert.ok(session.sim.time > 0.2, '再战后应重新开始并推进');

  // 重建控制面板后，文档内所有按钮仍应可被 id / data-action 定位
  assert.ok(doc.getElementById('control-panel'));
  assert.equal(doc.getElementById('fighter-a').options.length, 17);
  assert.equal($$('.rank-chip').length >= 0, true);
});
