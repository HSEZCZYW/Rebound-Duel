/**
 * 通用定义注册表。角色与场景注册表都基于它，界面菜单直接从注册表生成。
 */
export class Registry {
  constructor(kind = 'item') {
    this.kind = kind;
    this._items = new Map();
  }

  register(definition) {
    if (!definition || typeof definition !== 'object') {
      throw new TypeError(`${this.kind} 定义必须是对象`);
    }
    const { id, name } = definition;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(id)) {
      throw new TypeError(`${this.kind} id 必须是小写字母/数字/下划线/连字符：${String(id)}`);
    }
    if (typeof name !== 'string' || !name.trim()) {
      throw new TypeError(`${this.kind} "${id}" 缺少显示名称 name`);
    }
    if (this._items.has(id)) {
      throw new Error(`${this.kind} "${id}" 已注册，不能重复注册`);
    }
    this._items.set(id, definition);
    return this;
  }

  get(id) {
    const item = this._items.get(id);
    if (!item) throw new Error(`未知的${this.kind}：${id}`);
    return item;
  }

  has(id) {
    return this._items.has(id);
  }

  ids() {
    return [...this._items.keys()];
  }

  list() {
    return [...this._items.values()];
  }
}
