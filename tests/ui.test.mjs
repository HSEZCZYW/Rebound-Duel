import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatAmount, formatCooldown, formatHp, formatTime } from '../src/ui/format.js';
import { getSkillHud } from '../src/ui/hud.js';
import { buildMenuOptions, fillSelectOptions } from '../src/ui/menu.js';
import { createCharacterRegistry } from '../src/characters/registry.js';
import { eventsOf, freezeEntity, makeLabSim } from './helpers/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('显示格式：时间、生命值、伤害数值与冷却', () => {
  assert.equal(formatTime(0), '00:00.0');
  assert.equal(formatTime(1.234), '00:01.2');
  assert.equal(formatTime(59.99), '00:59.9');
  assert.equal(formatTime(61.25), '01:01.2');
  assert.equal(formatTime(120), '02:00.0');
  assert.equal(formatTime(-3), '00:00.0');
  assert.equal(formatTime(3599.9), '59:59.9');

  assert.equal(formatHp(100), '100');
  assert.equal(formatHp(87.99999999999999), '88');
  assert.equal(formatHp(96.99999999999999), '97');
  assert.equal(formatHp(0), '0');
  assert.equal(formatHp(-4), '0');
  assert.equal(formatHp(3.6), '3.6');
  assert.equal(formatHp(33.3333), '33.33');
  assert.equal(formatHp(100.004), '100');
  assert.equal(formatHp(89.25), '89.25');
  assert.equal(formatHp(88.5), '88.5');

  assert.equal(formatAmount(3), '3');
  assert.equal(formatAmount(3.6), '3.6');
  assert.equal(formatAmount(2.666), '2.67');
  assert.equal(formatAmount(0.75), '0.75');
  assert.equal(formatAmount(1.5), '1.5');
  assert.equal(formatAmount(1.499), '1.5');
  assert.equal(formatAmount(12.00000001), '12');
  assert.equal(formatAmount(-2), '2');
  assert.equal(formatAmount(0), '0');
  assert.equal(formatCooldown(1.234), '1.2');
  assert.equal(formatCooldown(-1), '0.0');
});

test('HUD 技能状态：就绪 / 冷却 / 咬合中 / 受控', () => {
  const { sim } = makeLabSim({ seed: 1234, fighterIds: ['vampire', 'dummy'] });
  const [vampire, target] = sim.entities;
  freezeEntity(vampire);
  freezeEntity(target);
  vampire.x = 240;
  vampire.y = 320;
  vampire.facing = 0;
  target.x = 300;
  target.y = 320;
  vampire.cooldown = 0;

  const ready = getSkillHud(vampire);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.label, '就绪');
  assert.equal(ready.fill, 1);

  sim.step(); // 咬合开始
  const active0 = getSkillHud(vampire);
  assert.equal(active0.state, 'active');
  assert.equal(active0.label, '咬合中 · 0/4');
  assert.equal(active0.fill, 0);
  for (let i = 0; i < 24; i += 1) sim.step();
  const active1 = getSkillHud(vampire);
  assert.equal(active1.label, '咬合中 · 1/4');
  assert.equal(active1.fill, 0.25);
  assert.equal(sim.ctx.isSkillBlocked(target), true);
  const targetControlled = getSkillHud(target);
  assert.equal(targetControlled.state, 'controlled');
  assert.match(targetControlled.label, /受控/);
  assert.equal(typeof targetControlled.fill, 'number');

  for (let i = 0; i < 72; i += 1) sim.step(); // 完成咬合并释放
  assert.equal(target.statuses.length, 0);
  const cooling = getSkillHud(vampire);
  assert.equal(cooling.state, 'cooldown');
  assert.equal(cooling.label, '冷却 2.4s');
  assert.equal(cooling.fill, 1);
  assert.equal(cooling.cooldownMax, 2.4);
  // 把双方分开并静止，确保后续只是在观察冷却倒计时，不会再次进入尖牙范围
  vampire.x = 100;
  vampire.y = 100;
  vampire.vx = 0;
  vampire.vy = 0;
  vampire.facing = 0;
  target.x = 560;
  target.y = 560;
  target.vx = 0;
  target.vy = 0;
  for (let i = 0; i < 120; i += 1) sim.step(); // 冷却 1 秒
  const coolingHalf = getSkillHud(vampire);
  assert.equal(coolingHalf.label, '冷却 1.4s');
  assert.ok(Math.abs(coolingHalf.fill - 1.4 / 2.4) < 1e-9);
  for (let i = 0; i < 180; i += 1) sim.step(); // 冷却结束
  assert.equal(getSkillHud(vampire).state, 'ready');

  // 魔术师冷却来源为 castInterval，初始剩余 0.8 秒
  const { sim: magicSim } = makeLabSim({ seed: 1234, fighterIds: ['magician', 'dummy'] });
  const magician = magicSim.entities[0];
  const magHud = getSkillHud(magician);
  assert.equal(magHud.state, 'cooldown');
  assert.equal(magHud.cooldownMax, 1.6);
  assert.equal(magHud.label, '冷却 0.8s');
  assert.ok(Math.abs(magHud.fill - 0.5) < 1e-9);

  // 没有冷却定义的自定义角色回退为就绪
  const custom = { definition: {}, config: { skill: {} }, cooldown: 0, statuses: [], state: {} };
  assert.deepEqual(getSkillHud(custom), { state: 'ready', label: '就绪', fill: 1, cooldown: 0, cooldownMax: 0 });
});

