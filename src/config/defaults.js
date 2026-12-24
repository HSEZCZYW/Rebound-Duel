/**
 * 全部初始数值集中于此。对局逻辑只读取合并后的配置对象。
 * 修改本文件后运行 `npm test` 与 `npm run simulate` 重新验证。
 */
export const DEFAULT_CONFIG = {
  simulation: {
    fixedDt: 1 / 120,
    maxMatchTime: 120,
    maxFrameDelta: 0.05,
    maxStepsPerAdvance: 48,
    ballRestitution: 1,
    wallRestitution: 1,
    speedCapFactor: 1.5,
    minSpeedFactor: 0.35,
    // 普通运动速度回复：碰撞/击退后若速度大小低于基础速度，按此速率（1/s）回升，
    // 不削减冲刺/击退等高于基础速度的爆发；设为 0 关闭。
    speedRecoveryRate: 2.5,
    collisionIterations: 3
  },
  battle: {
    initialAimJitter: 0.46,
    steeringRate: 0.6
  },
  // 所有主战小球共用的普通攻击（冷却独立于角色主动技能）。
  // 定位由 basicAttack.mode 集中声明：未声明者默认近战；远程角色使用
  // combat.rangedBasicAttack 模板（真实投射物）。角色可在
  // characters.<id>.basicAttack 下覆盖任意字段（含 mode / 视觉样式）。
  combat: {
    basicAttack: {
      mode: 'melee',
      damage: 4,
      cooldown: 0.65,
      // 很短的基础近战触及，避免高速擦碰时视觉刚接触却未触发。
      reach: 8,
      knockback: 0
    },
    rangedBasicAttack: {
      mode: 'ranged',
      // 初始筛查（280 场）远程 59.29% / 近战 40.71%，按允许范围 2–3 取 2，
      // 降低通用远程普攻的持续消耗，让两类更接近五五开；技能强弱留待逐角色调整。
      damage: 2,
      cooldown: 1.1,
      range: 480,
      speed: 500,
      hitRadius: 5,
      lifetime: 1.05,
      maxBounces: 0,
      muzzleOffset: 2,
      // 自动瞄准时的提前量系数（1 = 按目标当前速度预测命中点）。
      lead: 1,
      knockback: 0
    }
  },
  characters: {
    vampire: {
      maxHp: 120,
      radius: 24,
      speed: 300,
      mass: 1,
      basicAttack: { mode: 'melee' },
      skill: {
        id: 'bloodBite',
        name: '血之咬合',
        cooldown: 2.4,
        controlTime: 0.8,
        drainRatio: 0.03,
        drainInterval: 0.2,
        healMultiplier: 1,
        fangLength: 24,
        fangBaseOffset: 11,
        fangSpread: 8,
        fangTipSpread: 5,
        fangHitRadius: 4.5,
        fangTurnRate: 9,
        holdDistance: 46,
        releaseSpeed: 240
      }
    },
    magician: {
      maxHp: 96,
      radius: 24,
      speed: 215,
      mass: 1,
      basicAttack: {
        mode: 'ranged',
        visual: 'arcane',
        color: '#b48cff',
        accent: '#f0e4ff'
      },
      skill: {
        id: 'fateCards',
        name: '命运之牌',
        castInterval: 1.6,
        initialCooldown: 0.8,
        countMin: 1,
        countMax: 4,
        rankMin: 1,
        rankMax: 13,
        baseDamage: 4,
        highRankThreshold: 10,
        highRankBonus: 2,
        cardSpeed: 440,
        fanAngleDeg: 24,
        cardBounces: 1,
        cardLifetime: 2.5,
        cardWidth: 22,
        cardHeight: 32,
        hitWidthScale: 0.9,
        wallClearanceScale: 0.85,
        spinAmplitude: 0.2,
        spinSpeed: 7,
        revealDuration: 0.9
      }
    },
    lancer: {
      maxHp: 122,
      radius: 24,
      speed: 300,
      mass: 1.05,
      basicAttack: { mode: 'melee' },
      skill: {
        id: 'lanceStrike',
        name: '近斩远刺',
        cooldown: 1.7,
        initialCooldown: 0.7,
        // 表面间隙 = 两球中心距 - 双方半径。
        slashGap: 45,
        thrustRange: 175,
        slashReach: 68,
        slashArcDeg: 145,
        slashDuration: 0.22,
        slashDamage: 9,
        slashKnockback: 150,
        windupDuration: 0.16,
        windupMoveFactor: 0.55,
        turnRate: 8,
        thrustSpeed: 620,
        thrustDuration: 0.2,
        thrustSpeedCapMultiplier: 3.2,
        lanceLength: 54,
        thrustHitRadius: 9,
        thrustDamage: 14,
        thrustKnockback: 330,
        cancelCooldown: 0.5,
        color: '#ffd166'
      }
    },
    guardian: {
      maxHp: 150,
      radius: 26,
      speed: 285,
      mass: 1.35,
      basicAttack: { mode: 'melee' },
      skill: {
        id: 'aegisSpin',
        name: '旋盾壁垒',
        cooldown: 3.5,
        initialCooldown: 0.6,
        shieldDuration: 1.9,
        shieldRadius: 56,
        shieldSpinSpeed: 4.2,
        // 护盾展开期间对真实伤害的统一乘数（25% 减伤），与既有减伤状态相乘叠加。
        damageTakenMultiplier: 0.75,
        bashRadius: 58,
        bashDamage: 5,
        bashKnockback: 150,
        bashInterval: 0.8,
        bashInitialDelay: 0.15,
        color: '#6fd6ff'
      }
    },
    blade_dancer: {
      maxHp: 112,
      radius: 23,
      speed: 315,
      mass: 0.85,
      basicAttack: { mode: 'melee' },
      skill: {
        id: 'dualDance',
        name: '双刃弧斩',
        cooldown: 1.3,
        initialCooldown: 0,
        bladeCount: 2,
        // 敌对目标表面间隙 ≤ triggerGap 时主动出刀；slashReach 为刀光外缘。
        triggerGap: 55,
        slashReach: 55,
        slashArcDeg: 115,
        swingInterval: 0.16,
        swingDuration: 0.22,
        recoveryDuration: 0.16,
        damage: 5,
        knockback: 60,
        // 待机防御：每次敌对飞行物进入护体范围只抽样一次，30% 拦截并立即销毁。
        interceptChance: 0.3,
        guardRadius: 40,
        guardColor: '#9fe8ff',
        guardFieldLifetime: 600,
        color: '#ff8fc7'
      }
    },
    demolitionist: {
      maxHp: 94,
      radius: 24,
      speed: 210,
      mass: 1,
      basicAttack: {
        mode: 'ranged',
        visual: 'ember',
        color: '#ff9f43',
        accent: '#ffe0b8',
        damage: 2.5,
        cooldown: 0.52,
        range: 460,
        speed: 460,
        hitRadius: 6,
        lifetime: 1.05,
        knockback: 45,
        // 普攻弹接触目标后的小范围爆炸：敌对对象每个最多受伤一次。
        impactRadius: 28,
        impactKnockback: 60
      },
      skill: {
        id: 'fuseBomb',
        name: '黏着爆弹',
        cooldown: 2.4,
        initialCooldown: 0.7,
        throwSpeed: 360,
        projectileRadius: 9,
        projectileLifetime: 1.6,
        fuse: 0.7,
        blastRadius: 78,
        blastDamage: 15,
        blastKnockback: 280,
        maxActive: 2,
        color: '#ff9f43'
      }
    },
    poisoner: {
      maxHp: 90,
      radius: 24,
      speed: 215,
      mass: 0.95,
      basicAttack: {
        mode: 'ranged',
        damage: 1,
        visual: 'poison',
        color: '#7ee05a',
        accent: '#e2ffc2'
      },
      skill: {
        id: 'venomShot',
        name: '毒液弹',
        cooldown: 1.05,
        initialCooldown: 0.5,
        projectileSpeed: 360,
        projectileRadius: 7,
        lifetime: 2.4,
        maxBounces: 1,
        impactDamage: 1.5,
        poisonDamagePerStack: 0.75,
        poisonInterval: 0.5,
        poisonDuration: 3.0,
        maxStacks: 5,
        color: '#7ee05a'
      }
    },
    frost_mage: {
      maxHp: 90,
      radius: 24,
      speed: 210,
      mass: 0.95,
      basicAttack: {
        mode: 'ranged',
        visual: 'frost',
        color: '#7fe4ff',
        accent: '#effdff'
      },
      skill: {
        id: 'frostShard',
        name: '冰晶冻结',
        cooldown: 0.85,
        initialCooldown: 0.45,
        projectileSpeed: 380,
        projectileRadius: 6.5,
        lifetime: 2.5,
        maxBounces: 1,
        damage: 6,
        slowMultiplier: 0.55,
        slowDuration: 1.4,
        freezeHits: 3,
        freezeDuration: 0.55,
        freezeCooldown: 3.0,
        buildupReset: 4.0,
        color: '#7fe4ff'
      }
    },
    stormcaller: {
      maxHp: 94,
      radius: 24,
      speed: 210,
      mass: 0.95,
      basicAttack: {
        mode: 'ranged',
        visual: 'lightning',
        color: '#ffe066',
        accent: '#fff8c9',
        damage: 5,
        cooldown: 0.75,
        range: 480,
        speed: 520,
        hitRadius: 7,
        lifetime: 1.05
      },
      skill: {
        id: 'lightningStep',
        name: '雷闪瞬移',
        cooldown: 2.2,
        initialCooldown: 0.6,
        blinkDistance: 175,
        minLandingRatio: 0.55,
        afterimageDuration: 0.34,
        color: '#ffe066'
      }
    },
    boomeranger: {
      maxHp: 96,
      radius: 24,
      speed: 225,
      mass: 1,
      basicAttack: {
        mode: 'ranged',
        visual: 'disc',
        color: '#ffc857',
        accent: '#fff1b8'
      },
      skill: {
        id: 'returnBoomerang',
        name: '回旋镖',
        cooldown: 1.5,
        initialCooldown: 0.5,
        outSpeed: 430,
        returnSpeed: 430,
        outDuration: 0.5,
        lifetime: 3.0,
        hitRadius: 13,
        damage: 8,
        knockback: 160,
        maxActive: 1,
        color: '#ffc857'
      }
    },
    engineer: {
      maxHp: 94,
      radius: 24,
      speed: 205,
      mass: 1,
      basicAttack: {
        mode: 'ranged',
        visual: 'gear',
        color: '#ffb347',
        accent: '#fff0cf'
      },
      skill: {
        id: 'towerDeploy',
        name: '三塔部署',
        cooldown: 3.0,
        initialCooldown: 0.8,
        towerLifetime: 6.2,
        maxTowers: 3,
        towerRadius: 13,
        // 每次部署用对局 seeded RNG 按权重抽取一种塔：射击 50% / 医疗 25% / 陷阱 25%。
        towerWeights: { shoot: 0.5, heal: 0.25, trap: 0.25 },
        shoot: {
          damage: 5,
          fireInterval: 0.55,
          fireRange: 270,
          projectileSpeed: 420,
          projectileRadius: 5,
          projectileLifetime: 1.7,
          color: '#ffb347'
        },
        heal: {
          amount: 4,
          interval: 0.8,
          range: 170,
          initialDelay: 0.25,
          radius: 14,
          color: '#5fe3a1'
        },
        trap: {
          layInterval: 1.4,
          initialDelay: 0.4,
          maxTraps: 2,
          trapRadius: 20,
          lifetime: 4.0,
          triggerRoot: 0.6,
          rootImmunity: 1.8,
          triggerCooldown: 1.0,
          leadTime: 0.35,
          color: '#a98bff'
        },
        color: '#ffb347'
      }
    },
    phantom: {
      maxHp: 112,
      radius: 22,
      speed: 325,
      mass: 0.82,
      basicAttack: { mode: 'melee' },
      skill: {
        id: 'phaseStrike',
        name: '虚影突袭',
        cooldown: 2.7,
        initialCooldown: 0.7,
        evadeDuration: 0.45,
        evadeMoveMultiplier: 0.85,
        dashDuration: 0.22,
        dashSpeed: 760,
        dashSpeedCapMultiplier: 3.4,
        strikeReach: 12,
        strikeRadius: 10,
        damage: 18,
        knockback: 260,
        color: '#b28dff'
      }
    },
    cannoneer: {
      maxHp: 100,
      radius: 26,
      speed: 195,
      mass: 1.35,
      basicAttack: {
        mode: 'ranged',
        visual: 'shell',
        color: '#ff7b54',
        accent: '#ffe0cf'
      },
      skill: {
        id: 'siegeCannon',
        name: '重炮轰击',
        cooldown: 2.6,
        initialCooldown: 0.9,
        chargeTime: 0.85,
        chargeMoveFactor: 0.6,
        turnRate: 4.5,
        projectileSpeed: 560,
        projectileRadius: 11,
        projectileLifetime: 2.2,
        damage: 26,
        knockback: 320,
        recoilSpeed: 380,
        color: '#ff7b54'
      }
    },
    web_hunter: {
      maxHp: 116,
      radius: 24,
      speed: 305,
      mass: 0.95,
      basicAttack: { mode: 'melee' },
      skill: {
        id: 'wallSnare',
        name: '墙壁牵丝',
        maxLength: 320,
        lifetime: 6.5,
        maxThreads: 6,
        wallCooldown: 0.3,
        minLength: 24,
        damage: 1,
        slowMultiplier: 0.7,
        slowDuration: 1.2,
        hitCooldown: 0.8,
        threadWidth: 4,
        color: '#9be564'
      }
    },
    magnetist: {
      maxHp: 96,
      radius: 24,
      speed: 220,
      mass: 1,
      basicAttack: {
        mode: 'ranged',
        visual: 'magnet',
        color: '#e05fa0',
        accent: '#9fd8ff'
      },
      skill: {
        id: 'magnetPulse',
        name: '磁极脉冲',
        cooldown: 1.45,
        initialCooldown: 0.5,
        fieldDuration: 0.9,
        fieldRadius: 190,
        pullTurnRate: 5.2,
        damage: 7,
        maxActive: 1,
        colorAttract: '#ff5fa2',
        colorRepel: '#5fb8ff'
      }
    },
    swarmkeeper: {
      maxHp: 90,
      radius: 23,
      speed: 215,
      mass: 0.9,
      basicAttack: {
        mode: 'ranged',
        // 半伤规则：普攻由 2 × 0.5 精确取 1，后续平衡不得改动。
        damage: 1,
        visual: 'honey',
        color: '#ffd23f',
        accent: '#fff3c4'
      },
      skill: {
        id: 'swarmCall',
        name: '蜂群出击',
        cooldown: 1.8,
        initialCooldown: 0.6,
        spawnCount: 2,
        maxSwarm: 4,
        unitMaxHp: 6,
        unitLifetime: 5.0,
        unitRadius: 7,
        unitSpeed: 265,
        steerRate: 7,
        // 半伤规则：蜇刺由 3 × 0.5 精确取 1.5，后续平衡不得改动。
        stingDamage: 1.5,
        stingInterval: 0.6,
        knockback: 50,
        color: '#ffd23f'
      }
    },
    counterpuncher: {
      maxHp: 130,
      radius: 25,
      speed: 295,
      mass: 1.2,
      // 反击武者沿用原有贴身拳击手感：伤害 4、间隔 1.1 秒、额外触及 16、击退 120。
      basicAttack: {
        mode: 'melee',
        damage: 4,
        cooldown: 1.1,
        reach: 16,
        knockback: 120
      },
      skill: {
        id: 'riposteStance',
        name: '瞬影反击',
        cooldown: 3.0,
        initialCooldown: 1.4,
        // 反击就绪窗口精确 1 秒；窗口内受到一次实际非致命敌对伤害才触发。
        readyWindow: 1.0,
        counterDamage: 12,
        counterKnockback: 200,
        counterBackGap: 8,
        afterimageDuration: 0.32,
        readyColor: '#ff9c4a',
        counterColor: '#ff8c42',
        color: '#ffb26b'
      }
    }
  },
  arenas: {
    square: {
      width: 640,
      height: 640
    }
  },
  defaultMatch: {
    seed: 20261222,
    fighterIds: ['vampire', 'magician'],
    arenaId: 'square'
  },
  ui: {
    speeds: [0.5, 1, 2, 4],
    defaultSpeed: 1,
    hudUpdateInterval: 0.05
  }
};
