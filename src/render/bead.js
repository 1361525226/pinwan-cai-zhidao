'use strict';

var theme = require('./theme.js');

/**
 * 拼豆（拼拼豆豆 / perler bead）的通用画法。
 *
 * 一颗豆 = 本色圆 + 右下暗面 + 左上高光 + 中间孔 + 一圈墨线。
 * 五层结构是从 claude-animated-shorts 的"卡片角色"画法搬过来的：
 * 扁平色块 + 二色明暗 + 统一墨线，靠这三样撑住质感，不靠渐变。
 *
 * 网格里可能有 2000+ 颗豆，所以颜色换算全部走缓存。
 */

var _rgbCache = Object.create(null);
var _mixCache = Object.create(null);

function toRgb(hex) {
    var key = String(hex || '#000000');
    var hit = _rgbCache[key];
    if (hit) return hit;

    var s = key.charAt(0) === '#' ? key.slice(1) : key;
    if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    var n = parseInt(s, 16);
    var out = isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    _rgbCache[key] = out;
    return out;
}

function css(rgbArr) {
    return 'rgb(' + rgbArr[0] + ',' + rgbArr[1] + ',' + rgbArr[2] + ')';
}

/** 混黑：k=0 原色，k=1 全黑 */
function shade(hex, k) {
    var key = hex + '|s' + k;
    var hit = _mixCache[key];
    if (hit) return hit;
    var c = toRgb(hex);
    var out = css([
        Math.round(c[0] * (1 - k)),
        Math.round(c[1] * (1 - k)),
        Math.round(c[2] * (1 - k))
    ]);
    _mixCache[key] = out;
    return out;
}

/** 混白：k=0 原色，k=1 全白 */
function tint(hex, k) {
    var key = hex + '|t' + k;
    var hit = _mixCache[key];
    if (hit) return hit;
    var c = toRgb(hex);
    var out = css([
        Math.round(c[0] + (255 - c[0]) * k),
        Math.round(c[1] + (255 - c[1]) * k),
        Math.round(c[2] + (255 - c[2]) * k)
    ]);
    _mixCache[key] = out;
    return out;
}

function alpha(hex, a) {
    var c = toRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
}

/**
 * 画一颗豆。
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx 圆心
 * @param {number} cy
 * @param {number} r 半径（豆子外沿）
 * @param {string} color 本色
 * @param {object} [opt]
 * @param {number} [opt.scale=1] 整体缩放（落子弹出动画用）
 * @param {boolean} [opt.hole=true] 是否画中间的孔
 * @param {boolean} [opt.ink=true] 是否描墨线
 * @param {number} [opt.inkAlpha=0.5]
 */
function drawBead(ctx, cx, cy, r, color, opt) {
    if (!color || r < 0.7) return;
    var o = opt || {};
    var scale = o.scale === undefined ? 1 : o.scale;
    var rad = r * scale;
    if (rad < 0.7) return;

    // 暗面整圆 → 本色圆向左上偏移，露出右下角的月牙
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = shade(color, 0.2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx - rad * 0.07, cy - rad * 0.075, rad * 0.87, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    // 左上高光：一点就够，不铺渐变
    if (rad >= 2.4) {
        ctx.globalAlpha = 0.42;
        ctx.beginPath();
        ctx.arc(cx - rad * 0.3, cy - rad * 0.34, rad * 0.22, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.globalAlpha = 1;
    }

    // 中间的孔：拼豆的灵魂，一眼就能认出是拼豆
    if (o.hole !== false && rad >= 2.2) {
        ctx.beginPath();
        ctx.arc(cx, cy, rad * 0.2, 0, Math.PI * 2);
        ctx.fillStyle = shade(color, 0.42);
        ctx.fill();
        ctx.lineWidth = Math.max(0.5, rad * 0.06);
        ctx.strokeStyle = alpha(theme.color.ink, 0.18);
        ctx.stroke();
    }

    // 墨线：统一轮廓，比死黑柔和
    if (o.ink !== false && rad >= 1.6) {
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.strokeStyle = alpha(theme.color.ink, o.inkAlpha === undefined ? 0.3 : o.inkAlpha);
        ctx.lineWidth = Math.max(0.5, rad * 0.085);
        ctx.stroke();
    }
}

module.exports = {
    toRgb: toRgb,
    shade: shade,
    tint: tint,
    alpha: alpha,
    drawBead: drawBead
};
