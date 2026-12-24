import { createConfig } from './config/config.js';
import { characterRegistry } from './characters/registry.js';
import { arenaRegistry } from './arenas/registry.js';
import { ArenaApp } from './ui/app.js';

const config = createConfig();
const app = new ArenaApp({ config, characterRegistry, arenaRegistry });
app.init();

// 供本地验收脚本读取只读调试句柄；游戏逻辑不依赖它。
window.__BALL__ = {
  app,
  get session() {
    return app.session;
  }
};
