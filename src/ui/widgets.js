'use strict';

var theme = require('../render/theme.js');

/** 兼容性更好的圆角矩形路径（部分小游戏基础库没有 ctx.roundRect） */
function roundRectPath(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.arcTo(x + w, y, x + w, y + radius, radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
    ctx.lineTo(x + radius, y + h);
    ctx.arcTo(x, y + h, x, y + h - radius, radius);
    ctx.lineTo(x, y + radius);
    ctx.arcTo(x, y, x + radius, y, radius);
    ctx.closePath();
}

function fillRoundRect(ctx, x, y, w, h, r, color) {
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = color;
    ctx.fill();
}

function strokeRoundRect(ctx, x, y, w, h, r, color, lineWidth) {
    roundRectPath(ctx, x, y, w, h, r);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth || 1;
    ctx.stroke();
}

function hit(rect, x, y) {
    return !!rect && x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h;
}

/**
 * 画按钮，并把它的可点击区域返回（屏幕坐标）。
 */
function button(ctx, rect, label, opts) {
    var o = opts || {};
    var disabled = !!o.disabled;
    var style = o.style || 'primary';

    var bg = theme.color.accent;
    var fg = '#FFFFFF';
    var border = null;

    if (style === 'ghost') {
        bg = 'rgba(255,255,255,0.9)';
        fg = theme.color.text;
        border = theme.color.line;
    } else if (style === 'plain') {
        bg = 'transparent';
        fg = theme.color.sub;
    }

    if (disabled) {
        bg = 'rgba(0,0,0,0.06)';
        fg = theme.color.sub;
        border = null;
    }

    ctx.save();
    if (bg !== 'transparent') {
        fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, o.radius || theme.radius.button, bg);
    }
    if (border) {
        strokeRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, o.radius || theme.radius.button, border, 1);
    }
    ctx.fillStyle = fg;
    ctx.font = o.font || theme.font.body;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5);

    if (o.badge) {
        // 角标：表示"看广告"
        var bw = 26, bh = 14;
        fillRoundRect(ctx, rect.x + rect.w - bw - 6, rect.y + 6, bw, bh, 7, 'rgba(0,0,0,0.18)');
        ctx.fillStyle = '#FFFFFF';
        ctx.font = theme.font.small;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(o.badge, rect.x + rect.w - bw / 2 - 6, rect.y + 6 + bh / 2 + 0.5);
    }
    ctx.restore();

    return rect;
}

function text(ctx, str, x, y, opts) {
    var o = opts || {};
    ctx.save();
    ctx.fillStyle = o.color || theme.color.text;
    ctx.font = o.font || theme.font.body;
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.baseline || 'middle';
    ctx.fillText(str, x, y);
    ctx.restore();
}

function panel(ctx, rect, radius) {
    var r = radius === undefined ? theme.radius.panel : radius;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.10)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, r, theme.color.panel);
    ctx.restore();
}

/** 进度条 */
function progressBar(ctx, rect, value, color) {
    var r = rect.h / 2;
    fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, r, 'rgba(0,0,0,0.07)');
    var w = Math.max(0, Math.min(1, value)) * rect.w;
    if (w > 0.5) {
        fillRoundRect(ctx, rect.x, rect.y, Math.max(w, rect.h), rect.h, r, color || theme.color.accent);
    }
}

/** 秒 → 01:23 */
function formatTime(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var m = Math.floor(total / 60);
    var s = total % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

module.exports = {
    roundRectPath: roundRectPath,
    fillRoundRect: fillRoundRect,
    strokeRoundRect: strokeRoundRect,
    hit: hit,
    button: button,
    text: text,
    panel: panel,
    progressBar: progressBar,
    formatTime: formatTime
};