test('菜单辅助：选项顺序与文字来自注册表，fillSelectOptions 清空并追加选项', () => {
  const registry = createCharacterRegistry();
  const options = buildMenuOptions(registry);
  const expectedIds = [
    'vampire', 'magician', 'lancer', 'guardian', 'blade_dancer', 'demolitionist',
    'poisoner', 'frost_mage', 'stormcaller', 'boomeranger', 'engineer', 'phantom',
    'cannoneer', 'web_hunter', 'magnetist', 'swarmkeeper', 'counterpuncher'
  ];
  const expectedNames = [
    '吸血鬼', '魔术师', '枪骑士', '铁卫', '双刃舞者', '爆破手',
    '毒药师', '冰术师', '雷术师', '回旋猎手', '工程师', '幻影刺客',
    '重炮手', '织网猎手', '磁力师', '蜂群使', '反击武者'
  ];
  const expectedRoles = [
    '近战', '远程', '近战', '近战', '近战', '远程',
    '远程', '远程', '远程', '远程', '远程', '近战',
    '远程', '近战', '远程', '远程', '近战'
  ];
  const expectedLabels = expectedNames.map((name, index) => `${name} · ${expectedRoles[index]}`);
  assert.equal(options.length, 17);
  assert.deepEqual(options.map((o) => o.value), expectedIds);
  assert.deepEqual(options.map((o) => o.label), expectedLabels);
  assert.deepEqual(options.map((o) => o.roleLabel), expectedRoles);
  assert.match(options[0].title, /鲜血伯爵/);
  assert.match(options[0].title, /近战普攻：4 点伤害 \/ 0\.65 秒冷却/);
  assert.match(options[1].title, /远程普攻：2 点伤害 \/ 1\.1 秒冷却/);
  assert.match(options[1].description, /1\.6 秒/);
  assert.match(options[1].description, /远程普攻：2 点伤害 \/ 1\.1 秒冷却/);

  const created = [];
  globalThis.document = {
    createElement(tag) {
      const node = { tagName: tag.toUpperCase(), value: '', textContent: '', title: '' };
      created.push(node);
      return node;
    }
  };
  try {
    const select = {
      innerHTML: 'stale',
      children: [],
      append(...nodes) {
        this.children.push(...nodes);
      }
    };
    fillSelectOptions(select, options);
    assert.equal(select.innerHTML, '');
    assert.equal(select.children.length, 17);
    assert.deepEqual(select.children.map((n) => n.value), expectedIds);
    assert.deepEqual(select.children.map((n) => n.textContent), expectedLabels);
    assert.match(select.children[0].title, /鲜血伯爵/);
    assert.ok(created.every((n) => n.tagName === 'OPTION'));
  } finally {
    delete globalThis.document;
  }
});

