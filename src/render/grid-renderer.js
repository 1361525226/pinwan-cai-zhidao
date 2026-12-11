'use strict';

var platform = require('../platform/tt.js');
var theme = require('./theme.js');
var bead = require('./bead.js');
var grid = require('../core/grid.js');

/**
 * 网格渲染器。
 *
 * 性能策略（48x48 = 2304 格，逐格重绘会掉帧）：
 *   base 层：板底 + 网格线 + 颜色小点 —— 只在布局/模式变化时重建
 *   ink  层：已落的豆子 —— 落子动画播完才提交到这里，之后不再重画
 *   每帧只做 2 次 drawImage + 少量覆盖层，拖拽连填也不掉帧
 *
 * 落子反馈不再"填一格就画死"，而是先进入 _pop 队列，在主画布上播
 * 190ms 的弹出 + 圈扩散，播完再提交进 ink 层。所以画面上永远只有
 * 正在动的那几颗豆是实时绘制的。
 */

var ROUND_MIN_CELL = 12;   // 格子够大才画成圆豆，小格子退化成像素块
var POP_MS = 190;
var RIPPLE_MS = 300;
var CELEBRATE_MS = 1100;

function easeOutBack(p) {
    var c1 = 1.7;
    var c3 = c1 + 1;
    var q = p - 1;
    return 1 + c3 * q * q * q + c1 * q * q;
}

function easeOutCubic(p) {
    var q = 1 - p;
    return 1 - q * q * q;
}

function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function GridRenderer(level, options) {
    var opt = options || {};

    this.level = level;
    this.hintDots = opt.hintDots !== false;
    this.dpr = opt.dpr || 1;

    this.rect = { x: 0, y: 0, w: 0, h: 0 };
    this.cell = 0;
    this.round = false;

    this.base = null;
    this.baseCtx = null;
    this.ink = null;
    this.inkCtx = null;

    this.selected = -1;
    this._flash = Object.create(null);     // index -> { until, dur, color }
    this._pop = Object.create(null);       // index -> 开始时间（可略晚于 now，用来错峰）
    this._celebrateAt = 0;
}

/** 设置绘制区域（屏幕坐标，CSS px） */
GridRenderer.prototype.layout = function (rect, dpr) {
    this.rect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
    this.dpr = dpr || this.dpr;
    this.cell = this.rect.w / this.level.size;
    this.round = this.cell >= ROUND_MIN_CELL;

    this._pop = Object.create(null);
    this._flash = Object.create(null);
    this._celebrateAt = 0;

    this._buildLayers();
    this._buildBase();
};

GridRenderer.prototype._buildLayers = function () {
    var pxW = Math.max(1, Math.round(this.rect.w * this.dpr));
    var pxH = Math.max(1, Math.round(this.rect.h * this.dpr));

    if (!this.base) this.base = platform.createCanvas();
    if (!this.ink) this.ink = platform.createCanvas();
    if (!this.base || !this.ink) return;   // Node / 无画布环境

    this.base.width = pxW;
    this.base.height = pxH;
    this.ink.width = pxW;
    this.ink.height = pxH;

    this.baseCtx = this.base.getContext('2d');
    this.inkCtx = this.ink.getContext('2d');

    this.baseCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.inkCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
};

