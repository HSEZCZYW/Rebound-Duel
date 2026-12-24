import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CDP {
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket 连接超时')), 10000);
      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('WebSocket 连接失败'));
        },
        { once: true }
      );
    });
    return new CDP(ws);
  }

  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = new Map();
    this.closed = false;
    ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
      } catch {
        return;
      }
      this._handle(message);
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error('CDP 连接已关闭'));
      }
      this.pending.clear();
    });
  }

  _handle(message) {
    if (message.id) {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
      else entry.resolve(message.result ?? {});
      return;
    }
    if (message.method) {
      const list = this.handlers.get(message.method);
      if (list) for (const handler of [...list]) handler(message.params ?? {});
    }
  }

  send(method, params = {}, timeoutMs = 20000) {
    if (this.closed) return Promise.reject(new Error(`CDP 已关闭，无法发送 ${method}`));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 超时：${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set());
    this.handlers.get(method).add(handler);
    return () => this.handlers.get(method)?.delete(handler);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

export async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true
  });
  if (result.exceptionDetails) {
    const text =
      result.exceptionDetails.exception?.description ??
      result.exceptionDetails.text ??
      'unknown evaluation error';
    throw new Error(`页面脚本执行失败：${text}`);
  }
  return result.result?.value;
}

export async function waitFor(fn, { timeout = 15000, interval = 100, label = '条件' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`等待超时（${timeout}ms）：${label}${lastError ? `；最后错误：${lastError.message}` : ''}`);
}

export function findBrowser() {
  const candidates = [];
  if (process.env.BROWSER_PATH) candidates.push(process.env.BROWSER_PATH);
  if (process.platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA
    ].filter(Boolean);
    for (const root of roots) {
      candidates.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
      candidates.push(path.join(root, 'Chromium', 'Application', 'chrome.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    candidates.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium'
    );
  }
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // ignore
    }
  }
  return null;
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
  return response.json();
}

/**
 * 启动无头 Chromium/Chrome/Edge 并通过 DevTools 协议连接。
 * 仅访问本机回环地址；profile 放在工作区 .tmp 下并在关闭时清理。
 */
export async function launchHeadlessBrowser({ workspaceDir, browserPath = findBrowser() } = {}) {
  if (!browserPath) {
    throw new Error('未找到 Chrome/Edge/Chromium，可用 BROWSER_PATH 指定可执行文件');
  }
  const profileDir = path.join(workspaceDir, '.tmp', `browser-profile-${process.pid}-${Date.now()}`);
  await fsp.mkdir(profileDir, { recursive: true });
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-default-apps',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-domain-reliability',
    '--disable-client-side-phishing-detection',
    '--metrics-recording-only',
    '--no-pings',
    '--mute-audio',
    '--hide-scrollbars',
    '--window-size=1440,1080',
    '--disable-features=Translate,MediaRouter,OptimizationHints,InterestFeedContentSuggestions,AutofillServerCommunication',
    '--force-color-profile=srgb',
    'about:blank'
  ];
  const child = spawn(browserPath, args, { stdio: 'ignore', windowsHide: true });
  let exitInfo = null;
  child.once('exit', (code, signal) => {
    exitInfo = { code, signal };
  });

  const portFile = path.join(profileDir, 'DevToolsActivePort');
  let port = null;
  const deadline = Date.now() + 20000;
  const cleanupProfile = async () => {
    for (let i = 0; i < 5; i += 1) {
      try {
        await fsp.rm(profileDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 120 });
        return;
      } catch {
        await sleep(150);
      }
    }
  };
  while (Date.now() < deadline) {
    if (exitInfo) {
      await cleanupProfile();
      throw new Error(
        `浏览器启动后立即退出（code=${exitInfo.code} signal=${exitInfo.signal}）。` +
          '这通常表示当前受限制的环境阻止了 Chromium 的 Crashpad 或进程间命名管道；' +
          '请在普通桌面环境运行 npm run verify:browser，或按 README 手动验收。'
      );
    }
    try {
      if (fs.existsSync(portFile)) {
        const content = await fsp.readFile(portFile, 'utf8');
        const firstLine = content.split(/\r?\n/)[0].trim();
        if (/^\d+$/.test(firstLine)) {
          port = Number(firstLine);
          break;
        }
      }
    } catch {
      // 文件可能尚未写完，继续尝试
    }
    await sleep(80);
  }
  if (!port) {
    try {
      child.kill();
    } catch {
      // ignore
    }
    await cleanupProfile();
    throw new Error('等待浏览器 DevTools 端口超时');
  }

  let cdp;
  try {
    let targets = [];
    let target = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      targets = await fetchJson(`http://127.0.0.1:${port}/json/list`);
      target = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
      if (target) break;
      await sleep(100);
    }
    if (!target) {
      target = await fetchJson(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    }
    cdp = await CDP.connect(target.webSocketDebuggerUrl);
  } catch (error) {
    try {
      child.kill();
    } catch {
      // ignore
    }
    await cleanupProfile();
    throw error;
  }

  async function close() {
    try {
      await cdp.send('Browser.close', {}, 3000);
    } catch {
      // ignore
    }
    cdp.close();
    const exitDeadline = Date.now() + 4000;
    while (!exitInfo && Date.now() < exitDeadline) await sleep(60);
    if (!exitInfo) {
      try {
        child.kill();
      } catch {
        // ignore
      }
      await sleep(250);
    }
    for (let i = 0; i < 6; i += 1) {
      try {
        await fsp.rm(profileDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 120 });
        break;
      } catch {
        await sleep(200);
      }
    }
  }

  return { child, cdp, port, profileDir, close, browserPath };
}
