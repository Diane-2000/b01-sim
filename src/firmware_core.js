(function (global) {
  'use strict';

  const CONST = {
    // 整机 6 大状态（对齐 Host_CMS79F726/app_fsm.h）
    ST_SLEEP: 0,
    ST_CHARGING: 1,
    ST_STANDBY: 2,
    ST_WORKING: 3,
    ST_FAULT: 4,
    ST_FACTORY: 5,

    STATE_NAMES: [
      'ST_SLEEP · 关机休眠',
      'ST_CHARGING · 充电中',
      'ST_STANDBY · 开机待机',
      'ST_WORKING · 护理工作中',
      'ST_FAULT · 异常保护',
      'ST_FACTORY · 工厂产测'
    ],

    // 护理头 ID（对齐 proto_common.h）
    HEAD_NONE: 0x00,
    HEAD_1: 0x01,     // 红光630 + 近红外850 + 恒温42℃
    HEAD_2: 0x02,     // 红光630可调 + EMS三档
    HEAD_3: 0x03,     // 蓝光415 + 恒温15℃制冷
    HEAD_UNKNOWN: 0xFF,

    HEAD_NAMES: {
      0x00: '无头 / 未锁紧',
      0x01: '头1 · 红光+近红外+42℃温热',
      0x02: '头2 · 红光+EMS微电流',
      0x03: '头3 · 蓝光+15℃冰敷制冷',
      0xFF: '未知 / 超功率头'
    },

    // 故障码（对齐 proto_common.h）
    FAULT_NONE: 0,
    FAULT_HEAD_UNLOCKED: 1, // E1
    FAULT_HEAD_UNKNOWN: 2,  // E2
    FAULT_OVER_TEMP: 3,     // E3
    FAULT_LOW_TEMP: 4,      // E4
    FAULT_COMM_OR_EMS: 5,   // E5
    FAULT_CHARGE_ERR: 6,    // E6
    FAULT_LOW_BATTERY: 7,   // Lo

    FAULT_NAMES: {
      0: '无故障',
      1: 'E1 · 护理头未锁紧 / 脱落',
      2: 'E2 · 未知头 / 超功率头',
      3: 'E3 · 过温保护 (≥46℃)',
      4: 'E4 · 防冻保护 (≤5℃)',
      5: 'E5 · EMS过压 / 通信异常',
      6: 'E6 · 充电超时异常 (>5h)',
      7: 'Lo · 电量极低关机'
    },

    // 定时与系统常量（对齐 config.h）
    WORK_TIME_SEC: 600,          // 10 分钟 = 600s
    STANDBY_TIMEOUT_SEC: 60,     // 待机 60s 自动关机
    FAULT_TIMEOUT_SEC: 15,       // 故障界面 15s 自动关机
    CHARGE_MAX_SEC: 28800,       // 充电总超时 8 小时（适配 5000mAh 2S 电池）
    GEAR_DISP_MS: 2000,          // 换档数码管临显 2 秒

    // 2S 电池（7.4V 5000mAh/37Wh）与 MK120 V1.1 优化算法参数
    CELL_FULL_MV: 4150,
    CELL_CHG_FULL_MIN_MV: 4000,
    CELL_ZERO_UNLOCK_MV: 3600,
    CELL_LOW_WARN_MV: 3350,
    CELL_SHUTDOWN_MV: 3200,
    BATT_MAS_PER_PCT: 165600,    // 4600mAh 有效可用容量（165600 mA*s / 1%）
    CHG_CV_START_PCT: 80,
    CHG_CC_SEC_PER_PCT: 150,
    CHG_CV_SEC_PER_PCT: 300,

    // 9 点分段线性 OCV 表（对齐 3.40V=0% .. 4.15V=100%）
    OCV_MV: [3400, 3500, 3600, 3700, 3800, 3900, 3970, 4080, 4150],
    OCV_PCT: [0, 5, 10, 21, 37, 58, 75, 90, 100],

    // 护理头控温与 EMS 参数（对齐 head_config.h）
    HEAT_TARGET_C: 42.0,
    HEAT_SOFT_STOP_C: 44.0,
    HEAT_OVER_TEMP_C: 46.0,
    COOL_TARGET_C: 15.0,
    COOL_SOFT_STOP_C: 10.0,
    COOL_LOW_TEMP_C: 5.0,
    AMBIENT_C: 25.0,

    // EMS 方案 A 参数
    EMS_TARGET_MA: [0, 0.8, 1.5, 2.2],      // 500Ω 负载三档峰值电流
    EMS_TARGET_HV: [0, 30.0, 50.0, 70.0],   // 三档目标 VCC-H (V)
    EMS_OVP_HV: 114.0,                      // 过压硬切断 (V)
    EMS_RAMP_MS: 500,                       // 500ms 软启动爬坡
    EMS_BREATH_ON_MS: 2000,                 // 呼吸节拍：2.0s 输出
    EMS_BREATH_PERIOD_MS: 2500,             // 总周期 2.5s（含 0.5s 放松）
    EMS_BURST_ON_MS: 20,                    // 25Hz 调制：20ms 导通 / 20ms 休止
    EMS_BURST_PERIOD_MS: 40,

    // 光源占空比（0~1000）
    LED_DUTY_G: [0, 550, 750, 950]
  };

  function ocvMvToPct(mv) {
    if (mv <= CONST.OCV_MV[0]) return 0;
    if (mv >= CONST.OCV_MV[8]) return 100;
    for (let i = 0; i < 8; i++) {
      const loM = CONST.OCV_MV[i], hiM = CONST.OCV_MV[i + 1];
      if (mv < hiM) {
        const loP = CONST.OCV_PCT[i], hiP = CONST.OCV_PCT[i + 1];
        return Math.floor(loP + ((mv - loM) * (hiP - loP)) / (hiM - loM));
      }
    }
    return 100;
  }

  function pctToOcvMv(pct) {
    const p = Math.max(0, Math.min(100, pct));
    if (p <= 0) return CONST.OCV_MV[0];
    if (p >= 100) return CONST.OCV_MV[8];
    for (let i = 0; i < 8; i++) {
      const loP = CONST.OCV_PCT[i], hiP = CONST.OCV_PCT[i + 1];
      if (p <= hiP) {
        const loM = CONST.OCV_MV[i], hiM = CONST.OCV_MV[i + 1];
        return loM + ((p - loP) * (hiM - loM)) / (hiP - loP);
      }
    }
    return CONST.OCV_MV[8];
  }

  function pctToBarLevel(pct) {
    if (pct < 20) return 0;
    if (pct < 45) return 1;
    if (pct < 75) return 2;
    return 3;
  }

  // 轻量 Web Audio 蜂鸣器（模拟 BZ1 短鸣/长鸣/告警音，支持静音开关在仿真器 UI 中关闭）
  class BuzzerAudio {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }
    beep(durMs, freq = 2700, gainVal = 0.06) {
      if (!this.enabled) return;
      try {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return;
        if (!this.ctx) this.ctx = new AC();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(gainVal, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + durMs / 1000);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + durMs / 1000 + 0.01);
      } catch (_) {}
    }
  }

  class B01FirmwareSim {
    constructor(logFn) {
      this.logFn = logFn || (() => {});
      this.audio = new BuzzerAudio();

      // 虚拟时钟
      this.simMs = 0;
      this.speed = 1;
      this.paused = false;
      this.realKeyHold = true;
      this.infiniteBat = false;

      // 物理环境与外设输入状态
      this.phy = {
        mountedHead: CONST.HEAD_1,  // 当前物理安装的护理头
        headLocked: true,           // 卡扣是否锁紧
        dockedBase: false,          // 是否放在立式充电底座上
        usbPlugged: false,          // 是否直插 USB-C 线
        skinContact: false,         // 头2 EMS 电极是否贴肤（P00 / ANY01）
        trueSoc: 72.0,              // 2S 电池真实 SOC (%)
        cellMvTrue: pctToOcvMv(72.0), // 单节等效真实端电压 (mV)
        vddMv: 3300,
        loadMa: 0,                  // 当前电池放电/充电电流 (mA，充电为负)
        headTempC: CONST.AMBIENT_C, // 护理头表面实测温度 (℃)
        emsHvV: 0,                  // 头2 VCC-H 实时高压 (V)
        emsOutMa: 0,                // 头2 实时输出电流 (mA)
        emsBurstActive: false,      // 当前是否处于 EMS 脉冲导通瞬间（用于 3D 视效）
        injectThermalFault: false,  // 仿真面板手动注入过温/防冻异常
        injectOvpFault: false       // 仿真面板手动注入 EMS 过压异常
      };

      // 主机 EEPROM 双槽记忆（对齐 svc_store.c）
      this.eeprom = {
        headGears: { 1: 1, 2: 1, 3: 1 },
        savedPct: 0xFF,
        writeCount: 0,
        activeSlot: 'A'
      };

      // 主机状态机与运行上下文（对齐 app_fsm.c + svc_power.c）
      this.host = {
        state: CONST.ST_SLEEP,
        gear: 1,
        fault: CONST.FAULT_NONE,
        workRemS: CONST.WORK_TIME_SEC,
        idleS: 0,
        blinkPhase: 0,
        chgAnimStep: 0,
        gearDispMs: 0,              // 换档临显 L1/L2/L3 剩余毫秒数（0~2000ms）
        lvEn: false,                // RB4 护理头 7.4V 总供电开关
        chEn: false,                // RA0 充电通路使能
        vibeRemMs: 0,               // 振动马达 M1 剩余时间（驱动 3D 机身微振）
        beepRemMs: 0,               // 蜂鸣器 BZ1 剩余时间

        // SvcPower 内部状态（对齐 MK120 优化版）
        fwPct: 72,
        cellMvFilt: pctToOcvMv(72.0),
        filterReady: true,
        chgFull: false,
        chgDispSec: 0,              // 关机充电亮屏 8 秒跑马倒计时（0=息屏省电）
        fullDebS: 0,
        chgTotalS: 0,
        chgStepS: 0,
        workMas: 0,
        cooldownS: 0,
        settleS: 0,
        rebaseTarget: 0xFF,
        rebaseStepS: 0,
        lowWarn: false,
        lowShutdown: false,
        lowSec: 0
      };

      // 护理头单固件内部状态（对齐 Head_CMS8S6990）
      this.headFw = {
        active: false,
        cmdHeadId: CONST.HEAD_NONE,
        gear: 0,
        led630En: false,
        led415En: false,
        pwmLedRb: 0,                // PWM4 (0~1000)
        pwmLed850: 0,               // PWM5 (0~1000)
        pwmThermal: 0,              // PWM6 (0~1000)
        pwmEmsBoost: 0,             // PWM1 (0~1000)
        emsRampMs: 0,
        emsBreathMs: 0,
        emsBurstMs: 0,
        emsPolarity: 0,
        emsLastGear: 0,
        emsOvpLatch: false,
        pidInteg: 0,
        commIdleMs: 0,
        lastFrameHex: '-- -- -- -- -- --'
      };

      // 内部调度累积器
      this._acc10ms = 0;
      this._acc100ms = 0;
      this._acc200ms = 0;
      this._acc500ms = 0;
      this._acc1s = 0;

      this._bootInit();
    }

    log(msg, level = 'info') {
      this.logFn(this.simMs, msg, level);
    }

    _bootInit() {
      this.host.cellMvFilt = this.phy.cellMvTrue;
      this.host.fwPct = (this.eeprom.savedPct <= 100)
        ? this.eeprom.savedPct
        : ocvMvToPct(this.host.cellMvFilt);
      if (this.host.fwPct === 0 && this.host.cellMvFilt >= CONST.CELL_ZERO_UNLOCK_MV) {
        this.host.fwPct = ocvMvToPct(this.host.cellMvFilt);
        this.log('EEPROM 0% 遇静置 ≥3.60V，自动解锁重建电量', 'ok');
      }
      this.host.gear = this.eeprom.headGears[this.getEffectiveHeadId()] || 1;
      this.log('系统上电冷启完成，已发停机帧并进入低功耗休眠 (长按 S1 1.5s 开机)', 'info');
    }

    getEffectiveHeadId() {
      if (!this.phy.headLocked || this.phy.mountedHead === CONST.HEAD_NONE) {
        return CONST.HEAD_NONE;
      }
      return this.phy.mountedHead;
    }

    isValidHeadLocked() {
      const hid = this.getEffectiveHeadId();
      return hid === CONST.HEAD_1 || hid === CONST.HEAD_2 || hid === CONST.HEAD_3;
    }

    isVbusConnected() {
      return this.phy.dockedBase || this.phy.usbPlugged;
    }

    _triggerFeedback(beepMs, vibeMs, freq = 2700) {
      if (beepMs > 0) {
        this.host.beepRemMs = beepMs;
        this.audio.beep(beepMs, freq);
      }
      if (vibeMs > 0) {
        this.host.vibeRemMs = vibeMs;
      }
    }

    _saveEeprom(reason) {
      this.eeprom.savedPct = this.host.fwPct;
      this.eeprom.writeCount += 1;
      this.eeprom.activeSlot = (this.eeprom.writeCount % 2 === 1) ? 'A' : 'B';
      if (reason) {
        this.log(`EEPROM 槽${this.eeprom.activeSlot} 已保存 (${reason}, 电量 ${this.eeprom.savedPct}%)`, 'info');
      }
    }

    _syncGearForHead() {
      const hid = this.getEffectiveHeadId();
      if (hid >= 1 && hid <= 3) {
        this.host.gear = this.eeprom.headGears[hid] || 1;
      } else {
        this.host.gear = 1;
      }
    }

    _sendHeadFrame(cmd, headId, gear) {
      let ctrl = gear & 0x03;
      if (cmd === 0x01) {
        if (headId === CONST.HEAD_1) ctrl |= (0x04 | 0x08);      // LED + HEAT
        else if (headId === CONST.HEAD_2) ctrl |= (0x04 | 0x10); // LED + EMS
        else if (headId === CONST.HEAD_3) ctrl |= (0x04 | 0x20); // LED + COOL
      }
      const remMin = Math.floor(this.host.workRemS / 60);
      const chk = ((0xAA + cmd + headId + ctrl + remMin) & 0xFF) ^ 0x5A;
      const bytes = [0xAA, cmd, headId, ctrl, remMin, chk];
      this.headFw.lastFrameHex = bytes.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');

      if (!this.host.lvEn || !this.isValidHeadLocked()) return;
      this.headFw.commIdleMs = 0;
      if (cmd === 0x02) {
        this._stopHeadFw();
      } else if (cmd === 0x01) {
        if (this.headFw.cmdHeadId !== headId) {
          this._stopHeadFw();
        }
        this.headFw.active = true;
        this.headFw.cmdHeadId = headId;
        this.headFw.gear = gear;
      }
    }

    _stopHeadFw() {
      this.headFw.active = false;
      this.headFw.cmdHeadId = CONST.HEAD_NONE;
      this.headFw.gear = 0;
      this.headFw.led630En = false;
      this.headFw.led415En = false;
      this.headFw.pwmLedRb = 0;
      this.headFw.pwmLed850 = 0;
      this.headFw.pwmThermal = 0;
      this.headFw.pwmEmsBoost = 0;
      this.headFw.emsRampMs = 0;
      this.headFw.emsBreathMs = 0;
      this.headFw.emsBurstMs = 0;
      this.headFw.emsLastGear = 0;
      this.headFw.emsOvpLatch = false;
      this.headFw.pidInteg = 0;
      this.phy.emsHvV = 0;
      this.phy.emsOutMa = 0;
      this.phy.emsBurstActive = false;
    }

    _limitOneBar(targetPct) {
      const curB = pctToBarLevel(this.host.fwPct);
      const tgtB = pctToBarLevel(targetPct);
      if (tgtB > curB + 1) return [20, 45, 75, 75][curB];
      if (tgtB + 1 < curB) return [19, 19, 44, 74][curB];
      return targetPct;
    }

    _rebaseOnNewWork() {
      if (this.isVbusConnected() || !this.host.filterReady || this.host.cooldownS > 0) return;
      const ocvPct = ocvMvToPct(this.host.cellMvFilt);
      if (ocvPct >= this.host.fwPct) return;
      if (this.host.fwPct - ocvPct < 10) return;
      const stepped = this._limitOneBar(ocvPct);
      this.host.fwPct = stepped;
      if (stepped > ocvPct) {
        this.host.rebaseTarget = ocvPct;
        this.host.rebaseStepS = 0;
      } else {
        this.host.rebaseTarget = 0xFF;
      }
      this.host.workMas = 0;
      this.log(`新护理建基校准：静置 OCV=${ocvPct}%，限单格下修至 ${stepped}%`, 'warn');
    }

    _enterState(nextSt) {
      const prev = this.host.state;
      this.host.state = nextSt;
      this.host.idleS = 0;
      if (nextSt !== CONST.ST_STANDBY && nextSt !== CONST.ST_WORKING) {
        this.host.gearDispMs = 0;
      }

      if (nextSt === CONST.ST_SLEEP) {
        this._sendHeadFrame(0x02, this.getEffectiveHeadId(), 0);
        this._stopHeadFw();
        this.host.lvEn = false;
        this.host.chEn = false;
        this.host.fault = CONST.FAULT_NONE;
        if (prev === CONST.ST_WORKING) this.host.cooldownS = 60;
        this._saveEeprom('关机休眠');
      } else if (nextSt === CONST.ST_CHARGING) {
        this._sendHeadFrame(0x02, this.getEffectiveHeadId(), 0);
        this._stopHeadFw();
        this.host.lvEn = false;
        this.host.chEn = true;
        this.host.fault = CONST.FAULT_NONE;
        this.host.chgFull = false;
        this.host.chgDispSec = 8;   // 接入底座充电亮屏跑马 8 秒
        this.host.fullDebS = 0;
        this.host.chgTotalS = 0;
        this.host.chgStepS = 0;
        this.host.lowWarn = false;
        this.host.lowShutdown = false;
        this.host.settleS = 5;
        this._triggerFeedback(80, 0, 2900);
        this.log('检测到充电接入，立即切断护理头供电并进入充电态', 'ok');
      } else if (nextSt === CONST.ST_STANDBY) {
        this._sendHeadFrame(0x02, this.getEffectiveHeadId(), 0);
        this._stopHeadFw();
        this.host.lvEn = true;
        this.host.fault = CONST.FAULT_NONE;
        if (prev === CONST.ST_WORKING) {
          this.host.cooldownS = 60;
          this.host.settleS = 5;
        }
      } else if (nextSt === CONST.ST_WORKING) {
        this.host.fault = CONST.FAULT_NONE;
        this.host.lvEn = true;
        this.host.settleS = 5;
        this.host.lowSec = 0;
        this._sendHeadFrame(0x01, this.getEffectiveHeadId(), this.host.gear);
        this._triggerFeedback(60, 80, 3000);
        this.log(`启动护理：${CONST.HEAD_NAMES[this.getEffectiveHeadId()]} · ${this.host.gear} 档`, 'ok');
      } else if (nextSt === CONST.ST_FAULT) {
        this._sendHeadFrame(0x02, this.getEffectiveHeadId(), 0);
        this._stopHeadFw();
        if (this.host.fault === CONST.FAULT_CHARGE_ERR) {
          this.host.chEn = false;
        }
        this._triggerFeedback(220, 0, 1800);
        this.log(`触发保护告警：${CONST.FAULT_NAMES[this.host.fault]}`, 'err');
      } else if (nextSt === CONST.ST_FACTORY) {
        this._sendHeadFrame(0x02, this.getEffectiveHeadId(), 0);
        this._stopHeadFw();
        this.host.lvEn = true;
        this._triggerFeedback(150, 100, 3400);
        this.log('进入工厂产测模式：数码管 88 全亮，全部图标点亮', 'warn');
      }
    }

    // =========================================================================
    // 外部交互 API（供 3D 视口点击与右侧工程面板调用）
    // =========================================================================
    handleKeyEvent(key, type) {
      this.host.idleS = 0;

      // 组合键 S1+S2 长按 3s 进/出产测模式
      if (key === 'combo' && type === 'long') {
        if (this.host.state === CONST.ST_FACTORY) {
          this._enterState(CONST.ST_SLEEP);
        } else {
          this._enterState(CONST.ST_FACTORY);
        }
        return;
      }

      // 充电态严禁开机工作
      if (this.host.state === CONST.ST_CHARGING) {
        if (key === 's1') {
          this.log('充电期间禁止开机或启动护理输出（安全红线）', 'warn');
        }
        return;
      }

      // 关机态：仅响应 S1 长按 1.5s 开机
      if (this.host.state === CONST.ST_SLEEP) {
        if (key === 's1' && type === 'long') {
          if (this.host.fwPct === 0 && !this.infiniteBat) {
            this.host.fault = CONST.FAULT_LOW_BATTERY;
            this._enterState(CONST.ST_FAULT);
          } else {
            this.host.workRemS = CONST.WORK_TIME_SEC;
            this._syncGearForHead();
            this._triggerFeedback(100, 140, 2900);
            this._enterState(CONST.ST_STANDBY);
            this.log(`长按 S1 开机 -> 待机（恢复记忆 ${this.host.gear} 档，严禁自启）`, 'ok');
          }
        }
        return;
      }

      // 任意开机状态下长按 S1 均关机休眠
      if (key === 's1' && type === 'long') {
        this._triggerFeedback(260, 160, 2200);
        this._enterState(CONST.ST_SLEEP);
        this.log('长按 S1 关机休眠', 'info');
        return;
      }

      // 待机 / 暂停态
      if (this.host.state === CONST.ST_STANDBY) {
        if (key === 's1' && type === 'short') {
          if (!this.isValidHeadLocked()) {
            this.host.fault = (this.getEffectiveHeadId() === CONST.HEAD_UNKNOWN)
              ? CONST.FAULT_HEAD_UNKNOWN : CONST.FAULT_HEAD_UNLOCKED;
            this._enterState(CONST.ST_FAULT);
          } else {
            if (this.host.workRemS === CONST.WORK_TIME_SEC) {
              this._rebaseOnNewWork();
            }
            this._enterState(CONST.ST_WORKING);
          }
        } else if (key === 's2' && type === 'short') {
          this.host.gear = (this.host.gear >= 3) ? 1 : (this.host.gear + 1);
          const hid = this.getEffectiveHeadId();
          if (hid >= 1 && hid <= 3) this.eeprom.headGears[hid] = this.host.gear;
          this.host.gearDispMs = CONST.GEAR_DISP_MS;
          this._triggerFeedback(50, 45, 3100);
          this.log(`待机短按 S2 换档 -> ${this.host.gear} 档（临显 L${this.host.gear} 2s，剩余时间保留）`, 'info');
        } else if (key === 's2' && type === 'long') {
          this.host.workRemS = CONST.WORK_TIME_SEC;
          this.host.gearDispMs = 0;
          this._triggerFeedback(120, 80, 3300);
          this.log('长按 S2：剩余时间重新归 10 分钟计时', 'ok');
        }
        return;
      }

      // 工作态
      if (this.host.state === CONST.ST_WORKING) {
        if (key === 's1' && type === 'short') {
          this._triggerFeedback(80, 50, 2500);
          this._enterState(CONST.ST_STANDBY);
          this.log(`工作中短按 S1 暂停 -> 退回待机（保留剩余 ${Math.ceil(this.host.workRemS / 60)} 分钟）`, 'info');
        } else if (key === 's2' && type === 'short') {
          this.host.gear = (this.host.gear >= 3) ? 1 : (this.host.gear + 1);
          const hid = this.getEffectiveHeadId();
          if (hid >= 1 && hid <= 3) this.eeprom.headGears[hid] = this.host.gear;
          this.host.gearDispMs = CONST.GEAR_DISP_MS;
          this._sendHeadFrame(0x01, hid, this.host.gear);
          this._triggerFeedback(50, 45, 3100);
          this.log(`工作中短按 S2 换档 -> ${this.host.gear} 档（临显 L${this.host.gear} 2s，时间继续累计）`, 'info');
        } else if (key === 's2' && type === 'long') {
          this.host.workRemS = CONST.WORK_TIME_SEC;
          this.host.gearDispMs = 0;
          this._sendHeadFrame(0x01, this.getEffectiveHeadId(), this.host.gear);
          this._triggerFeedback(120, 80, 3300);
          this.log('工作中长按 S2：剩余时间重新归 10 分钟计时', 'ok');
        }
      }
    }

    setHead(headId, locked = true) {
      const prevEff = this.getEffectiveHeadId();
      this.phy.mountedHead = headId;
      this.phy.headLocked = (headId !== CONST.HEAD_NONE) && locked;
      this.phy.injectThermalFault = false;
      this.phy.injectOvpFault = false;
      // 换头后默认重新回到常温
      if (headId !== prevEff) {
        this.phy.headTempC = CONST.AMBIENT_C;
      }
      const newEff = this.getEffectiveHeadId();
      if (newEff === prevEff) return;

      this.log(`护理头变更：${CONST.HEAD_NAMES[newEff]}`, newEff === CONST.HEAD_NONE || newEff === CONST.HEAD_UNKNOWN ? 'warn' : 'ok');

      if (this.host.state === CONST.ST_WORKING) {
        if (!this.isValidHeadLocked()) {
          this.host.fault = (newEff === CONST.HEAD_UNKNOWN) ? CONST.FAULT_HEAD_UNKNOWN : CONST.FAULT_HEAD_UNLOCKED;
          this._enterState(CONST.ST_FAULT);
        } else {
          this._syncGearForHead();
          this.host.workRemS = CONST.WORK_TIME_SEC;
          this._triggerFeedback(60, 60, 2900);
          this._enterState(CONST.ST_STANDBY);
          this.log(`换头安全停机 -> 恢复 ${this.host.gear} 档记忆并待机（严禁自启）`, 'warn');
        }
      } else if (this.host.state === CONST.ST_STANDBY) {
        if (this.isValidHeadLocked()) {
          this._syncGearForHead();
          this.host.workRemS = CONST.WORK_TIME_SEC;
          this._triggerFeedback(50, 50, 2900);
        }
      } else if (this.host.state === CONST.ST_FAULT &&
                 (this.host.fault === CONST.FAULT_HEAD_UNLOCKED || this.host.fault === CONST.FAULT_HEAD_UNKNOWN)) {
        if (this.isValidHeadLocked()) {
          this._syncGearForHead();
          this.host.workRemS = CONST.WORK_TIME_SEC;
          this._enterState(CONST.ST_STANDBY);
          this.log('已重新安装合法护理头 -> 恢复待机态', 'ok');
        }
      }
    }

    setChargingSource(dockedBase, usbPlugged) {
      this.phy.dockedBase = dockedBase;
      this.phy.usbPlugged = usbPlugged;
      const connected = this.isVbusConnected();
      if (connected && this.host.state !== CONST.ST_CHARGING) {
        this._enterState(CONST.ST_CHARGING);
      } else if (!connected && this.host.state === CONST.ST_CHARGING) {
        this.log('已断开充电输入 -> 退出充电并进入低功耗休眠', 'info');
        this._enterState(CONST.ST_SLEEP);
      }
    }

    setSkinContact(onSkin) {
      this.phy.skinContact = !!onSkin;
      if (this.host.state === CONST.ST_WORKING && this.getEffectiveHeadId() === CONST.HEAD_2) {
        this.log(this.phy.skinContact ? '头2 电极贴肤确认 -> 500ms 软启动爬坡输出 EMS' : '头2 电极离肤 -> ≤50ms 立即停波并停升压', this.phy.skinContact ? 'ok' : 'warn');
      }
    }

    setTrueSoc(socPct) {
      const p = Math.max(0, Math.min(100, socPct));
      this.phy.trueSoc = p;
      this.phy.cellMvTrue = pctToOcvMv(p);
      this.host.cellMvFilt = this.phy.cellMvTrue;
      this.host.fwPct = Math.round(p);
      this.host.lowWarn = (this.host.fwPct < 20);
      this.host.lowShutdown = false;
      this.host.lowSec = 0;
      this.log(`手动设定 2S 电池电量：${this.host.fwPct}% (单节 ${Math.round(this.phy.cellMvTrue)} mV)`, 'info');
    }

    eraseEeprom() {
      this.eeprom = { headGears: { 1: 1, 2: 1, 3: 1 }, savedPct: 0xFF, writeCount: 0, activeSlot: '空' };
      this.log('已清空 EEPROM（模拟全新出厂机）', 'warn');
    }

    coldReset() {
      this._stopHeadFw();
      this.host.state = CONST.ST_SLEEP;
      this.host.lvEn = false;
      this.host.chEn = false;
      this.host.fault = CONST.FAULT_NONE;
      this.host.workRemS = CONST.WORK_TIME_SEC;
      this.host.gearDispMs = 0;
      this._bootInit();
      if (this.isVbusConnected()) this._enterState(CONST.ST_CHARGING);
    }

    // 模拟搁置 N 天（静态休眠微安级耗电 + 自放电）
    advanceIdleDays(days) {
      const dropPct = days * 0.072; // 约 30 天掉 2.16%
      this.simMs += days * 86400 * 1000;
      if (!this.infiniteBat) {
        this.phy.trueSoc = Math.max(0, this.phy.trueSoc - dropPct);
        this.phy.cellMvTrue = pctToOcvMv(this.phy.trueSoc);
        this.host.cellMvFilt = this.phy.cellMvTrue;
      }
      this.log(`快进搁置 ${days} 天：真实 SOC=${this.phy.trueSoc.toFixed(1)}% (单节 ${Math.round(this.phy.cellMvTrue)} mV)`, 'info');
    }

    // =========================================================================
    // 仿真主步进引擎（支持 1× ~ 3600× 加速）
    // =========================================================================
    step(realDtMs) {
      if (this.paused) return;
      const clampedDt = Math.min(realDtMs, 100);
      if (this.host.vibeRemMs > 0) this.host.vibeRemMs = Math.max(0, this.host.vibeRemMs - clampedDt);
      if (this.host.beepRemMs > 0) this.host.beepRemMs = Math.max(0, this.host.beepRemMs - clampedDt);

      // 换档 2 秒临显倒计时（高倍速时仍保持可读性，按实时间或加速时间推进）
      if (this.host.gearDispMs > 0) {
        const dtGear = this.realKeyHold ? clampedDt : clampedDt * this.speed;
        this.host.gearDispMs = Math.max(0, this.host.gearDispMs - dtGear);
      }

      const simDt = clampedDt * this.speed;
      // 拆成小步长避免超高倍速跳过状态边界
      const maxChunk = 100;
      let rem = simDt;
      let steps = 0;
      while (rem > 0 && steps < 400) {
        const dt = Math.min(rem, maxChunk);
        this._advanceSim(dt);
        rem -= dt;
        steps++;
      }
      if (rem > 0) {
        // 超高倍速剩余时间做快速 1s 步进
        const wholeSec = Math.floor(rem / 1000);
        for (let i = 0; i < Math.min(wholeSec, 3600); i++) {
          this.simMs += 1000;
          this._tick1s();
        }
      }
    }

    _advanceSim(dtMs) {
      this.simMs += dtMs;

      // 头端 1ms 级 EMS 软启动与呼吸/25Hz 节拍近似推进
      this._stepHeadEms(dtMs);

      this._acc100ms += dtMs;
      while (this._acc100ms >= 100) {
        this._acc100ms -= 100;
        this._tick100ms();
      }

      this._acc200ms += dtMs;
      while (this._acc200ms >= 200) {
        this._acc200ms -= 200;
        this._tick200ms();
      }

      this._acc500ms += dtMs;
      while (this._acc500ms >= 500) {
        this._acc500ms -= 500;
        this._tick500ms();
      }

      this._acc1s += dtMs;
      while (this._acc1s >= 1000) {
        this._acc1s -= 1000;
        this._tick1s();
      }
    }

    _stepHeadEms(dtMs) {
      const hf = this.headFw;
      if (!hf.active || hf.cmdHeadId !== CONST.HEAD_2 || this.host.state !== CONST.ST_WORKING) {
        hf.pwmEmsBoost = 0;
        this.phy.emsHvV = Math.max(0, this.phy.emsHvV - dtMs * 0.2);
        this.phy.emsOutMa = 0;
        this.phy.emsBurstActive = false;
        return;
      }

      // 手动过压注入测试
      if (this.phy.injectOvpFault) {
        this.phy.emsHvV = 118.0;
        hf.emsOvpLatch = true;
        this.phy.emsOutMa = 0;
        this.phy.emsBurstActive = false;
        this.host.fault = CONST.FAULT_COMM_OR_EMS;
        this._enterState(CONST.ST_FAULT);
        return;
      }

      const g = hf.gear;
      if (!this.phy.skinContact) {
        // 方案 A：未贴肤禁止升高压，立即停波
        hf.emsRampMs = 0;
        hf.emsBreathMs = 0;
        hf.emsBurstMs = 0;
        hf.emsLastGear = 0;
        hf.pwmEmsBoost = 0;
        this.phy.emsHvV = Math.max(0, this.phy.emsHvV - dtMs * 0.15);
        this.phy.emsOutMa = 0;
        this.phy.emsBurstActive = false;
        return;
      }

      // 贴肤状态：闭环稳压 VCC-H
      const tgtHv = CONST.EMS_TARGET_HV[g] || 30.0;
      this.phy.emsHvV += (tgtHv - this.phy.emsHvV) * Math.min(1, dtMs / 80);
      hf.pwmEmsBoost = Math.round(180 + g * 110);

      // 升档重启 500ms 软启动爬坡
      if (g > hf.emsLastGear) hf.emsRampMs = 0;
      hf.emsLastGear = g;

      // 呼吸节拍：2000ms 输出 + 500ms 放松
      hf.emsBreathMs = (hf.emsBreathMs + dtMs) % CONST.EMS_BREATH_PERIOD_MS;
      if (hf.emsBreathMs >= CONST.EMS_BREATH_ON_MS) {
        this.phy.emsOutMa = 0;
        this.phy.emsBurstActive = false;
        return;
      }

      // 500ms 软启动爬坡
      hf.emsRampMs = Math.min(CONST.EMS_RAMP_MS, hf.emsRampMs + dtMs);
      const rampRatio = hf.emsRampMs / CONST.EMS_RAMP_MS;

      // 25Hz 调制：20ms 导通 / 20ms 休止
      hf.emsBurstMs = (hf.emsBurstMs + dtMs) % CONST.EMS_BURST_PERIOD_MS;
      if (hf.emsBurstMs < CONST.EMS_BURST_ON_MS) {
        this.phy.emsOutMa = (CONST.EMS_TARGET_MA[g] || 0.8) * rampRatio;
        this.phy.emsBurstActive = true;
      } else {
        this.phy.emsOutMa = 0;
        this.phy.emsBurstActive = false;
      }
    }

    _tick100ms() {
      const hf = this.headFw;
      // 1. LED 选通与调光输出更新（对齐 app_head.c）
      if (hf.active && this.host.state === CONST.ST_WORKING) {
        const duty = CONST.LED_DUTY_G[hf.gear] || 550;
        if (hf.cmdHeadId === CONST.HEAD_1) {
          hf.led415En = false; hf.led630En = true;
          hf.pwmLedRb = duty; hf.pwmLed850 = duty;
        } else if (hf.cmdHeadId === CONST.HEAD_2) {
          // 头2 红光随 1/2/3 档同步可调
          hf.led415En = false; hf.led630En = true;
          hf.pwmLedRb = duty; hf.pwmLed850 = 0;
        } else if (hf.cmdHeadId === CONST.HEAD_3) {
          hf.led630En = false; hf.led415En = true;
          hf.pwmLedRb = duty; hf.pwmLed850 = 0;
        }
      } else {
        hf.led630En = false; hf.led415En = false;
        hf.pwmLedRb = 0; hf.pwmLed850 = 0;
      }

      // 2. 头1 恒温 42℃ / 头3 恒温 15℃ 热力学物理 + PI 闭环模拟（对齐 svc_thermal.c）
      let t = this.phy.headTempC;
      const amb = CONST.AMBIENT_C;
      if (hf.active && this.host.state === CONST.ST_WORKING && hf.cmdHeadId === CONST.HEAD_1) {
        if (this.phy.injectThermalFault) {
          t += 0.9; // 模拟加热管失控快速升温至 ≥46℃
        } else if (t >= CONST.HEAT_SOFT_STOP_C) {
          hf.pwmThermal = 0;
          hf.pidInteg = 0;
          t -= (t - amb) * 0.015;
        } else {
          const err = CONST.HEAT_TARGET_C - t;
          hf.pidInteg = Math.max(-100, Math.min(400, hf.pidInteg + err * 10));
          hf.pwmThermal = Math.max(0, Math.min(850, Math.round(err * 120 + hf.pidInteg)));
          t += (hf.pwmThermal / 850) * 0.42 - (t - amb) * 0.012;
        }
        if (t >= CONST.HEAT_OVER_TEMP_C) {
          hf.pwmThermal = 0;
          this.host.fault = CONST.FAULT_OVER_TEMP;
          this._enterState(CONST.ST_FAULT);
        }
      } else if (hf.active && this.host.state === CONST.ST_WORKING && hf.cmdHeadId === CONST.HEAD_3) {
        if (this.phy.injectThermalFault) {
          t -= 0.7; // 模拟制冷失控快速降温至 ≤5℃
        } else if (t <= CONST.COOL_SOFT_STOP_C) {
          hf.pwmThermal = 0;
          hf.pidInteg = 0;
          t += (amb - t) * 0.018;
        } else {
          const err = t - CONST.COOL_TARGET_C;
          hf.pidInteg = Math.max(-100, Math.min(400, hf.pidInteg + err * 10));
          hf.pwmThermal = Math.max(0, Math.min(900, Math.round(err * 120 + hf.pidInteg)));
          t -= (hf.pwmThermal / 900) * 0.36 - (amb - t) * 0.014;
        }
        if (t <= CONST.COOL_LOW_TEMP_C) {
          hf.pwmThermal = 0;
          this.host.fault = CONST.FAULT_LOW_TEMP;
          this._enterState(CONST.ST_FAULT);
        }
      } else {
        hf.pwmThermal = 0;
        hf.pidInteg = 0;
        // 停止输出后自然回归室温
        t += (amb - t) * 0.025;
      }
      this.phy.headTempC = t;
    }

    _tick200ms() {
      this.host.blinkPhase ^= 1;
      this.host.chgAnimStep = (this.host.chgAnimStep + 1) % 60; // 连续步进供分级跑马取模
      if (this.host.state === CONST.ST_WORKING) {
        if (this.isValidHeadLocked()) {
          this._sendHeadFrame(0x01, this.getEffectiveHeadId(), this.host.gear);
        } else {
          this.host.fault = CONST.FAULT_HEAD_UNLOCKED;
          this._enterState(CONST.ST_FAULT);
        }
      }
    }

    _tick500ms() {
      // 估算当前真实负载电流
      let ma = 0;
      if (this.host.state === CONST.ST_CHARGING && this.host.chEn && !this.host.chgFull) {
        ma = (this.phy.trueSoc < 80) ? -1100 : -350; // 5V 升压充 2S 电流（负值表示充入）
      } else if (this.host.state === CONST.ST_WORKING) {
        const hid = this.getEffectiveHeadId();
        const g = this.host.gear;
        if (hid === CONST.HEAD_3) ma = 1200 + g * 150;
        else if (hid === CONST.HEAD_1) ma = 600 + g * 150;
        else if (hid === CONST.HEAD_2) ma = 400 + g * 80;
        else ma = 200;
      } else if (this.host.state !== CONST.ST_SLEEP) {
        ma = 25;
      }
      this.phy.loadMa = ma;

      // 更新真实电池端电压（OCV - 内阻压降）
      const ocv = pctToOcvMv(this.phy.trueSoc);
      const rIntOhm = 0.060; // 2S1P 21700 5000mAh 单节等效内阻
      this.phy.cellMvTrue = Math.max(2800, Math.min(4220, ocv - ma * rIntOhm));

      // 主机 1/8 IIR 滤波
      if (this.host.settleS <= 0) {
        if (!this.host.filterReady) {
          this.host.cellMvFilt = this.phy.cellMvTrue;
          this.host.filterReady = true;
        } else {
          this.host.cellMvFilt = (this.host.cellMvFilt * 7 + this.phy.cellMvTrue) / 8;
        }
      }
    }

    _tick1s() {
      if (this.host.cooldownS > 0) this.host.cooldownS--;
      if (this.host.settleS > 0) this.host.settleS--;

      // 物理电芯真实 SOC 充放电推进（4600mAh 可用 = 16560000 mA*s）
      if (!this.infiniteBat && this.phy.loadMa !== 0) {
        const dSoc = -(this.phy.loadMa / 165600.0);
        this.phy.trueSoc = Math.max(0, Math.min(100, this.phy.trueSoc + dSoc));
      }

      // 充电态逻辑
      if (this.host.state === CONST.ST_CHARGING && this.host.chEn) {
        if (this.host.chgDispSec > 0) this.host.chgDispSec--;
        if (++this.host.chgTotalS >= CONST.CHARGE_MAX_SEC) {
          this.host.fault = CONST.FAULT_CHARGE_ERR;
          this._enterState(CONST.ST_FAULT);
          return;
        }
        // IP2342-2S LED1 连续 5s 判满（当真实 SOC >= 99.8% 且单节 >= 4.0V）
        if (this.phy.trueSoc >= 99.8 && this.host.cellMvFilt >= CONST.CELL_CHG_FULL_MIN_MV) {
          if (++this.host.fullDebS >= 5) {
            if (!this.host.chgFull) {
              this.host.chgFull = true;
              this.host.fwPct = 100;
              this.host.chgDispSec = 8; // 充满瞬间亮屏 8 秒提示 FL
              this.log('IP2342-2S 连续 5s 满充确认 -> 亮屏 8s 显示 FL (100%)', 'ok');
            }
            return;
          }
        } else {
          this.host.fullDebS = 0;
        }
        // 两段式 CC/CV 递增（未满前封顶 99%）
        if (this.host.fwPct < 99) {
          const stepS = (this.host.fwPct < CONST.CHG_CV_START_PCT)
            ? CONST.CHG_CC_SEC_PER_PCT : CONST.CHG_CV_SEC_PER_PCT;
          if (++this.host.chgStepS >= stepS) {
            this.host.chgStepS = 0;
            this.host.fwPct++;
          }
        }
        return;
      }

      // 工作态：10 分钟倒计时 + 电量积分 + 跨多格建基追赶
      if (this.host.state === CONST.ST_WORKING) {
        if (this.host.workRemS > 0) this.host.workRemS--;
        if (this.host.workRemS === 0) {
          this._triggerFeedback(300, 220, 3200);
          this.log('10 分钟护理定时完成！自动停止输出并重归 10 分钟待机', 'ok');
          this.host.workRemS = CONST.WORK_TIME_SEC;
          this._enterState(CONST.ST_STANDBY);
          return;
        }
        if (!this.infiniteBat && this.phy.loadMa > 0 && this.host.fwPct > 1) {
          this.host.workMas += this.phy.loadMa;
          while (this.host.workMas >= CONST.BATT_MAS_PER_PCT && this.host.fwPct > 1) {
            this.host.workMas -= CONST.BATT_MAS_PER_PCT;
            this.host.fwPct--;
            if (this.host.rebaseTarget <= 100 && this.host.rebaseTarget > 1) this.host.rebaseTarget--;
          }
          if (this.host.rebaseTarget <= 100) {
            if (this.host.fwPct <= this.host.rebaseTarget) {
              this.host.rebaseTarget = 0xFF;
              this.host.rebaseStepS = 0;
            } else if (++this.host.rebaseStepS >= 60) {
              this.host.rebaseStepS = 0;
              this.host.fwPct = this._limitOneBar(this.host.rebaseTarget);
              if (this.host.fwPct <= this.host.rebaseTarget) this.host.rebaseTarget = 0xFF;
            }
          }
        }
      } else if (this.host.state === CONST.ST_STANDBY) {
        if (++this.host.idleS >= CONST.STANDBY_TIMEOUT_SEC) {
          this.log('待机 60 秒无操作 -> 自动省电关机休眠', 'info');
          this._enterState(CONST.ST_SLEEP);
          return;
        }
      } else if (this.host.state === CONST.ST_FAULT) {
        const lim = (this.host.fault === CONST.FAULT_LOW_BATTERY) ? 3 : CONST.FAULT_TIMEOUT_SEC;
        if (++this.host.idleS >= lim) {
          this.log('告警超时 -> 自动关机休眠', 'info');
          this._enterState(CONST.ST_SLEEP);
          return;
        }
      }

      // 低压双阶段保护（对齐 MK120：8s 压入 <=9% 红灯预警，15s 关机）
      if (this.host.state !== CONST.ST_SLEEP && !this.infiniteBat) {
        if (this.host.settleS === 0 && this.host.cellMvFilt <= CONST.CELL_SHUTDOWN_MV) {
          this.host.lowSec++;
          if (this.host.lowSec >= 8) {
            this.host.lowWarn = true;
            if (this.host.fwPct > 9) this.host.fwPct = 9;
          }
          if (this.host.lowSec >= 15) {
            this.host.fwPct = 0;
            this.host.fault = CONST.FAULT_LOW_BATTERY;
            this._enterState(CONST.ST_FAULT);
          }
        } else {
          this.host.lowSec = 0;
          this.host.lowWarn = (this.host.fwPct < 20 || this.host.cellMvFilt <= CONST.CELL_LOW_WARN_MV);
        }
      }
    }

    // 计算当前屏幕应渲染的显示快照（供 led_screen.js 1:1 绘制）
    getDisplaySnapshot() {
      const st = this.host.state;
      const blink = this.host.blinkPhase === 1;
      const snap = {
        on: st !== CONST.ST_SLEEP,
        text: '  ',            // 2 位数码管字符
        icon3A_M: false,       // 3A: 字母 M（头插上常亮，异常闪烁）
        icon3B_M1: false,      // 3B: ① 模式1
        icon3C_M2: false,      // 3C: ② 模式2
        icon3D_M3: false,      // 3D: ③ 模式3
        bar4A_G: false,        // 4A 顶格(第4格)绿
        bar4B_G: false,        // 4B 第3格绿
        bar4C_G: false,        // 4C 第2格绿
        bar4D_R: false,        // 4D 底格(第1格：正常/充电绿，低电/故障红)
        barLowRed: false,      // true=底格显示红色(低电/故障), false=全绿
        pageTag: 'OFF'
      };
      if (st === CONST.ST_SLEEP) return snap;

      if (st === CONST.ST_CHARGING) {
        snap.pageTag = this.host.chgFull ? 'FULL' : 'CHARGING';
        snap.text = '  '; // 极简充电风格：数码管熄灭，充电全程跑马，充满三格全绿常亮
        if (this.host.chgFull) {
          snap.bar4A_G = snap.bar4B_G = snap.bar4C_G = true; // 满电 4A+4B+4C 全绿常亮，4D 灭
        } else {
          // 关机充电 3 格分级跑马（全部绿色，4D 灭，永不全灭）：
          // <70%: 1(4C) -> 2(4C+4B) -> 3(全亮) 循环（1格常亮，2-3跑马）
          // 70~99%: 2(4C+4B) -> 3(全亮) 循环（1-2格常亮，第3格跑马）
          const p = this.host.fwPct;
          const base = (p >= 70) ? 2 : 1;
          const span = 4 - base; // base=1 -> 3步(1,2,3); base=2 -> 2步(2,3)，均整除30步无跳变
          const shown = base + (Math.floor(this.host.chgAnimStep / 2) % span);
          snap.bar4C_G = shown >= 1; // 底格 L3 (4C 绿)
          snap.bar4B_G = shown >= 2; // 中格 L2 (4B 绿)
          snap.bar4A_G = shown >= 3; // 顶格 L1 (4A 绿)
        }
        return snap;
      }

      if (st === CONST.ST_FAULT) {
        snap.pageTag = 'FAULT';
        if (blink) {
          snap.icon3A_M = true;
          snap.bar4D_R = true;
          snap.barLowRed = true;
          snap.text = (this.host.fault === CONST.FAULT_LOW_BATTERY)
            ? 'Lo'
            : ('E' + String(this.host.fault));
        }
        return snap;
      }

      if (st === CONST.ST_FACTORY) {
        snap.pageTag = 'FACTORY';
        snap.text = '88';
        snap.icon3A_M = snap.icon3B_M1 = snap.icon3C_M2 = snap.icon3D_M3 = true;
        snap.bar4A_G = snap.bar4B_G = snap.bar4C_G = snap.bar4D_R = true;
        return snap;
      }

      // STANDBY 或 WORKING（开机态静态常显绿色格数，绝不跑马）
      snap.pageTag = (st === CONST.ST_WORKING) ? 'WORKING' : 'STANDBY';
      if (this.isValidHeadLocked()) {
        const hid = this.getEffectiveHeadId();
        snap.icon3A_M = true;
        if (hid === CONST.HEAD_1) snap.icon3B_M1 = true;
        else if (hid === CONST.HEAD_2) snap.icon3C_M2 = true;
        else if (hid === CONST.HEAD_3) snap.icon3D_M3 = true;
      } else if (blink) {
        snap.icon3A_M = true;
      }

      // 竖立 3 格电池：满电 4A+4B+4C 全绿，没电/低电(<20%) 仅 4D 底格红灯常亮（其余全灭）
      if (this.host.lowWarn) {
        snap.bar4D_R = true;              // 没电/低电：仅 4D 红灯常亮，4A/4B/4C 全灭
      } else {
        const p = this.host.fwPct;
        snap.bar4C_G = true;              // 第 1 格（底格 4C 绿）
        if (p >= 45) snap.bar4B_G = true; // 第 2 格（中格 4B 绿）
        if (p >= 75) snap.bar4A_G = true; // 第 3 格（顶格 4A 绿）
      }

      // 数码管：换档 2 秒临显 L1/L2/L3，否则显示剩余时间（>60s 显分钟，<60s 切秒）
      if (this.host.gearDispMs > 0) {
        snap.text = 'L' + String(this.host.gear);
        snap.pageTag += ' · GEAR';
      } else {
        const num = (this.host.workRemS < 60)
          ? this.host.workRemS
          : Math.ceil(this.host.workRemS / 60);
        if (st === CONST.ST_STANDBY && !blink) {
          snap.text = '  '; // 待机慢闪区分未输出
        } else {
          snap.text = String(num).padStart(2, '0');
        }
      }
      return snap;
    }
  }

  global.B01_SIM = global.B01_SIM || {};
  global.B01_SIM.CONST = CONST;
  global.B01_SIM.FirmwareSim = B01FirmwareSim;
})(window);
