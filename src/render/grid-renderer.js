'use strict';

var platform = require('../platform/tt.js');
var theme = require('./theme.js');
var grid = require('../core/grid.js');

/**
 * 网格渲染器。
 *
 * 性能策略（48x48 = 2304 格，逐格重绘会掉帧）：
 *   base 层：底色格子 + 网格线 + 颜色小点 —— 只在布局/模式变化时重建
 *   ink  层：已填的豆子 —— 每次落子只画那一格，增量累积
 *   每帧只做 2 次 drawImage + 覆盖层，拖拽连填也不掉帧
 */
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
    this._flash = Object.create(null);   // index -> 到期时间戳
    this._pulse = 0;                     // 完成时的呼吸效果
}

/** 设置绘制区域（屏幕坐标，CSS px） */
GridRenderer.prototype.layout = function (rect, dpr) {
    this.rect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
    this.dpr = dpr || this.dpr;
    this.cell = this.rect.w / this.level.size;
    this.round = this.cell >= 14;
    this._buildLayers();
    this._buildBase();
};

GridRenderer.prototype._buildLayers = function () {
    var pxW = Math.max(1, Math.round(this.rect.w * this.dpr));
    var pxH = Math.max(1, Math.round(this.rect.h * this.dpr));

    if (!this.base) this.base = platform.createCanvas();
    if (!this.ink) this.ink = platform.createCanvas();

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
    var size = this.level.size;
    var cell = this.cell;
    var palette = this.level.palette;
    var cells = this.level.cells;

    ctx.clearRect(0, 0, this.rect.w, this.rect.h);

    // 底板
    ctx.fillStyle = theme.color.cellEmpty;
    ctx.fillRect(0, 0, this.rect.w, this.rect.h);

    var drawLines = cell >= 7;
    var inset = this.round ? cell * 0.06 : 0;

    for (var i = 0; i < cells.length; i++) {
        var cx = (i % size) * cell;
        var cy = ((i / size) | 0) * cell;

        // 颜色小点（引导模式）
        if (this.hintDots && cells[i] >= 0) {
            ctx.fillStyle = palette[cells[i]];
            ctx.globalAlpha = 0.32;
            if (this.round) {
                var r = Math.max(1.5, cell * 0.17);
                ctx.beginPath();
                ctx.arc(cx + cell / 2, cy + cell / 2, r, 0, Math.PI * 2);
                ctx.fill();
            } else {
                var d = Math.max(2, Math.round(cell * 0.34));
                ctx.fillRect(cx + (cell - d) / 2, cy + (cell - d) / 2, d, d);
            }
            ctx.globalAlpha = 1;
        } else if (!this.hintDots && inset > 0 && cells[i] >= 0) {
            // 神秘模式下给一点点"这里有东西"的暗示，避免大片纯灰看不出轮廓
            ctx.fillStyle = theme.color.cellEmptyEdge;
            ctx.beginPath();
            ctx.arc(cx + cell / 2, cy + cell / 2, cell * 0.32, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // 网格线
    if (drawLines) {
        ctx.strokeStyle = theme.color.cellEmptyEdge;
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        for (var k = 1; k < size; k++) {
            var p = Math.round(k * cell) + 0.5;
            ctx.moveTo(p, 0);
            ctx.lineTo(p, this.rect.h);
            ctx.moveTo(0, p);
            ctx.lineTo(this.rect.w, p);
        }
        ctx.stroke();
    }
};

/** 重画并累积到 ink 层 */
GridRenderer.prototype.paintFilled = function (g) {
    if (!this.inkCtx) return;
    this.inkCtx.clearRect(0, 0, this.rect.w, this.rect.h);
    for (var i = 0; i < g.filled.length; i++) {
        if (g.filled[i]) this._paintInkCell(i);
    }
};

GridRenderer.prototype.paintCell = function (g, index) {
    if (g.filled[index]) this._paintInkCell(index);
};

GridRenderer.prototype._paintInkCell = function (index) {
    var size = this.level.size;
    var cell = this.cell;
    var ctx = this.inkCtx;
    var color = this.level.palette[this.level.cells[index]];
    if (!color) return;

    var cx = (index % size) * cell;
    var cy = ((index / size) | 0) * cell;

    ctx.fillStyle = color;

    if (this.round) {
        var r = cell * 0.44;
        var mx = cx + cell / 2;
        var my = cy + cell / 2;

        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();

        // 高光，让"豆子"有塑料感
        ctx.globalAlpha = 0.34;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(mx - r * 0.3, my - r * 0.34, r * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
    } else {
        // 小格子直接铺满，形成像素画
        var pad = cell > 3 ? 0.5 : 0;
        ctx.fillRect(cx + pad, cy + pad, cell - pad * 2, cell - pad * 2);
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

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    if (this.base) ctx.drawImage(this.base, r.x, r.y, r.w, r.h);
    if (this.ink) ctx.drawImage(this.ink, r.x, r.y, r.w, r.h);

    var size = this.level.size;
    var cell = this.cell;

    // 选中颜色的空格高亮
    if (this.selected >= 0) {
        var pulse = 0.5 + 0.5 * Math.sin(t / 260);
        ctx.strokeStyle = 'rgba(255,91,91,' + (0.35 + 0.45 * pulse).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1, cell * 0.06);
        ctx.beginPath();
        for (var i = 0; i < g.solution.length; i++) {
            if (g.filled[i] || g.solution[i] !== this.selected) continue;
            var cx = r.x + (i % size) * cell;
            var cy = r.y + ((i / size) | 0) * cell;
            var pad = cell * 0.16;
            ctx.rect(cx + pad, cy + pad, cell - pad * 2, cell - pad * 2);
        }
        ctx.stroke();
    }

    // 点错的红闪 / 提示的金闪
    var hasFlash = false;
    for (var key in this._flash) {
        var f = this._flash[key];
        if (f.until <= t) {
            delete this._flash[key];
            continue;
        }
        hasFlash = true;
        var idx = key | 0;
        var fx = r.x + (idx % size) * cell;
        var fy = r.y + ((idx / size) | 0) * cell;
        var a = (f.until - t) / f.dur;
        ctx.fillStyle = 'rgba(' + f.color + ',' + (0.55 * a).toFixed(3) + ')';
        ctx.fillRect(fx, fy, cell, cell);
    }

    // 完成时整片发光
    if (grid.isDone(g)) {
        var glow = 0.12 + 0.1 * Math.sin(t / 420);
        ctx.fillStyle = 'rgba(255,255,255,' + glow.toFixed(3) + ')';
        ctx.fillRect(r.x, r.y, r.w, r.h);
    }

    ctx.restore();

    // 外框
    ctx.strokeStyle = theme.color.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x - 0.5, r.y - 0.5, r.w + 1, r.h + 1);

    this._hasFlash = hasFlash;
};

module.exports = GridRenderer;
