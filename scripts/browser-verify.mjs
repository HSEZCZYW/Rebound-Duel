import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from './serve.mjs';
import { evaluate, launchHeadlessBrowser, sleep, waitFor } from './lib/cdp.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const SHOTS_DIR = path.join(ROOT, 'reports', 'screenshots');
const REPORT_PATH = path.join(ROOT, 'reports', 'browser-verification.json');

const SNAP_EXPR = `(() => {
  const s = window.__BALL__?.session;
  if (!s) return null;
  const sim = s.sim;
  const q = (id) => document.getElementById(id);
  const c = q('arena-canvas');
  const cr = c.getBoundingClientRect();
  const result = sim.result;
  return {
    status: s.status,
    speed: s.speed,
    seed: s.seed,
    fighterIds: [...s.fighterIds],
    arenaId: s.arenaId,
    simTime: sim.time,
    simSeed: sim.seed,
    steps: sim.steps,
    finished: sim.finished,
    result: result ? { ...result } : null,
    projectiles: sim.projectiles.length,
    statusCount: sim.entities.reduce((n, e) => n + e.statuses.length, 0),
    hp: sim.entities.map((e) => +e.hp.toFixed(3)),
    maxHp: sim.entities.map((e) => e.maxHp),
    names: sim.entities.map((e) => e.name),
    characterIds: sim.entities.map((e) => e.characterId),
    fxTime: s.fxTime,
    canvas: { x: cr.x, y: cr.y, w: cr.width, h: cr.height, pw: c.width, ph: c.height },
    hudTime: q('hud-time').textContent,
    hudStatus: q('hud-status').textContent,
    hudSeed: q('hud-seed').textContent,
    toggleLabel: q('btn-toggle-label').textContent,
    toggleDisabled: q('btn-toggle').disabled,
    toggleHeight: q('btn-toggle').getBoundingClientRect().height,
    speedPressed: [...document.querySelectorAll('.speed-btn')]
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.dataset.speed),
    selects: { a: q('fighter-a').value, b: q('fighter-b').value, arena: q('arena-select').value },
    optionCounts: {
      characters: q('fighter-a').options.length,
      arenas: q('arena-select').options.length,
      speed: q('speed-group').querySelectorAll('.speed-btn').length
    },
    spectate: document.body.classList.contains('spectate'),
    docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
    innerW: window.innerWidth,
    innerH: window.innerHeight,
    controlDisplay: getComputedStyle(q('control-panel')).display,
    mastheadDisplay: getComputedStyle(document.querySelector('.masthead')).display,
    hudNames: [...document.querySelectorAll('.hud-fighter .fighter-name')].map((n) => n.textContent),
    chips: [...document.querySelectorAll('.hud-fighter')].map((n) => n.querySelectorAll('.rank-chip').length),
    toast: { hidden: q('toast').hidden, text: q('toast').textContent },
    seedInput: { value: q('seed-input').value, invalid: q('seed-input').classList.contains('is-invalid') },
    resultPanel: {
      hidden: q('result-overlay').hidden,
      title: q('result-title').textContent,
      reason: q('result-reason').textContent,
      kicker: q('result-kicker').textContent,
      items: q('result-hp').children.length
    },
    mute: {
      pressed: q('btn-mute').getAttribute('aria-pressed'),
      label: q('btn-mute-label').textContent,
      muted: window.__BALL__.app.audio.muted
    },
    title: document.title
  };
})()`;

const checks = [];
const failures = [];
function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

async function snap(cdp) {
  return evaluate(cdp, SNAP_EXPR);
}

