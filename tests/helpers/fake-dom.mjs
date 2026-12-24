import fs from 'node:fs';

/**
 * 仅用于 Node 冒烟测试的极简 DOM / Canvas 替身。
 * 它解析真实的 index.html 主体，让 ArenaApp、Renderer、Effects 在无浏览器环境下
 * 也能实际执行初始化、点击、键盘与整局渲染路径；不参与任何正式运行时代码。
 */

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr'
]);

export class FakeClassList {
  constructor() {
    this._set = new Set();
  }

  add(...names) {
    for (const name of names) if (name) this._set.add(String(name));
  }

  remove(...names) {
    for (const name of names) this._set.delete(String(name));
  }

  contains(name) {
    return this._set.has(String(name));
  }

  toggle(name, force) {
    const key = String(name);
    if (force === undefined) {
      if (this._set.has(key)) {
        this._set.delete(key);
        return false;
      }
      this._set.add(key);
      return true;
    }
    if (force) this._set.add(key);
    else this._set.delete(key);
    return Boolean(force);
  }

  toString() {
    return [...this._set].join(' ');
  }
}

export class FakeStyle {
  constructor() {
    this._properties = new Map();
  }

  setProperty(name, value) {
    const key = String(name);
    this._properties.set(key, String(value));
    this[key] = String(value);
  }

  getPropertyValue(name) {
    return this._properties.get(String(name)) ?? '';
  }

  removeProperty(name) {
    const key = String(name);
    const old = this._properties.get(key) ?? '';
    this._properties.delete(key);
    delete this[key];
    return old;
  }
}

function parseAttributes(text) {
  const attrs = [];
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    attrs.push({
      name: match[1].toLowerCase(),
      value: match[2] ?? match[3] ?? match[4] ?? ''
    });
  }
  return attrs;
}

export class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.dataset = {};
    this.style = new FakeStyle();
    this.classList = new FakeClassList();
    this._listeners = new Map();
    this._text = '';
    this._rect = { x: 0, y: 0, top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 };
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.title = '';
    this.type = '';
    this.name = '';
    this.options = [];
  }

  get id() {
    return this.attributes.get('id') ?? '';
  }

  set id(value) {
    this.setAttribute('id', value);
  }

  get className() {
    return this.classList.toString();
  }

  set className(value) {
    this.classList = new FakeClassList();
    this.classList.add(...String(value).split(/\s+/).filter(Boolean));
  }

  setAttribute(name, value) {
    const key = String(name).toLowerCase();
    const text = String(value);
    this.attributes.set(key, text);
    if (key === 'class') this.className = text;
    if (key === 'id') {
      this.ownerDocument?._registerId?.(this, text);
    }
    if (key === 'hidden') this.hidden = true;
    if (key === 'disabled') this.disabled = true;
    if (key === 'value') this.value = text;
    if (key === 'title') this.title = text;
    if (key === 'type') this.type = text;
    if (key === 'name') this.name = text;
    if (key.startsWith('data-')) {
      const dataKey = key
        .slice(5)
        .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[dataKey] = text;
    }
  }

  getAttribute(name) {
    const key = String(name).toLowerCase();
    if (key === 'class') return this.className;
    if (key === 'id') return this.id;
    if (key === 'hidden') return this.hidden ? '' : null;
    if (key === 'disabled') return this.disabled ? '' : null;
    return this.attributes.has(key) ? this.attributes.get(key) : null;
  }

  hasAttribute(name) {
    return this.getAttribute(name) !== null;
  }

  removeAttribute(name) {
    const key = String(name).toLowerCase();
    this.attributes.delete(key);
    if (key === 'hidden') this.hidden = false;
    if (key === 'disabled') this.disabled = false;
    if (key === 'class') this.classList = new FakeClassList();
    if (key.startsWith('data-')) {
      const dataKey = key
        .slice(5)
        .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      delete this.dataset[dataKey];
    }
  }

  get textContent() {
    if (!this.children.length) return this._text;
    return this._text + this.children.map((child) => child.textContent).join('');
  }

  set textContent(value) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = String(value ?? '');
  }

  get innerHTML() {
    return this._innerHTML ?? '';
  }

  set innerHTML(html) {
    this._innerHTML = String(html ?? '');
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = '';
    this.options = [];
    const nodes = parseHtmlFragment(this._innerHTML, this.ownerDocument, this);
    this.append(...nodes);
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node == null) continue;
      if (typeof node === 'string') {
        this._text += node;
        continue;
      }
      if (node.parentNode) {
        const idx = node.parentNode.children.indexOf(node);
        if (idx >= 0) node.parentNode.children.splice(idx, 1);
      }
      node.parentNode = this;
      this.children.push(node);
      if (this.tagName === 'SELECT' && node.tagName === 'OPTION') {
        this.options.push(node);
      }
      this.ownerDocument?._indexTree?.(node);
    }
  }

  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = '';
    this.options = [];
    this.append(...nodes);
  }

  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }

  addEventListener(type, handler) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this._listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(handler);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatchEvent(event) {
    if (!event.target) event.target = this;
    let node = this;
    while (node) {
      const list = node._listeners?.get(event.type);
      if (list) {
        for (const handler of [...list]) handler.call(node, event);
      }
      if (!event.bubbles) break;
      node = node.parentNode;
    }
    return true;
  }

  click() {
    if (this.disabled) return;
    this.dispatchEvent(makeEvent('click', { bubbles: true, target: this }));
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  matches(selector) {
    return matchesSelector(this, selector);
  }

  closest(selector) {
    let current = this;
    while (current) {
      if (current.matches?.(selector)) return current;
      current = current.parentNode;
    }
    return null;
  }

  querySelectorAll(selector) {
    const parts = String(selector).trim().split(/\s+/);
    const out = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matchesSelectorChain(child, parts)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  getBoundingClientRect() {
    const r = this._rect;
    return { ...r };
  }

  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
    this.dispatchEvent(makeEvent('focus', { bubbles: false, target: this }));
  }

  blur() {
    if (this.ownerDocument && this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
    this.dispatchEvent(makeEvent('blur', { bubbles: false, target: this }));
  }

  scrollIntoView() {}
}

function makeEvent(type, init = {}) {
  return {
    type,
    bubbles: Boolean(init.bubbles),
    cancelable: Boolean(init.cancelable),
    defaultPrevented: false,
    propagationStopped: false,
    target: init.target ?? null,
    currentTarget: null,
    key: init.key ?? '',
    code: init.code ?? '',
    ctrlKey: Boolean(init.ctrlKey),
    metaKey: Boolean(init.metaKey),
    altKey: Boolean(init.altKey),
    shiftKey: Boolean(init.shiftKey),
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    }
  };
}

