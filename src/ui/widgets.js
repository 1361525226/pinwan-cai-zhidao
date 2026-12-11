'use strict';

var theme = require('../render/theme.js');
var bead = require('../render/bead.js');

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
 * 卡片 / 板子：白底 + 墨线描边 + 一层暖色投影。
 * 所有"浮在纸面上"的东西都用它，保证厚度一致。
 */
function plate(ctx, rect, radius, opts) {
    var o = opts || {};
    var rr = radius === undefined ? theme.radius.panel : radius;

    ctx.save();
    ctx.shadowColor = o.shadowColor || theme.shadow.soft;
    ctx.shadowBlur = o.shadowBlur === undefined ? 16 : o.shadowBlur;
    ctx.shadowOffsetY = o.shadowOffsetY === undefined ? 5 : o.shadowOffsetY;
    fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, rr, o.fill || theme.color.panel);
    ctx.restore();

    if (o.edge !== false) {
        strokeRoundRect(ctx, rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, rr,
            o.edge || theme.color.panelEdge, 1);
    }
}

/**
 * 画按钮，并把它的可点击区域返回（屏幕坐标）。
 */
function button(ctx, rect, label, opts) {
    var o = opts || {};
    var disabled = !!o.disabled;
    var style = o.style || 'primary';
    var radius = o.radius || theme.radius.button;

    var bg = theme.color.accent;
    var fg = '#FFFFFF';
    var border = null;
    var shadow = theme.shadow.accent;

    if (style === 'ghost') {
        bg = theme.color.panel;
        fg = theme.color.text;
        border = theme.color.line;
        shadow = 'rgba(74,52,40,0.10)';
    } else if (style === 'plain') {
        bg = 'transparent';
        fg = theme.color.sub;
        shadow = null;
    }

    if (disabled) {
        bg = 'rgba(36,23,38,0.06)';
        fg = theme.color.sub;
        border = null;
        shadow = null;
    }

    ctx.save();
    if (bg !== 'transparent') {
        if (shadow) {
            ctx.shadowColor = shadow;
            ctx.shadowBlur = 12;
            ctx.shadowOffsetY = 3;
        }
        fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, radius, bg);
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        // 顶部内高光 + 底部贴身暗边：两笔就很"实"
        if (!disabled && style === 'primary') {
            ctx.save();
            roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, radius);
            ctx.clip();
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.fillRect(rect.x, rect.y, rect.w, rect.h * 0.45);
            ctx.fillStyle = 'rgba(0,0,0,0.10)';
            ctx.fillRect(rect.x, rect.y + rect.h - rect.h * 0.16, rect.w, rect.h * 0.16);
            ctx.restore();
        }
    }
    if (border) {
        strokeRoundRect(ctx, rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, radius, border, 1);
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
    ctx.shadowColor = theme.shadow.soft;
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, r, theme.color.panel);
    ctx.restore();
    strokeRoundRect(ctx, rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, r, theme.color.panelEdge, 1);
}

/** 深色胶囊（揭晓横幅） */
function pill(ctx, rect, color, opts) {
    var o = opts || {};
    var r = rect.h / 2;
    ctx.save();
    if (o.shadow !== false) {
        ctx.shadowColor = 'rgba(36,23,38,0.28)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
    }
    fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, r, color || 'rgba(36,23,38,0.88)');
    ctx.restore();
    strokeRoundRect(ctx, rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, r, 'rgba(255,255,255,0.14)', 1);
}

/** 进度条：墨线描边的凹槽 + 圆头填充 + 末端一颗小豆 */
function progressBar(ctx, rect, value, color) {
    var p = Math.max(0, Math.min(1, value));
    var r = rect.h / 2;

    fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, r, 'rgba(36,23,38,0.08)');
    strokeRoundRect(ctx, rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, r, 'rgba(36,23,38,0.10)', 1);

    var w = p * rect.w;
    if (w > 0.5) {
        var fillW = Math.max(w, rect.h);
        fillRoundRect(ctx, rect.x, rect.y, fillW, rect.h, r, color || theme.color.accent);
        if (rect.h >= 5) {
            fillRoundRect(ctx, rect.x + 1, rect.y + 1, Math.max(1, fillW - 2), rect.h * 0.4, rect.h * 0.2, 'rgba(255,255,255,0.26)');
        }

        // 末端豆子：进度长到哪，豆子就跟到哪
        if (p > 0.02 && p < 0.995) {
            bead.drawBead(ctx, rect.x + w, rect.y + rect.h / 2, rect.h * 0.78, color || theme.color.accent, {
                hole: false, inkAlpha: 0.35
            });
        }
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
    plate: plate,
    button: button,
    text: text,
    panel: panel,
    pill: pill,
    progressBar: progressBar,
    formatTime: formatTime
};