GridRenderer.prototype._buildBase = function () {
    var ctx = this.baseCtx;
    if (!ctx) return;

    var size = this.level.size;
    var cell = this.cell;
    var palette = this.level.palette;
    var cells = this.level.cells;

    ctx.clearRect(0, 0, this.rect.w, this.rect.h);

    // 板底色
    ctx.fillStyle = theme.color.board;
    ctx.fillRect(0, 0, this.rect.w, this.rect.h);

    var drawLines = cell >= 7;
    var inset = this.round ? cell * 0.06 : 0;

    for (var i = 0; i < cells.length; i++) {
        if (cells[i] < 0) continue;

        var cx = (i % size) * cell + cell / 2;
        var cy = (((i / size) | 0)) * cell + cell / 2;

        if (this.hintDots) {
            // 颜色小点：很低的存在感，落子后会被豆子完全盖住
            ctx.fillStyle = bead.alpha(palette[cells[i]], 0.22);
            if (this.round) {
                ctx.beginPath();
                ctx.arc(cx, cy, Math.max(1.4, cell * 0.15), 0, Math.PI * 2);
                ctx.fill();
            } else {
                var d = Math.max(2, Math.round(cell * 0.34));
                ctx.fillRect(cx - d / 2, cy - d / 2, d, d);
            }
        } else if (inset > 0) {
            // 神秘模式：给一点点"这里有东西"的暗示，避免大片纯灰看不出轮廓
            ctx.fillStyle = theme.color.cellEmptyEdge;
            ctx.beginPath();
            ctx.arc(cx, cy, cell * 0.3, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // 网格线：细虚线，比实线更像板子上的定位格
    if (drawLines) {
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([2, 3]);
        ctx.strokeStyle = 'rgba(36,23,38,0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (var k = 1; k < size; k++) {
            var p = Math.round(k * cell) + 0.5;
            ctx.moveTo(p, 0);
            ctx.lineTo(p, this.rect.h);
            ctx.moveTo(0, p);
            ctx.lineTo(this.rect.w, p);
        }
        ctx.stroke();
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    }
};

/** 重画并累积到 ink 层（布局变化 / 重来时用，不播动画） */
GridRenderer.prototype.paintFilled = function (g) {
    if (!this.inkCtx) return;
    this._pop = Object.create(null);
    this.inkCtx.clearRect(0, 0, this.rect.w, this.rect.h);
    for (var i = 0; i < g.filled.length; i++) {
        if (g.filled[i]) this._paintInkCell(i);
    }
};

/** 立刻落一颗豆（无动画） */
GridRenderer.prototype.paintCell = function (g, index) {
    if (!this.inkCtx) return;
    delete this._pop[index];
    if (g.filled[index]) this._paintInkCell(index);
};

/**
 * 让一颗豆"弹"进来。动画播完由 step() 提交进 ink 层。
 * @param {number} [t] 当前时间戳
 * @param {number} [delay] 延迟毫秒（补豆时错峰用）
 */
GridRenderer.prototype.popCell = function (index, t, delay) {
    var now = t || Date.now();
    this._pop[index] = now + (delay || 0);
};

/** 提交播完的动画、清理过期状态。每帧调一次。 */
GridRenderer.prototype.step = function (t) {
    for (var key in this._pop) {
        if (t - this._pop[key] >= POP_MS) {
            this._paintInkCell(key | 0);
            delete this._pop[key];
        }
    }
};

/** 还有没有动画在跑（决定要不要持续出帧） */
GridRenderer.prototype.busy = function (t) {
    var now = t || Date.now();
    for (var key in this._pop) {
        if (now - this._pop[key] < POP_MS) return true;
    }
    if (this._celebrateAt && now - this._celebrateAt < CELEBRATE_MS) return true;
    for (var f in this._flash) {
        if (this._flash[f].until > now) return true;
    }
    return false;
};

/** 100% 揭晓：轻微推镜 + 一道扫光 */
GridRenderer.prototype.celebrate = function (t) {
    this._celebrateAt = t || Date.now();
};

GridRenderer.prototype._paintInkCell = function (index) {
    var size = this.level.size;
    var cell = this.cell;
    var ctx = this.inkCtx;
    if (!ctx) return;

    var color = this.level.palette[this.level.cells[index]];
    if (!color) return;

    var col = index % size;
    var row = (index / size) | 0;

    if (this.round) {
        bead.drawBead(ctx, (col + 0.5) * cell, (row + 0.5) * cell, cell * 0.455, color);
    } else {
        // 小格子直接铺满，形成像素画；右下压一道暗边，保持豆堆的层次
        var pad = cell > 3 ? 0.5 : 0;
        var x = col * cell;
        var y = row * cell;
        ctx.fillStyle = color;
        ctx.fillRect(x + pad, y + pad, cell - pad * 2, cell - pad * 2);
        if (cell >= 5.2) {
            ctx.fillStyle = bead.shade(color, 0.2);
            ctx.fillRect(x + pad, y + cell - pad - cell * 0.14, cell - pad * 2, cell * 0.14);
        }
    }
};

/** 闪烁一个格子。默认红色（点错），提示时传金色 */
GridRenderer.prototype.flash = function (index, ms, color) {
    var dur = ms || 260;
    this._flash[index] = {
        until: Date.now() + dur,
        dur: dur,
        color: color || '255,91,91'
    };
};

/** 当前选中的颜色（-1 表示无） */
GridRenderer.prototype.setSelected = function (colorIndex) {
    this.selected = colorIndex;
};

/** 屏幕坐标 → 格子索引，越界返回 -1 */
GridRenderer.prototype.hitTest = function (x, y) {
    var r = this.rect;
    if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return -1;
    var col = Math.floor((x - r.x) / this.cell);
    var row = Math.floor((y - r.y) / this.cell);
    if (col < 0 || row < 0 || col >= this.level.size || row >= this.level.size) return -1;
    return row * this.level.size + col;
};

/**
 * 主绘制。
 * @param {CanvasRenderingContext2D} ctx 主画布上下文（已按 dpr 缩放）
 * @param {object} g 网格状态
 * @param {number} t 当前时间戳（用于动画）
 */
GridRenderer.prototype.draw = function (ctx, g, t) {
    var r = this.rect;
    var size = this.level.size;
    var cell = this.cell;
    var palette = this.level.palette;

    // 100% 之后：推镜 4.5% + 呼吸，避免"画面定死"
    var scale = 1;
    if (this._celebrateAt) {
        var cp = clamp01((t - this._celebrateAt) / 620);
        scale = 1 + 0.045 * easeOutCubic(cp);
    } else if (grid.isDone(g)) {
        scale = 1 + 0.004 * Math.sin(t / 900);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x - cell, r.y - cell, r.w + cell * 2, r.h + cell * 2);
    ctx.clip();

    if (scale !== 1) {
        var mx = r.x + r.w / 2;
        var my = r.y + r.h / 2;
        ctx.translate(mx, my);
        ctx.scale(scale, scale);
        ctx.translate(-mx, -my);
    }

    if (this.base) ctx.drawImage(this.base, r.x, r.y, r.w, r.h);
    if (this.ink) ctx.drawImage(this.ink, r.x, r.y, r.w, r.h);

    // —— 正在播放落子动画的豆子 ——
    for (var key in this._pop) {
        var born = this._pop[key];
        var age = t - born;
        if (age < 0) continue;
        var p = clamp01(age / POP_MS);
        var idx = key | 0;
        var color = palette[this.level.cells[idx]];
        if (!color) continue;

        var cx = (idx % size) * cell + cell / 2 + r.x;
        var cy = (((idx / size) | 0)) * cell + cell / 2 + r.y;

        if (this.round) {
            bead.drawBead(ctx, cx, cy, cell * 0.455, color, {
                scale: 0.55 + 0.45 * easeOutBack(p)
            });
        } else {
            var s = 0.6 + 0.4 * easeOutBack(p);
            var half = cell * 0.5 * s;
            ctx.fillStyle = color;
            ctx.fillRect(cx - half, cy - half, half * 2, half * 2);
        }

        // 圈扩散
        var rp = clamp01(age / RIPPLE_MS);
        if (rp < 1) {
            ctx.beginPath();
            ctx.arc(cx, cy, cell * (0.5 + 0.55 * rp), 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 * (1 - rp)).toFixed(3) + ')';
            ctx.lineWidth = Math.max(1, cell * 0.08);
            ctx.stroke();
        }
    }

    // —— 选中颜色：给同类空格铺一层很淡的光，比画圈干净（只画散点式的圈
    //    会把整片格子变成靶心）。神秘模式不画，否则等于交出答案轮廓。 ——
    if (this.selected >= 0 && this.hintDots) {
        var pulse = 0.5 + 0.5 * Math.sin(t / 320);
        ctx.fillStyle = bead.alpha(palette[this.selected], 0.1 + 0.05 * pulse);
        ctx.beginPath();
        for (var j = 0; j < g.solution.length; j++) {
            if (g.filled[j] || g.solution[j] !== this.selected) continue;
            var hx = (j % size) * cell + cell / 2 + r.x;
            var hy = (((j / size) | 0)) * cell + cell / 2 + r.y;
            ctx.moveTo(hx + cell * 0.34, hy);
            ctx.arc(hx, hy, cell * 0.34, 0, Math.PI * 2);
        }
        ctx.fill();
    }

    // —— 点错的红闪 / 提示的金闪：闪的那一格左右轻抖 ——
    for (var fk in this._flash) {
        var f = this._flash[fk];
        if (f.until <= t) {
            delete this._flash[fk];
            continue;
        }
        var fi = fk | 0;
        var a = (f.until - t) / f.dur;
        var shake = (Math.floor(t / 40) % 2 ? 1 : -1) * cell * 0.05 * a;
        var fx = (fi % size) * cell + r.x + shake;
        var fy = (((fi / size) | 0)) * cell + r.y;

        ctx.fillStyle = 'rgba(' + f.color + ',' + (0.3 * a).toFixed(3) + ')';
        ctx.fillRect(fx, fy, cell, cell);
        ctx.beginPath();
        ctx.arc(fx + cell / 2, fy + cell / 2, cell * 0.42, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(' + f.color + ',' + (0.85 * a).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1, cell * 0.1);
        ctx.stroke();
    }

    // —— 100%：一道斜向扫光 + 轻微提亮 ——
    if (this._celebrateAt) {
        var ca = t - this._celebrateAt;
        var glow = 0.26 * Math.pow(1 - clamp01(ca / 520), 2);
        if (glow > 0.005) {
            ctx.fillStyle = 'rgba(255,255,255,' + glow.toFixed(3) + ')';
            ctx.fillRect(r.x, r.y, r.w, r.h);
        }

        var gp = clamp01((ca - 180) / 680);
        if (gp > 0 && gp < 1) {
            var bandW = r.w * 0.45;
            var bx = r.x - bandW + (r.w + bandW * 2) * easeOutCubic(gp);
            ctx.beginPath();
            ctx.moveTo(bx, r.y);
            ctx.lineTo(bx + bandW, r.y);
            ctx.lineTo(bx + bandW - r.h * 0.55, r.y + r.h);
            ctx.lineTo(bx - r.h * 0.55, r.y + r.h);
            ctx.closePath();
            ctx.fillStyle = 'rgba(255,255,255,' + (0.32 * Math.sin(Math.PI * gp)).toFixed(3) + ')';
            ctx.fill();
        }
    }

    ctx.restore();
};

module.exports = GridRenderer;