export { makeEvent };

function matchesSelector(element, selector) {
  const sel = String(selector).trim();
  if (!sel) return false;
  if (sel === '[data-action]') return element.dataset.action !== undefined;

  const attrMatch = sel.match(/^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/);
  if (attrMatch) {
    const name = attrMatch[1];
    const expected = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4];
    const actual = name.startsWith('data-')
      ? element.dataset[name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())]
      : element.getAttribute(name);
    if (expected === undefined) return actual !== undefined && actual !== null;
    return String(actual ?? '') === expected;
  }

  const tokens = sel.match(/(\.[a-zA-Z0-9_-]+|#[a-zA-Z0-9_-]+|\[[^\]]+\]|[a-zA-Z][a-zA-Z0-9_-]*)/g);
  if (!tokens) return false;
  for (const token of tokens) {
    if (token.startsWith('.')) {
      if (!element.classList.contains(token.slice(1))) return false;
    } else if (token.startsWith('#')) {
      if (element.id !== token.slice(1)) return false;
    } else if (token.startsWith('[')) {
      if (!matchesSelector(element, token)) return false;
    } else if (element.tagName !== token.toUpperCase()) {
      return false;
    }
  }
  return true;
}

function matchesSelectorChain(element, parts) {
  if (!matchesSelector(element, parts[parts.length - 1])) return false;
  let current = element.parentNode;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    let found = false;
    while (current) {
      if (matchesSelector(current, parts[i])) {
        found = true;
        current = current.parentNode;
        break;
      }
      current = current.parentNode;
    }
    if (!found) return false;
  }
  return true;
}

export class FakeCanvasContext {
  constructor(canvas, stats) {
    this.canvas = canvas;
    this.stats = stats;
    this.fillStyle = '#000';
    this.strokeStyle = '#000';
    this.lineWidth = 1;
    this.lineCap = 'butt';
    this.lineJoin = 'miter';
    this.globalAlpha = 1;
    this.globalCompositeOperation = 'source-over';
    this.font = '10px sans-serif';
    this.textAlign = 'start';
    this.textBaseline = 'alphabetic';
    this.shadowColor = 'transparent';
    this.shadowBlur = 0;
    this.shadowOffsetX = 0;
    this.shadowOffsetY = 0;
    this.lineDashOffset = 0;
    return new Proxy(this, {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop !== 'string') return undefined;
        if (prop === 'measureText') {
          return (text) => {
            stats.calls.measureText = (stats.calls.measureText ?? 0) + 1;
            return { width: String(text).length * 7 };
          };
        }
        return (...args) => {
          stats.calls[prop] = (stats.calls[prop] ?? 0) + 1;
          if (prop === 'createLinearGradient' || prop === 'createRadialGradient' || prop === 'createPattern') {
            return { addColorStop() {} };
          }
          if (prop === 'getImageData') {
            return { data: new Uint8ClampedArray(4), width: 1, height: 1 };
          }
          return undefined;
        };
      },
      set(target, prop, value) {
        target[prop] = value;
        return true;
      }
    });
  }
}