async function click(cdp, selector) {
  const ok = await evaluate(
    cdp,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`
  );
  if (!ok) throw new Error(`未找到可点击元素：${selector}`);
}

async function setSeedInput(cdp, value, apply = true) {
  return evaluate(
    cdp,
    `(() => {
      const input = document.getElementById('seed-input');
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (${apply}) document.getElementById('btn-apply-seed').click();
      return input.value;
    })()`
  );
}

async function setSelect(cdp, id, value) {
  return evaluate(
    cdp,
    `(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value;
    })()`
  );
}

async function screenshot(cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  });
  const file = path.join(SHOTS_DIR, name);
  await fsp.writeFile(file, Buffer.from(data, 'base64'));
  return path.relative(ROOT, file).replaceAll('\\', '/');
}

async function openAndWait(cdp, url) {
  await cdp.send('Page.navigate', { url });
  await waitFor(
    async () => {
      try {
        return await evaluate(
          cdp,
          `document.readyState === 'complete' && !!window.__BALL__ && window.__BALL__.session.status === 'running'`
        );
      } catch {
        return false;
      }
    },
    { timeout: 15000, interval: 120, label: '页面与自动对局就绪' }
  );
}

async function main() {
  await fsp.mkdir(SHOTS_DIR, { recursive: true });
  const devServer = await startStaticServer({ rootDir: ROOT, port: 0, host: '127.0.0.1' });
  let browser = null;
  let previewServer = null;
  const pageErrors = [];
  const consoleErrors = [];
  const screenshots = [];

  try {
    browser = await launchHeadlessBrowser({ workspaceDir: ROOT });
    const { cdp } = browser;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
      pageErrors.push({
        type: 'exception',
        text: exceptionDetails.exception?.description ?? exceptionDetails.text,
        url: exceptionDetails.url ?? null
      });
    });
    cdp.on('Runtime.consoleAPICalled', ({ type, args }) => {
      if (type !== 'error') return;
      consoleErrors.push({
        type: 'console',
        text: args.map((arg) => arg.value ?? arg.description ?? '').join(' ')
      });
    });
    cdp.on('Log.entryAdded', ({ entry }) => {
      if (entry.level !== 'error') return;
      const fromPage =
        !entry.url ||
        entry.url.startsWith(devServer.url) ||
        (previewServer && entry.url.startsWith(previewServer.url)) ||
        entry.source === 'javascript';
      if (fromPage) {
        pageErrors.push({ type: 'log', text: entry.text, url: entry.url ?? null, source: entry.source });
      }
    });

    console.log(`[verify] browser: ${browser.browserPath}`);
    console.log(`[verify] dev server: ${devServer.url}`);

    // ── 1. Desktop ───────────────────────────────────────────
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1080,
      deviceScaleFactor: 1,
      mobile: false
    });
    await openAndWait(cdp, devServer.url);
    await sleep(1300);
    let s = await snap(cdp);
    check('桌面端页面与自动对局启动', s.status === 'running' && s.simTime > 0.5, `status=${s.status}, simTime=${s.simTime.toFixed(2)}`);
    check('默认匹配为吸血鬼 vs 魔术师', s.fighterIds.join(',') === 'vampire,magician' && s.hudNames.join(',') === '吸血鬼,魔术师', s.hudNames.join(' vs '));
    check('注册表菜单生成：2 角色 / 1 场景 / 4 档速度', s.optionCounts.characters === 2 && s.optionCounts.arenas === 1 && s.optionCounts.speed === 4, JSON.stringify(s.optionCounts));
    check('默认种子与 HUD 时间运行', s.seed === 20261222 && s.hudSeed === '20261222' && s.hudTime !== '00:00.0', `seed=${s.seed}, clock=${s.hudTime}`);
    check('桌面画布为正方形且未溢出', Math.abs(s.canvas.w - s.canvas.h) < 1.2 && s.canvas.w > 500 && s.docOverflowX <= 0, `${s.canvas.w.toFixed(1)}×${s.canvas.h.toFixed(1)}, overflowX=${s.docOverflowX}`);
    check('HUD 显示双方生命与技能冷却', s.hp.every((v) => v > 0 && v <= 100) && s.maxHp.join(',') === '100,100', `hp=${s.hp.join(',')}`);
    screenshots.push(await screenshot(cdp, 'desktop-battle.png'));

    // Pause / resume
    await click(cdp, '#btn-toggle');
    await sleep(260);
    const paused1 = await snap(cdp);
    await sleep(420);
    const paused2 = await snap(cdp);
    check('暂停后比赛时间冻结', paused1.status === 'paused' && paused2.status === 'paused' && Math.abs(paused2.simTime - paused1.simTime) < 1e-9, `t=${paused1.simTime.toFixed(3)} -> ${paused2.simTime.toFixed(3)}`);
    check('暂停时按钮与 HUD 状态同步', paused1.toggleLabel === '继续对战' && paused1.hudStatus === '已暂停', `${paused1.toggleLabel} / ${paused1.hudStatus}`);
    await click(cdp, '#btn-toggle');
    await sleep(430);
    const resumed = await snap(cdp);
    check('继续后恢复自动对战', resumed.status === 'running' && resumed.simTime > paused2.simTime + 0.2 && resumed.toggleLabel === '暂停', `Δsim=${(resumed.simTime - paused2.simTime).toFixed(2)}s`);

    // Speed
    await click(cdp, '.speed-btn[data-speed="2"]');
    await sleep(180);
    const speedStart = await snap(cdp);
    const speedStartMs = Date.now();
    await sleep(800);
    const speedEnd = await snap(cdp);
    const elapsedReal = (Date.now() - speedStartMs) / 1000;
    const ratio = (speedEnd.simTime - speedStart.simTime) / elapsedReal;
    check('2× 速度：按钮状态正确', speedEnd.speed === 2 && speedEnd.speedPressed.join(',') === '2', `pressed=${speedEnd.speedPressed.join(',')}`);
    check('2× 速度：模拟推进约 2 倍真实时间', ratio > 1.3 && ratio < 2.7, `实测 ${ratio.toFixed(2)}×`);
    await click(cdp, '.speed-btn[data-speed="4"]');
    await sleep(200);
    const speed4 = await snap(cdp);
    check('4× / 1× 速度切换', speed4.speed === 4 && speed4.speedPressed.join(',') === '4', `pressed=${speed4.speedPressed.join(',')}`);
    await click(cdp, '.speed-btn[data-speed="1"]');
    await sleep(160);

    // Restart
    const beforeRestart = await snap(cdp);
    await click(cdp, '#btn-restart');
    await sleep(280);
    const restarted = await snap(cdp);
    check('重新开始清理上一局并沿用种子', restarted.status === 'running' && restarted.seed === beforeRestart.seed && restarted.simSeed === beforeRestart.seed && restarted.simTime < 0.6 && restarted.simTime < beforeRestart.simTime, `simTime ${beforeRestart.simTime.toFixed(1)} -> ${restarted.simTime.toFixed(2)}`);
    check('重新开始清空卡牌/状态/结算面板', restarted.projectiles === 0 && restarted.statusCount === 0 && restarted.resultPanel.hidden && restarted.result === null, `projectiles=${restarted.projectiles}, statuses=${restarted.statusCount}`);

    // Seed manual + invalid
    await setSeedInput(cdp, '1000');
    await sleep(300);
    const seedApplied = await snap(cdp);
    check('手动种子应用并重开', seedApplied.seed === 1000 && seedApplied.simSeed === 1000 && seedApplied.hudSeed === '1000' && seedApplied.seedInput.value === '1000' && seedApplied.status === 'running', `seed=${seedApplied.seed}, clock=${seedApplied.simTime.toFixed(2)}`);
    await setSeedInput(cdp, 'not-a-seed');
    await sleep(180);
    const seedInvalid = await snap(cdp);
    check('非法种子被拒绝且保留原对局', seedInvalid.seed === 1000 && seedInvalid.seedInput.invalid && seedInvalid.toast.hidden === false && seedInvalid.toast.text.includes('整数'), `toast="${seedInvalid.toast.text}"`);
    await setSeedInput(cdp, '20261222');
    await sleep(320);
    const seedRestored = await snap(cdp);
    check('恢复默认种子 20261222', seedRestored.seed === 20261222 && seedRestored.hudSeed === '20261222' && seedRestored.seedInput.value === '20261222', `seed=${seedRestored.seed}`);

    // Mirror match
    await setSelect(cdp, 'fighter-a', 'magician');
    await sleep(350);
    const mirror = await snap(cdp);
    check('镜像对战：双魔术师可开局', mirror.fighterIds.join(',') === 'magician,magician' && mirror.hudNames.join(',') === '魔术师,魔术师' && mirror.status === 'running', mirror.hudNames.join(' vs '));
    let mirrorChips = null;
    try {
      mirrorChips = await waitFor(
        async () => {
          const current = await snap(cdp);
          return current.status === 'finished' || current.chips.every((n) => n > 0) ? current.chips : null;
        },
        { timeout: 3500, interval: 150, label: '镜像对战双方施法抽牌' }
      );
    } catch {
      mirrorChips = null;
    }
    check('镜像对战双方各自抽牌显示点数', Array.isArray(mirrorChips) && mirrorChips.length === 2 && mirrorChips.every((n) => n >= 1 && n <= 4), `chips=${JSON.stringify(mirrorChips)}`);
    await setSelect(cdp, 'fighter-a', 'vampire');
    await sleep(350);
    const restoredMatch = await snap(cdp);
    check('恢复默认对战组合', restoredMatch.fighterIds.join(',') === 'vampire,magician' && restoredMatch.status === 'running', restoredMatch.fighterIds.join(','));

    // Mute
    await click(cdp, '#btn-mute');
    await sleep(120);
    const muted = await snap(cdp);
    await click(cdp, '#btn-mute');
    await sleep(120);
    const unmuted = await snap(cdp);
    check('静音切换状态与标签', muted.mute.muted && muted.mute.pressed === 'true' && muted.mute.label === '声音 关' && !unmuted.mute.muted && unmuted.mute.label === '声音 开', `${muted.mute.label} -> ${unmuted.mute.label}`);

    // Spectate mode + Esc
    await click(cdp, '#btn-spectate');
    await sleep(360);
    const spectate = await snap(cdp);
    check('纯观战隐藏外围界面并按比例保持画布', spectate.spectate && spectate.controlDisplay === 'none' && spectate.mastheadDisplay === 'none' && Math.abs(spectate.canvas.w - spectate.canvas.h) < 1.2, `canvas=${spectate.canvas.w.toFixed(0)}×${spectate.canvas.h.toFixed(0)}`);
    screenshots.push(await screenshot(cdp, 'desktop-spectate.png'));
    await evaluate(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    await sleep(300);
    const afterEsc = await snap(cdp);
    check('Esc 退出纯观战并恢复控制面板', !afterEsc.spectate && afterEsc.controlDisplay !== 'none' && afterEsc.mastheadDisplay !== 'none', `control=${afterEsc.controlDisplay}`);

    // Run to finish at 4× on default seed
    await click(cdp, '.speed-btn[data-speed="4"]');
    await click(cdp, '#btn-restart');
    await sleep(250);
    const finishWait = await waitFor(
      async () => {
        const current = await snap(cdp);
        return current.status === 'finished' ? current : null;
      },
      { timeout: 38000, interval: 200, label: '4× 速度下默认种子对局结束' }
    );
    await sleep(550);
    const finished = await snap(cdp);
    check('对局在 4× 下正常结算', finishWait.finished && finished.status === 'finished' && finished.result && finished.result.reason && finished.simTime <= 120.05, `reason=${finished.result?.reason}, duration=${finished.simTime.toFixed(2)}s, winner=${finished.result?.winnerId}`);
    check('结算面板显示胜者/平局、原因与双方生命', !finished.resultPanel.hidden && /胜利|平局/.test(finished.resultPanel.title) && finished.resultPanel.reason.length > 4 && finished.resultPanel.items === 2, `${finished.resultPanel.kicker} / ${finished.resultPanel.title} / ${finished.resultPanel.reason}`);
    check('结束后停止战斗并提供再战（按钮禁用）', finished.finished && finished.toggleDisabled && finished.toggleLabel === '对局已结束' && finished.projectiles === 0 && finished.statusCount === 0, `toggle=${finished.toggleLabel}`);
    screenshots.push(await screenshot(cdp, 'desktop-result.png'));
    const finishedSeed = finished.seed;
    await click(cdp, '#btn-rematch');
    await sleep(360);
    const rematched = await snap(cdp);
    check('「再战（同种子）」清理结果并重新开局', rematched.status === 'running' && rematched.resultPanel.hidden && rematched.seed === finishedSeed && rematched.simTime < 0.8 && rematched.hp.every((v) => v === 100), `clock=${rematched.simTime.toFixed(2)}, seed=${rematched.seed}`);

    // ── 2. Mobile portrait ───────────────────────────────────
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
      screenWidth: 390,
      screenHeight: 844
    });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await openAndWait(cdp, devServer.url);
    await sleep(1100);
    const mobile = await snap(cdp);
    check('手机 390×844 页面无横向溢出', mobile.innerW === 390 && mobile.docOverflowX <= 1, `innerW=${mobile.innerW}, overflowX=${mobile.docOverflowX}`);
    check(
      '手机端战斗区等比例缩放且位于视口内',
      Math.abs(mobile.canvas.w - mobile.canvas.h) < 1.2 &&
        mobile.canvas.w > 340 &&
        mobile.canvas.x >= 0 &&
        mobile.canvas.x + mobile.canvas.w <= mobile.innerW + 1,
      `${mobile.canvas.w.toFixed(1)}×${mobile.canvas.h.toFixed(1)} @ x=${mobile.canvas.x.toFixed(1)}`
    );
    check('手机端对局与 HUD 正常运行', mobile.status === 'running' && mobile.simTime > 0.5 && mobile.hudNames.join(',') === '吸血鬼,魔术师' && mobile.toggleHeight >= 44, `simTime=${mobile.simTime.toFixed(2)}, toggleH=${mobile.toggleHeight.toFixed(1)}`);
    check('手机端 HUD 双角色与时钟同屏', mobile.hudNames.length === 2 && /^\d\d:\d\d\.\d$/.test(mobile.hudTime), `clock=${mobile.hudTime}`);
    screenshots.push(await screenshot(cdp, 'mobile-battle.png'));
    await evaluate(cdp, `document.getElementById('control-panel').scrollIntoView({ block: 'start' })`);
    await sleep(220);
    screenshots.push(await screenshot(cdp, 'mobile-controls.png'));
    await evaluate(cdp, `window.scrollTo(0, 0)`);
    await sleep(120);
    await click(cdp, '#btn-toggle');
    await sleep(220);
    const mobilePaused = await snap(cdp);
    await click(cdp, '#btn-toggle');
    await sleep(250);
    const mobileResumed = await snap(cdp);
    check('手机端暂停/继续可操作', mobilePaused.status === 'paused' && mobilePaused.toggleLabel === '继续对战' && mobileResumed.status === 'running', `${mobilePaused.status} -> ${mobileResumed.status}`);

    // ── 3. Built dist preview smoke ──────────────────────────
    if (fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
      previewServer = await startStaticServer({ rootDir: path.join(ROOT, 'dist'), port: 0, host: '127.0.0.1' });
      await openAndWait(cdp, previewServer.url);
      await sleep(700);
      const preview = await snap(cdp);
      check('dist 构建产物通过预览服务器可运行', preview.status === 'running' && preview.simTime > 0.2 && preview.fighterIds.join(',') === 'vampire,magician', `simTime=${preview.simTime.toFixed(2)}`);
      await previewServer.close();
      previewServer = null;
    } else {
      check('dist 构建产物存在', false, '未找到 dist/index.html，请先运行 npm run build');
    }

    const allErrors = [...pageErrors, ...consoleErrors];
    check('浏览器控制台无异常/错误', allErrors.length === 0, allErrors.length ? JSON.stringify(allErrors).slice(0, 400) : '0 errors');
  } catch (error) {
    failures.push(`脚本异常：${error.message}`);
    console.error(`[verify] 异常：${error.stack || error.message}`);
  } finally {
    const report = {
      generatedAt: new Date().toISOString(),
      browser: browser?.browserPath ?? null,
      devServer: devServer.url,
      screenshots,
      checks,
      failures,
      pageErrors,
      consoleErrors,
      ok: failures.length === 0
    };
    try {
      await fsp.mkdir(path.dirname(REPORT_PATH), { recursive: true });
      await fsp.writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    } catch (error) {
      console.error(`[verify] 写入报告失败：${error.message}`);
    }
    if (previewServer) await previewServer.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await devServer.close().catch(() => {});
  }

  console.log(`\n[verify] 检查 ${checks.length} 项，失败 ${failures.length} 项`);
  if (screenshots.length) console.log(`[verify] 截图：${screenshots.join(', ')}`);
  if (failures.length) {
    console.error(`[verify] 失败项：${failures.join('；')}`);
    process.exitCode = 1;
  } else {
    console.log('[verify] 全部通过');
  }
}

main();
