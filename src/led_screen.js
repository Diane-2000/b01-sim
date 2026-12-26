(function (global) {
  'use strict';

  // 7 段数码管字符段码表 [a, b, c, d, e, f, g]
  const SEG_MAP = {
    ' ': [0, 0, 0, 0, 0, 0, 0],
    '0': [1, 1, 1, 1, 1, 1, 0],
    '1': [0, 1, 1, 0, 0, 0, 0],
    '2': [1, 1, 0, 1, 1, 0, 1],
    '3': [1, 1, 1, 1, 0, 0, 1],
    '4': [0, 1, 1, 0, 0, 1, 1],
    '5': [1, 0, 1, 1, 0, 1, 1],
    '6': [1, 0, 1, 1, 1, 1, 1],
    '7': [1, 1, 1, 0, 0, 0, 0],
    '8': [1, 1, 1, 1, 1, 1, 1],
    '9': [1, 1, 1, 1, 0, 1, 1],
    'L': [0, 0, 0, 1, 1, 1, 0],
    'o': [0, 0, 1, 1, 1, 0, 1],
    'E': [1, 0, 0, 1, 1, 1, 1],
    'F': [1, 0, 0, 0, 1, 1, 1],
    '-': [0, 0, 0, 0, 0, 0, 1]
  };

  class LedScreenRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.w = canvas.width;
      this.h = canvas.height;
    }

    _drawSeg(x, y, len, thick, horiz, on, color) {
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = on ? color : 'rgba(255,255,255,0.045)';
      if (on) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
      }
      ctx.beginPath();
      const t = thick / 2;
      if (horiz) {
        ctx.moveTo(x + t, y);
        ctx.lineTo(x + len - t, y);
        ctx.lineTo(x + len, y + t);
        ctx.lineTo(x + len - t, y + thick);
        ctx.lineTo(x + t, y + thick);
        ctx.lineTo(x, y + t);
      } else {
        ctx.moveTo(x + t, y);
        ctx.lineTo(x + thick, y + t);
        ctx.lineTo(x + thick, y + len - t);
        ctx.lineTo(x + t, y + len);
        ctx.lineTo(x, y + len - t);
        ctx.lineTo(x, y + t);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    _drawDigit(ch, x, y, w, h) {
      const bits = SEG_MAP[ch] || SEG_MAP[' '];
      const th = 7;
      const g = 2;
      const hw = w - th;
      const hh = (h - th) / 2;
      const col = '#f4f9ff';

      this._drawSeg(x + th / 2 + g, y, hw - g * 2, th, true, bits[0], col);
      this._drawSeg(x + w - th, y + th / 2 + g, hh - g * 2, th, false, bits[1], col);
      this._drawSeg(x + w - th, y + hh + th / 2 + g, hh - g * 2, th, false, bits[2], col);
      this._drawSeg(x + th / 2 + g, y + h - th, hw - g * 2, th, true, bits[3], col);
      this._drawSeg(x, y + hh + th / 2 + g, hh - g * 2, th, false, bits[4], col);
      this._drawSeg(x, y + th / 2 + g, hh - g * 2, th, false, bits[5], col);
      this._drawSeg(x + th / 2 + g, y + hh, hw - g * 2, th, true, bits[6], col);
    }

    _drawCircleNum(numStr, cx, cy, r, on, activeColor) {
      const ctx = this.ctx;
      ctx.save();
      const col = on ? activeColor : 'rgba(255,255,255,0.08)';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 2.0;
      if (on) {
        ctx.shadowColor = activeColor;
        ctx.shadowBlur = 10;
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = 'bold 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(numStr, cx, cy + 0.8);
      ctx.restore();
    }

    _drawVerticalBattery(snap) {
      // 1:1 严格还原原理图竖立 3 格电池图标：
      // 顶部正极帽 + L1(4A 顶格绿) + L2(4B 中格绿) + L3/L4(4C 底格绿 / 4D 底格红，双色同格)
      const ctx = this.ctx;
      const bx = 112;
      const by = 144;
      const bw = 30;
      const bh = 62;
      const anyBat = snap.bar4A_G || snap.bar4B_G || snap.bar4C_G || snap.bar4D_R;
      const frameCol = anyBat ? 'rgba(226, 238, 255, 0.85)' : 'rgba(255, 255, 255, 0.14)';

      ctx.save();
      // 正极帽
      ctx.fillStyle = frameCol;
      ctx.fillRect(bx + 9, by - 5, 12, 5);

      // 外框
      ctx.strokeStyle = frameCol;
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, bw, bh);

      // 3 格从上到下：L1(4A 绿), L2(4B 绿), L3/L4(4C 绿 / 4D 红)
      const pad = 3;
      const cellW = bw - pad * 2;
      const cellH = (bh - pad * 4) / 3;

      const cells = [
        { on: snap.bar4A_G, col: '#4ade80' },                                          // 顶格 L1 (4A 绿)
        { on: snap.bar4B_G, col: '#4ade80' },                                          // 中格 L2 (4B 绿)
        { on: snap.bar4D_R || snap.bar4C_G, col: snap.bar4D_R ? '#ff4d4f' : '#4ade80' } // 底格 L3/L4 (4C 绿 / 4D 红)
      ];

      cells.forEach((cell, idx) => {
        const cy = by + pad + idx * (cellH + pad);
        ctx.save();
        ctx.fillStyle = cell.on ? cell.col : 'rgba(255,255,255,0.06)';
        if (cell.on) {
          ctx.shadowColor = cell.col;
          ctx.shadowBlur = 9;
        }
        ctx.fillRect(bx + pad, cy, cellW, cellH);
        ctx.restore();
      });
      ctx.restore();
    }

    render(snap) {
      const ctx = this.ctx;
      const W = this.w, H = this.h;

      // 隐藏式黑晶玻璃底板
      ctx.fillStyle = '#07090d';
      ctx.fillRect(0, 0, W, H);

      const gloss = ctx.createLinearGradient(0, 0, W, H);
      gloss.addColorStop(0, 'rgba(255,255,255,0.05)');
      gloss.addColorStop(0.45, 'rgba(255,255,255,0.0)');
      gloss.addColorStop(1, 'rgba(120,160,255,0.03)');
      ctx.fillStyle = gloss;
      ctx.fillRect(0, 0, W, H);

      if (!snap || !snap.on) {
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        ctx.strokeRect(4, 4, W - 8, H - 8);
        return;
      }

      // 1. 上半区：2 位 7 段白色数码管 (1A~1G, 2A~2G)
      const ch0 = snap.text[0] || ' ';
      const ch1 = snap.text[1] || ' ';
      this._drawDigit(ch0, 24, 24, 48, 86);
      this._drawDigit(ch1, 88, 24, 48, 86);

      // 2. 下半区三列横排（严格对齐原理图：左 M(3A) | 中 ①②③(3B~3D) | 右 竖立电池(4A~4D)）
      // 左列：M (3A)
      ctx.save();
      const mCol = snap.icon3A_M ? '#f8fbff' : 'rgba(255,255,255,0.07)';
      ctx.fillStyle = mCol;
      if (snap.icon3A_M) {
        ctx.shadowColor = '#e2f0ff';
        ctx.shadowBlur = 11;
      }
      ctx.font = 'bold 54px Georgia, "Times New Roman", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('M', 40, 174);
      ctx.restore();

      // 中列：圆形 ①(3B) ②(3C) ③(3D)
      this._drawCircleNum('1', 86, 148, 10, snap.icon3B_M1, '#ff6b6b');
      this._drawCircleNum('2', 86, 174, 10, snap.icon3C_M2, '#ffb347');
      this._drawCircleNum('3', 86, 200, 10, snap.icon3D_M3, '#4dabf7');

      // 右列：竖立 3 格电池图标 (L1=4A顶绿, L2=4B中绿, L3/L4=4C底绿/4D底红)
      this._drawVerticalBattery(snap);
    }
  }

  global.B01_SIM = global.B01_SIM || {};
  global.B01_SIM.LedScreenRenderer = LedScreenRenderer;
})(window);
