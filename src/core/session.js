'use strict';

var grid = require('./grid.js');
var config = require('../config.js');

/**
 * 单局会话：把"一次拼图过程"的状态（计时、次数、揭晓阶段）收在一起。
 * 纯逻辑，不碰渲染。
 */

function now() {
    return Date.now();
}

/**
 * @param {object} level 已 parse 的关卡
 * @param {object} [options]
 * @param {boolean} [options.hintDots] 是否显示颜色小点（false = 神秘模式）
 */
function create(level, options) {
    var opt = options || {};
    return {
        level: level,
        grid: grid.create(level),
        hintDots: opt.hintDots === undefined ? config.gameplay.hintDotsDefault : !!opt.hintDots,

        startedAt: now(),
        finishedAt: 0,
        pausedAt: 0,
        pausedTotal: 0,
        moves: 0,      // 成功落子次数
        wrong: 0,      // 点错次数

        selectedColor: -1,
        revealStage: 0,        // 已经播到第几段揭晓（0/1/2/3）

        // 每张图限 1 次的广告点位使用情况
        adUsed: { hint: false, autoFill: false, palette: false },
        // 本轮已通过"看广告"解锁的额外调色盘数量
        extraPalettes: 0
    };
}

function elapsedMs(s) {
    // 暂停中按暂停时刻算，避免把切后台的时间计入"用时"
    var end = s.finishedAt || s.pausedAt || now();
    return Math.max(0, end - s.startedAt - s.pausedTotal);
}

/** 切到后台时暂停计时 */
function pause(s) {
    if (s.finishedAt || s.pausedAt) return;
    s.pausedAt = now();
}

/** 回到前台时继续计时 */
function resume(s) {
    if (!s.pausedAt) return;
    s.pausedTotal += now() - s.pausedAt;
    s.pausedAt = 0;
}

function finish(s) {
    resume(s);
    if (!s.finishedAt) s.finishedAt = now();
}

/** 进度条上的百分比（0~100 整数） */
function percent(s) {
    return Math.floor(grid.progress(s.grid) * 100);
}

/**
 * 检查是否需要播放下一段揭晓。
 * @returns {number} 到达的新阶段（1/2/3），没有新阶段返回 0
 */
function checkReveal(s) {
    var p = grid.progress(s.grid);
    var thresholds = config.gameplay.revealThresholds;
    var next = 0;
    for (var i = s.revealStage; i < thresholds.length; i++) {
        if (p + 1e-9 >= thresholds[i]) {
            next = i + 1;
        } else {
            break;
        }
    }
    // 有小概率一次跨两段，按最远的一段播即可
    if (next > s.revealStage) {
        s.revealStage = next;
        return next;
    }
    return 0;
}

module.exports = {
    create: create,
    elapsedMs: elapsedMs,
    pause: pause,
    resume: resume,
    finish: finish,
    percent: percent,
    checkReveal: checkReveal
};