export class FakeCanvasElement extends FakeElement {
  constructor(ownerDocument) {
    super('canvas', ownerDocument);
    this.width = 1280;
    this.height = 1280;
    this._rect = { x: 0, y: 0, top: 0, left: 0, width: 720, height: 720, right: 720, bottom: 720 };
    this._stats = { calls: {} };
    this._context = null;
  }

  getContext(kind) {
    if (kind !== '2d') return null;
    if (!this._context) this._context = new FakeCanvasContext(this, this._stats);
    return this._context;
  }
}

export class FakeDocument {
  constructor() {
    this._ids = new Map();
    this.body = new FakeElement('body', this);
    this.documentElement = new FakeElement('html', this);
    this.documentElement.append(this.body);
    this.activeElement = this.body;
    this.readyState = 'complete';
    this.title = '';
  }

  createElement(tagName) {
    const tag = String(tagName).toLowerCase();
    if (tag === 'canvas') return new FakeCanvasElement(this);
    return new FakeElement(tag, this);
  }

  createTextNode(text) {
    return String(text);
  }

  _registerId(element, id) {
    if (id) this._ids.set(id, element);
  }

  _indexTree(node) {
    if (!node || !node.tagName) return;
    if (node.id) this._ids.set(node.id, node);
    for (const child of node.children ?? []) this._indexTree(child);
  }

  getElementById(id) {
    return this._ids.get(String(id)) ?? null;
  }

  querySelector(selector) {
    return this.body.querySelector(selector);
  }

  querySelectorAll(selector) {
    return this.body.querySelectorAll(selector);
  }

  addEventListener() {}
}

export function parseHtmlFragment(html, ownerDocument, parent = null) {
  const roots = [];
  if (!parent) parent = { children: [], ownerDocument };
  const stack = [parent];
  const tokenRe = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>/g;
  let match;
  while ((match = tokenRe.exec(html)) !== null) {
    const raw = match[0];
    if (raw.startsWith('<!--')) continue;
    const isClosing = raw.startsWith('</');
    const tag = match[1].toLowerCase();
    if (isClosing) {
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tagName === tag.toUpperCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const element = ownerDocument.createElement(tag);
    const attrText = match[2] ?? '';
    for (const attr of parseAttributes(attrText)) {
      if (attr.name === 'disabled' || attr.name === 'hidden') {
        element.setAttribute(attr.name, '');
      } else {
        element.setAttribute(attr.name, attr.value);
      }
    }
    const current = stack[stack.length - 1];
    if (current === parent) {
      // 根级节点由调用方 append（innerHTML 或 document.body）并登记 id
      roots.push(element);
    } else {
      element.parentNode = current;
      current.children.push(element);
    }
    const selfClosing = Boolean(match[3]) || VOID_TAGS.has(tag);
    if (!selfClosing) stack.push(element);
  }
  return roots;
}

/**
 * 读取真实 index.html 的 body，构建可运行的假 DOM；返回控制器方便测试取用。
 */
export function installFakeDom({ htmlPath }) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (!bodyMatch) throw new Error('index.html 缺少 <body>');
  const document = new FakeDocument();
  const nodes = parseHtmlFragment(bodyMatch[1], document, document.body);
  document.body.append(...nodes);
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  document.title = titleMatch ? titleMatch[1].trim() : '';

  const windowListeners = new Map();
  const timers = new Map();
  let nextTimer = 1;
  let rafQueue = [];
  let nextRaf = 1;
  const windowObject = {
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 900,
    addEventListener(type, handler) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = windowListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(handler);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      const list = windowListeners.get(event.type);
      if (list) for (const handler of [...list]) handler.call(windowObject, event);
      return true;
    },
    requestAnimationFrame(callback) {
      rafQueue.push(callback);
      nextRaf += 1;
      return nextRaf;
    },
    cancelAnimationFrame() {
      // 简化实现：已排队的回调仍会执行一次；测试不使用取消
    },
    setTimeout(callback, delay) {
      const id = nextTimer;
      nextTimer += 1;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    }
  };

  return {
    document,
    window: windowObject,
    windowListeners,
    timers,
    dispatchWindowEvent(event) {
      return windowObject.dispatchEvent({ preventDefault() {}, ...event });
    },
    runAnimationFrame(timestamp) {
      const due = rafQueue;
      rafQueue = [];
      for (const callback of due) callback(timestamp);
      return due.length;
    },
    hasRaf() {
      return rafQueue.length > 0;
    }
  };
}
