/**
 * 统一对战事件日志。所有事件按发生顺序追加，带自增序号与模拟时间，
 * 供界面特效、音效、测试和统计共同消费。
 */
export const EVENT_TYPES = Object.freeze({
  BATTLE_START: 'battleStart',
  CAST: 'cast',
  HIT: 'hit',
  DAMAGE: 'damage',
  HEAL: 'heal',
  STATUS_APPLY: 'statusApply',
  STATUS_REMOVE: 'statusRemove',
  DEATH: 'death',
  BATTLE_END: 'battleEnd',
  PROJECTILE_BOUNCE: 'projectileBounce',
  PROJECTILE_EXPIRE: 'projectileExpire'
});

export class EventLog {
  constructor() {
    this.items = [];
  }

  emit(type, payload = {}, time = 0) {
    const event = { seq: this.items.length + 1, type, time, ...payload };
    this.items.push(event);
    return event;
  }

  all() {
    return this.items;
  }

  ofType(type) {
    return this.items.filter((event) => event.type === type);
  }

  since(cursor = 0) {
    const start = Math.max(0, Math.min(cursor, this.items.length));
    return { events: this.items.slice(start), cursor: this.items.length };
  }

  get length() {
    return this.items.length;
  }
}
