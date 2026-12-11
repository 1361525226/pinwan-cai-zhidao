'use strict';

/**
 * 网格状态模型（纯逻辑）。
 *
 * solution[i] = 该格需要的颜色索引，-1 表示该格无豆
 * filled[i]   = 0 未填 / 1 已填
 */

var REASON = {
    OUT: 'out',             // 越界
    BEADLESS: 'beadless',   // 该格没有豆
    FILLED: 'filled',       // 已经填过
    WRONG: 'wrong',         // 颜色不对
    DONE: 'done',           // 已通关，不再接受
    OK: 'ok'
};

function create(level) {
    var n = level.size * level.size;
    var total = 0;
    for (var i = 0; i < n; i++) {
        if (level.cells[i] >= 0) total++;
    }
    return {
        level: level,
        size: level.size,
        solution: level.cells,
        filled: new Uint8Array(n),
        filledCount: 0,
        total: total
    };
}

function isDone(g) {
    return g.total > 0 && g.filledCount >= g.total;
}

/**
 * 填一颗豆。
 * @returns {{ok:boolean, reason:string, done:boolean}}
 */
function fill(g, index, colorIndex) {
    if (index < 0 || index >= g.solution.length) return { ok: false, reason: REASON.OUT, done: false };
    if (isDone(g)) return { ok: false, reason: REASON.DONE, done: true };
    if (g.filled[index]) return { ok: false, reason: REASON.FILLED, done: false };

    var need = g.solution[index];
    if (need < 0) return { ok: false, reason: REASON.BEADLESS, done: false };
    if (need !== colorIndex) return { ok: false, reason: REASON.WRONG, done: false };

    g.filled[index] = 1;
    g.filledCount++;
    return { ok: true, reason: REASON.OK, done: isDone(g) };
}

/** 0~1 */
function progress(g) {
    if (g.total <= 0) return 1;
    return g.filledCount / g.total;
}

/** 每种颜色还剩多少颗没填，索引与 palette 对齐 */
function remainingByColor(g) {
    var out = g.level.countsByColor.slice();
    for (var i = 0; i < g.filled.length; i++) {
        if (g.filled[i]) out[g.solution[i]]--;
    }
    return out;
}

/** 选中某颜色时，还有哪些空格是它的（用于高亮引导） */
function indexesOfColor(g, colorIndex) {
    var out = [];
    for (var i = 0; i < g.solution.length; i++) {
        if (!g.filled[i] && g.solution[i] === colorIndex) out.push(i);
    }
    return out;
}

/**
 * 提示：返回下一个空格。优先返回与"已填区域"相邻的格子，
 * 这样提示看起来更像顺手一指，而不是随机乱跳。
 */
function nextHint(g) {
    var i, n = g.solution.length;
    var size = g.size;

    for (i = 0; i < n; i++) {
        if (g.filled[i] || g.solution[i] < 0) continue;
        if (isAdjacentToFilled(g, i, size)) return i;
    }
    for (i = 0; i < n; i++) {
        if (!g.filled[i] && g.solution[i] >= 0) return i;
    }
    return -1;
}

function isAdjacentToFilled(g, index, size) {
    var x = index % size;
    var y = (index / size) | 0;
    var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (var d = 0; d < dirs.length; d++) {
        var nx = x + dirs[d][0];
        var ny = y + dirs[d][1];
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        if (g.filled[ny * size + nx]) return true;
    }
    return false;
}

/**
 * 自动填充若干格，从左上开始按行推进。
 * @returns {number[]} 被填充的格子索引
 */
function autoFill(g, count) {
    var filledNow = [];
    for (var i = 0; i < g.solution.length && filledNow.length < count; i++) {
        if (g.filled[i] || g.solution[i] < 0) continue;
        g.filled[i] = 1;
        g.filledCount++;
        filledNow.push(i);
    }
    return filledNow;
}

function reset(g) {
    g.filled = new Uint8Array(g.solution.length);
    g.filledCount = 0;
}

module.exports = {
    REASON: REASON,
    create: create,
    fill: fill,
    isDone: isDone,
    progress: progress,
    remainingByColor: remainingByColor,
    indexesOfColor: indexesOfColor,
    nextHint: nextHint,
    autoFill: autoFill,
    reset: reset
};
