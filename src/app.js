(function (global) {
  'use strict';

  const C = global.B01_SIM.CONST;
  const FirmwareSim = global.B01_SIM.FirmwareSim;
  const LedScreenRenderer = global.B01_SIM.LedScreenRenderer;
  const Scene3D = global.B01_SIM.Scene3D;

  function fmtClock(ms, withTenths) {
    const totalS = Math.floor(ms / 1000);
    const d = Math.floor(totalS / 86400);
    const h = Math.floor((totalS % 86400) / 3600);
    const m = Math.floor((totalS % 3600) / 60);
    const s = totalS % 60;
    const hms = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    const base = d > 0 ? `${d}d ${hms}` : hms;
    return withTenths ? `${base}.${Math.floor((ms % 1000) / 100)}` : base;
  }

  function initApp() {
    if (typeof THREE === 'undefined') {
      document.getElementById('hud-hint').textContent = 'Three.js 加载失败，请确认 src/three.min.js 存在。';
      return;
    }

    const logEl = document.getElementById('event-log');
    function appendLog(simMs, msg, level) {
      const div = document.createElement('div');
      div.className = 'log-item' + (level === 'warn' ? ' log-warn' : level === 'err' ? ' log-err' : level === 'ok' ? ' log-ok' : '');
      div.innerHTML = `<span class="log-time">[${fmtClock(simMs, false)}]</span>${msg}`;
      logEl.prepend(div);
      while (logEl.children.length > 80) logEl.removeChild(logEl.lastChild);
    }

    const fw = new FirmwareSim(appendLog);
    const ledScreen = new LedScreenRenderer(document.getElementById('led-mirror'));

    // 按键长按管理器（S1: 1.5s 开关机 / 短按启停；S2: 1.5s 重归10分钟 / 短按换档；combo: 3s 产测）
    const activeHolds = new Map();
    const holdInd = document.getElementById('hold-indicator');
    const holdLbl = document.getElementById('hold-label');
    const holdFill = document.getElementById('hold-fill');

    function nowKeyClock() {
      return fw.realKeyHold ? performance.now() : fw.simMs;
    }

    function pressKey(keyName) {
      if (activeHolds.has(keyName)) return;
      const threshold = (keyName === 'combo') ? 3000 : 1500;
      activeHolds.set(keyName, { startMs: nowKeyClock(), longSent: false, thresholdMs: threshold });
    }

    function releaseKey(keyName) {
      const rec = activeHolds.get(keyName);
      if (!rec) return;
      activeHolds.delete(keyName);
      if (!rec.longSent && keyName !== 'combo') {
        fw.handleKeyEvent(keyName, 'short');
      }
    }

    function tickKeyHolds() {
      const now = nowKeyClock();
      let showProg = null;

      if (activeHolds.has('s1') && activeHolds.has('s2')) {
        const start = Math.max(activeHolds.get('s1').startMs, activeHolds.get('s2').startMs);
        const el = now - start;
        activeHolds.get('s1').longSent = true;
        activeHolds.get('s2').longSent = true;
        if (!activeHolds.has('_combo_done')) {
          showProg = { label: 'S1 + S2 产测组合键 (3s)...', pct: Math.min(100, (el / 3000) * 100) };
          if (el >= 3000) {
            activeHolds.set('_combo_done', { startMs: now, longSent: true, thresholdMs: 0 });
            fw.handleKeyEvent('combo', 'long');
          }
        }
      } else {
        activeHolds.delete('_combo_done');
        for (const [k, rec] of activeHolds.entries()) {
          if (rec.longSent || rec.thresholdMs <= 0) continue;
          const el = now - rec.startMs;
          if (el >= 160) {
            const labelMap = {
              s1: fw.host.state === C.ST_SLEEP ? '按住 S1 开机 (1.5s)...' : '按住 S1 关机 (1.5s)...',
              s2: '按住 S2 重归 10 分钟计时 (1.5s)...',
              combo: '按住 S1+S2 进/出产测 (3s)...'
            };
            showProg = { label: labelMap[k] || `按住 ${k}...`, pct: Math.min(100, (el / rec.thresholdMs) * 100) };
          }
          if (el >= rec.thresholdMs) {
            rec.longSent = true;
            fw.handleKeyEvent(k, 'long');
          }
        }
      }

      if (showProg) {
        holdInd.classList.remove('hidden');
        holdLbl.textContent = showProg.label;
        holdFill.style.width = `${showProg.pct.toFixed(0)}%`;
      } else {
        holdInd.classList.add('hidden');
      }
    }

    const scene3d = new Scene3D(
      document.getElementById('three-canvas'),
      ledScreen.canvas,
      {
        onKeyDown: (k) => pressKey(k),
        onKeyUp: (k) => releaseKey(k),
        onSwapHead: (headId) => {
          fw.setHead(headId, true);
          syncHeadButtons();
        },
        onDetachHead: () => {
          fw.setHead(C.HEAD_NONE, false);
          syncHeadButtons();
        },
        onToggleDock: () => toggleDock()
      }
    );

    window.addEventListener('resize', () => scene3d.resize());

    // 绑定右上角快捷按键 & 手机端 S1/S2 触控按键（均支持长短按）
    document.querySelectorAll('.qbtn[data-key], .mbtn[data-mkey]').forEach(btn => {
      const key = btn.dataset.key || btn.dataset.mkey;
      const down = (e) => {
        e.preventDefault();
        btn.classList.add('pressed');
        scene3d.setButtonVisualPressed(key, true);
        pressKey(key);
      };
      const up = () => {
        if (!btn.classList.contains('pressed')) return;
        btn.classList.remove('pressed');
        scene3d.setButtonVisualPressed(key, false);
        releaseKey(key);
      };
      btn.addEventListener('pointerdown', down);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });

    // 产测 3s 组合键快捷按钮（桌面 + 手机端共用）
    ['btn-quick-factory', 'm-btn-factory'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.classList.add('pressed');
        pressKey('combo');
      });
      const up = () => {
        if (!el.classList.contains('pressed')) return;
        el.classList.remove('pressed');
        releaseKey('combo');
      };
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });

    // 视角切换（桌面 + 手机端同步激活态）
    function setCamView(camName) {
      document.querySelectorAll('.bar-btn[data-cam]').forEach(b => b.classList.toggle('active', b.dataset.cam === camName));
      document.querySelectorAll('.mbtn[data-mcam]').forEach(b => b.classList.toggle('active', b.dataset.mcam === camName));
      scene3d.setCameraPreset(camName);
    }
    document.querySelectorAll('.bar-btn[data-cam]').forEach(btn => {
      btn.addEventListener('click', () => setCamView(btn.dataset.cam));
    });
    document.querySelectorAll('.mbtn[data-mcam]').forEach(btn => {
      btn.addEventListener('click', () => setCamView(btn.dataset.mcam));
    });

    // 立式充电底座插拔切换（支持桌面按钮、手机按钮和直接点击 3D 底座）
    const btnDock = document.getElementById('btn-toggle-dock');
    const mBtnDock = document.getElementById('m-btn-dock');
    function toggleDock() {
      const next = !fw.phy.dockedBase;
      fw.setChargingSource(next, false);
      btnDock.classList.toggle('active', fw.phy.dockedBase);
      btnDock.textContent = fw.phy.dockedBase ? '从底座取出' : '放上底座充电';
      if (mBtnDock) {
        mBtnDock.classList.toggle('active', fw.phy.dockedBase);
        mBtnDock.textContent = fw.phy.dockedBase ? '取出底座' : '放上底座';
      }
    }
    btnDock.addEventListener('click', toggleDock);
    if (mBtnDock) mBtnDock.addEventListener('click', toggleDock);

    // X-Ray 透视外壳（桌面 + 手机）
    const btnXray = document.getElementById('btn-toggle-xray');
    const mBtnXray = document.getElementById('m-btn-xray');
    function toggleXray() {
      scene3d.setXray(!scene3d.xray);
      btnXray.classList.toggle('active', scene3d.xray);
      if (mBtnXray) mBtnXray.classList.toggle('active', scene3d.xray);
    }
    btnXray.addEventListener('click', toggleXray);
    if (mBtnXray) mBtnXray.addEventListener('click', toggleXray);

    // 网页蜂鸣音开关（桌面 + 手机）
    const btnAudio = document.getElementById('btn-toggle-audio');
    const mBtnAudio = document.getElementById('m-btn-audio');
    function toggleAudio() {
      fw.audio.enabled = !fw.audio.enabled;
      btnAudio.classList.toggle('active', fw.audio.enabled);
      btnAudio.textContent = fw.audio.enabled ? '蜂鸣音: 开' : '蜂鸣音: 关';
      if (mBtnAudio) {
        mBtnAudio.classList.toggle('active', fw.audio.enabled);
        mBtnAudio.textContent = fw.audio.enabled ? '蜂鸣音' : '静音';
      }
    }
    btnAudio.addEventListener('click', toggleAudio);
    if (mBtnAudio) mBtnAudio.addEventListener('click', toggleAudio);

    // 收起/展开右侧工程面板（自动适配桌面侧栏与手机底部抽屉）
    const btnPanel = document.getElementById('btn-toggle-panel');
    const sidePanel = document.getElementById('side-panel');
    const mBtnExpand = document.getElementById('m-btn-expand');
    const mBtnCollapse = document.getElementById('m-btn-collapse');
    function isMobileView() { return window.innerWidth <= 900; }
    function setPanelOpen(open) {
      sidePanel.classList.toggle('collapsed', !open);
      document.body.classList.toggle('mobile-panel-open', isMobileView() && open);
      btnPanel.textContent = open ? '收起面板' : '展开面板';
      setTimeout(() => scene3d.resize(), 220);
    }
    btnPanel.addEventListener('click', () => setPanelOpen(sidePanel.classList.contains('collapsed')));
    if (mBtnExpand) mBtnExpand.addEventListener('click', () => setPanelOpen(true));
    if (mBtnCollapse) mBtnCollapse.addEventListener('click', () => setPanelOpen(false));

    // 手机端初始默认收起工程面板、展示 4×4 大按钮区并切换触控提示文案
    if (isMobileView()) {
      setPanelOpen(false);
      document.getElementById('hud-hint').textContent = '单指旋转 · 双指缩放/平移 · 长按 S1 1.5s 开机';
    }

    // 护理头按钮组（桌面面板 + 手机 4×4 触控区同步）
    function syncHeadButtons() {
      const eff = fw.getEffectiveHeadId();
      document.querySelectorAll('.head-btn-grid .btn[data-head]').forEach(b => {
        b.classList.toggle('active', Number(b.dataset.head) === eff);
      });
      document.querySelectorAll('.mbtn[data-mhead]').forEach(b => {
        b.classList.toggle('active', Number(b.dataset.mhead) === eff);
      });
    }
    document.querySelectorAll('.head-btn-grid .btn[data-head], .mbtn[data-mhead]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hid = Number(btn.dataset.head || btn.dataset.mhead);
        fw.setHead(hid, true);
        syncHeadButtons();
      });
    });
    function triggerUnlockHead() {
      if (fw.phy.headLocked && fw.phy.mountedHead !== C.HEAD_NONE) {
        fw.setHead(fw.phy.mountedHead, false);
      } else {
        fw.setHead(C.HEAD_NONE, false);
      }
      syncHeadButtons();
    }
    document.getElementById('btn-head-unlock').addEventListener('click', triggerUnlockHead);
    const mBtnUnlock = document.getElementById('m-btn-unlock');
    if (mBtnUnlock) mBtnUnlock.addEventListener('click', triggerUnlockHead);
    document.getElementById('btn-head-unknown').addEventListener('click', () => {
      fw.setHead(C.HEAD_UNKNOWN, true);
      syncHeadButtons();
    });

    // 贴肤检测开关（右上角 + 面板 + 手机端联动）
    const btnQuickSkin = document.getElementById('btn-quick-skin');
    const btnPanelSkin = document.getElementById('btn-panel-skin');
    const mBtnSkin = document.getElementById('m-btn-skin');
    function toggleSkin() {
      fw.setSkinContact(!fw.phy.skinContact);
      const on = fw.phy.skinContact;
      btnQuickSkin.textContent = on ? '贴肤: 已贴' : '贴肤: 离肤';
      btnQuickSkin.classList.toggle('pressed', on);
      btnPanelSkin.textContent = on ? '头2 贴肤检测: 已贴肤' : '头2 贴肤检测: 离肤';
      btnPanelSkin.classList.toggle('primary', on);
      if (mBtnSkin) {
        mBtnSkin.textContent = on ? '贴肤: 已贴' : '贴肤: 离肤';
        mBtnSkin.classList.toggle('active', on);
      }
    }
    btnQuickSkin.addEventListener('click', toggleSkin);
    btnPanelSkin.addEventListener('click', toggleSkin);
    if (mBtnSkin) mBtnSkin.addEventListener('click', toggleSkin);

    // 故障注入（头1过温E3 / 头3防冻E4 / 头2 EMS过压E5）
    document.getElementById('btn-inject-fault').addEventListener('click', () => {
      const hid = fw.getEffectiveHeadId();
      if (fw.host.state !== C.ST_WORKING) {
        appendLog(fw.simMs, '请先进入工作态后再测试温控/EMS 异常注入', 'warn');
        return;
      }
      if (hid === C.HEAD_2) {
        fw.phy.injectOvpFault = true;
        appendLog(fw.simMs, '已注入头2 EMS 高压过压异常 (VCC-H > 114V -> 触发 E5)', 'err');
      } else if (hid === C.HEAD_1 || hid === C.HEAD_3) {
        fw.phy.injectThermalFault = true;
        appendLog(fw.simMs, hid === C.HEAD_1 ? '已注入头1 加热失控 (升温至 ≥46℃ 触发 E3)' : '已注入头3 制冷失控 (降温至 ≤5℃ 触发 E4)', 'err');
      }
    });

    // 虚拟时间引擎控制
    const btnPlayPause = document.getElementById('btn-play-pause');
    btnPlayPause.addEventListener('click', () => {
      fw.paused = !fw.paused;
      btnPlayPause.textContent = fw.paused ? '继续' : '暂停';
    });
    document.getElementById('btn-step-1s').addEventListener('click', () => fw._advanceSim(1000));
    document.getElementById('btn-step-60s').addEventListener('click', () => {
      for (let i = 0; i < 60; i++) fw._advanceSim(1000);
    });
    document.getElementById('btn-step-10m').addEventListener('click', () => {
      for (let i = 0; i < 600; i++) fw._advanceSim(1000);
    });
    document.getElementById('btn-step-30d').addEventListener('click', () => fw.advanceIdleDays(30));

    document.querySelectorAll('.spd-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.spd-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        fw.speed = Number(btn.dataset.speed);
        document.getElementById('hud-speed').textContent = `${fw.speed}×`;
      });
    });

    document.getElementById('chk-real-key-hold').addEventListener('change', (e) => {
      fw.realKeyHold = e.target.checked;
    });

    // 电池 SOC 调节
    const socSlider = document.getElementById('bat-soc-slider');
    const socVal = document.getElementById('bat-soc-val');
    socSlider.addEventListener('input', () => { socVal.textContent = `${socSlider.value}%`; });
    document.getElementById('btn-apply-soc').addEventListener('click', () => {
      fw.setTrueSoc(Number(socSlider.value));
    });
    const btnInfBat = document.getElementById('btn-infinite-bat');
    btnInfBat.addEventListener('click', () => {
      fw.infiniteBat = !fw.infiniteBat;
      btnInfBat.classList.toggle('primary', fw.infiniteBat);
      btnInfBat.textContent = fw.infiniteBat ? '无限电量: 开' : '无限电量';
    });

    document.getElementById('btn-cold-reset').addEventListener('click', () => fw.coldReset());
    document.getElementById('btn-erase-nvm').addEventListener('click', () => fw.eraseEeprom());
    document.getElementById('btn-clear-log').addEventListener('click', () => { logEl.innerHTML = ''; });

    // 主渲染与遥测刷新循环
    let lastTs = performance.now();
    function loop(now) {
      const dtMs = Math.min(100, now - lastTs);
      lastTs = now;

      tickKeyHolds();
      fw.step(dtMs);

      const snap = fw.getDisplaySnapshot();
      ledScreen.render(snap);
      scene3d.render(fw, dtMs / 1000);

      // 刷新 HUD & 右侧面板数值
      document.getElementById('hud-state').textContent = C.STATE_NAMES[fw.host.state] || '';
      document.getElementById('hud-clock').textContent = fmtClock(fw.simMs, false);
      document.getElementById('panel-sim-time').textContent = fmtClock(fw.simMs, true);
      document.getElementById('hud-bat').textContent = `BAT ${fw.host.fwPct}%`;
      document.getElementById('hud-head').textContent = C.HEAD_NAMES[fw.getEffectiveHeadId()] || '';
      document.getElementById('hud-page').textContent = snap.pageTag;

      const dot = document.getElementById('hud-led-dot');
      if (fw.host.state === C.ST_WORKING) dot.style.background = '#4ade80';
      else if (fw.host.state === C.ST_FAULT) dot.style.background = '#ef4444';
      else if (fw.host.state === C.ST_CHARGING) dot.style.background = '#38bdf8';
      else if (fw.host.state === C.ST_STANDBY) dot.style.background = '#facc15';
      else dot.style.background = '#475569';

      document.getElementById('panel-head-lock').textContent = fw.isValidHeadLocked()
        ? '已锁紧' : (fw.getEffectiveHeadId() === C.HEAD_UNKNOWN ? '未知头' : '未锁紧');
      document.getElementById('val-proto-hex').textContent = fw.headFw.lastFrameHex;

      // 护理头 PWM / 温度 / EMS 遥测
      const hf = fw.headFw;
      const p630 = hf.led630En ? Math.round(hf.pwmLedRb / 10) : 0;
      const p850 = Math.round(hf.pwmLed850 / 10);
      const p415 = hf.led415En ? Math.round(hf.pwmLedRb / 10) : 0;
      const pThm = Math.round(hf.pwmThermal / 10);
      const pEms = Math.min(100, Math.round((fw.phy.emsOutMa / 2.5) * 100));

      document.getElementById('pwm-bar-630').style.width = `${p630}%`;
      document.getElementById('pwm-txt-630').textContent = `${p630}%`;
      document.getElementById('pwm-bar-850').style.width = `${p850}%`;
      document.getElementById('pwm-txt-850').textContent = `${p850}%`;
      document.getElementById('pwm-bar-415').style.width = `${p415}%`;
      document.getElementById('pwm-txt-415').textContent = `${p415}%`;
      document.getElementById('pwm-bar-thm').style.width = `${pThm}%`;
      document.getElementById('pwm-txt-thm').textContent = `${pThm}% · ${fw.phy.headTempC.toFixed(1)}℃`;
      document.getElementById('val-head-temp').textContent = `${fw.phy.headTempC.toFixed(1)} ℃`;
      document.getElementById('pwm-bar-ems').style.width = `${pEms}%`;
      document.getElementById('pwm-txt-ems').textContent = `${fw.phy.emsOutMa.toFixed(2)} mA · ${fw.phy.emsHvV.toFixed(0)}V`;

      // 电源与 EEPROM 面板
      document.getElementById('panel-chg-stage').textContent = fw.host.state === C.ST_CHARGING
        ? (fw.host.chgFull ? '已充满 (FL)' : (fw.host.fwPct < 80 ? '恒流 CC' : '恒压 CV'))
        : (fw.isVbusConnected() ? '已接电' : '未接电');
      document.getElementById('val-fw-pct').textContent = `${fw.host.fwPct}%`;
      document.getElementById('val-true-soc').textContent = `${fw.phy.trueSoc.toFixed(1)}%`;
      document.getElementById('val-vbat').textContent = `${(fw.phy.cellMvTrue * 2 / 1000).toFixed(2)} V`;
      document.getElementById('val-vcell').textContent = `${Math.round(fw.host.cellMvFilt)} mV`;
      document.getElementById('val-current').textContent = `${fw.phy.loadMa} mA`;
      document.getElementById('val-gates').textContent = `${fw.host.lvEn ? '开' : '关'} / ${fw.host.chEn ? '开' : '关'}`;

      document.getElementById('val-nvm-slot').textContent = `槽${fw.eeprom.activeSlot} · ${fw.eeprom.writeCount}次`;
      document.getElementById('val-nvm-gears').textContent = `${fw.eeprom.headGears[1]} / ${fw.eeprom.headGears[2]} / ${fw.eeprom.headGears[3]}`;
      document.getElementById('val-nvm-pct').textContent = fw.eeprom.savedPct <= 100 ? `${fw.eeprom.savedPct}%` : '无 (0xFF)';

      requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);
  }

  window.addEventListener('DOMContentLoaded', initApp);
})(window);
