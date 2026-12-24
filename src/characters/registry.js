import { Registry } from '../core/registry.js';
import { vampireDefinition } from './vampire.js';
import { magicianDefinition } from './magician.js';
import { lancerDefinition } from './lancer.js';
import { guardianDefinition } from './guardian.js';
import { bladeDancerDefinition } from './blade_dancer.js';
import { demolitionistDefinition } from './demolitionist.js';
import { poisonerDefinition } from './poisoner.js';
import { frostMageDefinition } from './frost_mage.js';
import { stormcallerDefinition } from './stormcaller.js';
import { boomerangerDefinition } from './boomeranger.js';
import { engineerDefinition } from './engineer.js';
import { phantomDefinition } from './phantom.js';
import { cannoneerDefinition } from './cannoneer.js';
import { webHunterDefinition } from './web_hunter.js';
import { magnetistDefinition } from './magnetist.js';
import { swarmkeeperDefinition } from './swarmkeeper.js';
import { counterpuncherDefinition } from './counterpuncher.js';

export function createCharacterRegistry() {
  const registry = new Registry('角色');
  registry.register(vampireDefinition);
  registry.register(magicianDefinition);
  registry.register(lancerDefinition);
  registry.register(guardianDefinition);
  registry.register(bladeDancerDefinition);
  registry.register(demolitionistDefinition);
  registry.register(poisonerDefinition);
  registry.register(frostMageDefinition);
  registry.register(stormcallerDefinition);
  registry.register(boomerangerDefinition);
  registry.register(engineerDefinition);
  registry.register(phantomDefinition);
  registry.register(cannoneerDefinition);
  registry.register(webHunterDefinition);
  registry.register(magnetistDefinition);
  registry.register(swarmkeeperDefinition);
  registry.register(counterpuncherDefinition);
  return registry;
}

/** 默认角色注册表：新增角色只需在此 register。 */
export const characterRegistry = createCharacterRegistry();