test('页面结构：脚本引用的全部元素 id 都存在于 index.html，且无重复 id', () => {
  const html = read('index.html');
  const appJs = read('src/ui/app.js');
  const htmlIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const duplicates = htmlIds.filter((id, index) => htmlIds.indexOf(id) !== index);
  assert.deepEqual(duplicates, [], 'index.html 不应有重复 id');
  const htmlIdSet = new Set(htmlIds);
  const appIds = [...appJs.matchAll(/byId\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(appIds.length >= 25, `应从 app.js 提取到足够的元素引用，实际 ${appIds.length}`);
  for (const id of appIds) {
    assert.ok(htmlIdSet.has(id), `app.js 引用的 #${id} 不在 index.html 中`);
  }
  for (const required of [
    'arena-canvas',
    'hud-fighter-0',
    'hud-fighter-1',
    'hud-time',
    'hud-status',
    'hud-seed',
    'speed-group',
    'seed-input',
    'btn-apply-seed',
    'fighter-a',
    'fighter-b',
    'arena-select',
    'btn-toggle',
    'btn-restart',
    'btn-new-seed',
    'btn-mute',
    'btn-spectate',
    'btn-spectate-label',
    'btn-mute-label',
    'result-overlay',
    'result-title',
    'result-reason',
    'result-hp',
    'btn-rematch',
    'btn-rematch-new',
    'spectate-exit',
    'toast',
    'control-panel',
    'stage'
  ]) {
    assert.ok(htmlIdSet.has(required), `index.html 缺少 #${required}`);
  }
  const actions = new Set([...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]));
  for (const action of [
    'spectate',
    'mute',
    'toggle',
    'restart',
    'new-seed',
    'apply-seed',
    'exit-spectate',
    'rematch',
    'rematch-new-seed'
  ]) {
    assert.ok(actions.has(action), `index.html 缺少 data-action="${action}"`);
  }
  assert.match(html, /<script type="module" src="\.\/src\/main\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\.\/styles\.css" \/>/);
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /name="viewport"/);
});

test('离线与零依赖：浏览器代码只使用相对导入，不发起网络请求，包无第三方依赖', () => {
  const srcFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|mjs)$/.test(entry.name)) srcFiles.push(full);
    }
  };
  const srcDir = path.join(ROOT, 'src');
  walk(srcDir);
  assert.ok(srcFiles.length >= 12);
  const importRe = /(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;
  for (const file of srcFiles) {
    const source = fs.readFileSync(file, 'utf8');
    let match;
    importRe.lastIndex = 0;
    while ((match = importRe.exec(source)) !== null) {
      const spec = match[1];
      assert.ok(spec.startsWith('./') || spec.startsWith('../'), `${path.relative(ROOT, file)} 使用了非相对导入：${spec}`);
      const target = path.resolve(path.dirname(file), spec.split('?')[0]);
      assert.ok(fs.existsSync(target) && fs.statSync(target).isFile(), `${path.relative(ROOT, file)} 的导入不存在：${spec}`);
    }
    assert.equal(/\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|sendBeacon|importScripts/.test(source), false, `${path.relative(ROOT, file)} 不应发起网络请求`);
    assert.equal(/@import\s|url\(\s*['"]?https?:/.test(source), false);
  }
  const html = read('index.html');
  assert.equal(/<(?:script|img|link)[^>]+(?:src|href)="https?:/i.test(html), false, 'index.html 不应加载外部资源');
  const css = read('styles.css');
  assert.equal(/@import\s/.test(css), false, 'CSS 不应使用 @import');
  assert.equal(/url\(\s*['"]?https?:/.test(css), false, 'CSS 不应引用外部 URL');
  assert.match(css, /url\("data:image\/svg\+xml,/, '下拉箭头使用内联 data URI');

  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.private, true);
  for (const script of ['dev', 'build', 'test', 'simulate', 'verify:browser', 'preview', 'start']) {
    assert.equal(typeof pkg.scripts[script], 'string', `缺少 npm script: ${script}`);
  }
});

test('样式表：花括号配对、包含响应式与纯观战规则', () => {
  const raw = read('styles.css');
  const stripped = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
  let balance = 0;
  for (const ch of stripped) {
    if (ch === '{') balance += 1;
    else if (ch === '}') balance -= 1;
    assert.ok(balance >= 0, 'CSS 花括号提前闭合');
  }
  assert.equal(balance, 0, 'CSS 花括号未配对');
  assert.ok((raw.match(/@media/g) ?? []).length >= 4, '应包含桌面/移动端响应式断点');
  assert.match(raw, /body\.spectate \.control-panel/);
  assert.match(raw, /\.result-overlay\s*\{/);
  assert.match(raw, /aspect-ratio:\s*1\s*\/\s*1/);
  assert.match(raw, /@media \(max-width: 620px\)/);
  assert.match(raw, /prefers-reduced-motion/);
});
