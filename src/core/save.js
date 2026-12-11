'use strict';

var storage = require('../platform/storage.js');
var config = require('../config.js');

/**
 * 存档。首版只做本地，不做云存档。
 *
 * 结构：
 * {
 *   version: 1,
 *   coins: 0,
 *   levels: { '001': { done:true, bestMs:0, bestMoves:0, plays:1 } },
 *   settings: { hintDots:true, sound:true, vibrate:true },
 *   stats: { totalFilled:0, totalAds:0, totalWins:0 },
 *   lastLevelIndex: 0
 * }
 */

function defaults() {
    return {
        version: 1,
        coins: 0,
        levels: {},
        settings: {
            hintDots: config.gameplay.hintDotsDefault,
            sound: true,
            vibrate: true
        },
        stats: { totalFilled: 0, totalAds: 0, totalWins: 0 },
        lastLevelIndex: 0,
        createdAt: Date.now()
    };
}

var _cache = null;

function load() {
    if (_cache) return _cache;
    var saved = storage.read(config.storageKey, null);
    var base = defaults();
    if (saved && typeof saved === 'object') {
        _cache = migrate(base, saved);
    } else {
        _cache = base;
    }
    return _cache;
}

/** 只合并已知字段，防止脏数据让游戏炸掉 */
function migrate(base, saved) {
    base.version = 1;
    base.coins = typeof saved.coins === 'number' ? saved.coins : 0;
    base.levels = saved.levels && typeof saved.levels === 'object' ? saved.levels : {};
    base.stats = Object.assign(base.stats, saved.stats || {});
    base.settings = Object.assign(base.settings, saved.settings || {});
    base.lastLevelIndex = typeof saved.lastLevelIndex === 'number' ? saved.lastLevelIndex : 0;
    base.createdAt = saved.createdAt || Date.now();
    return base;
}

function save() {
    if (!_cache) return false;
    return storage.write(config.storageKey, _cache);
}

function get() {
    return load();
}

function getLevel(id) {
    return load().levels[String(id)] || null;
}

function isDone(id) {
    var rec = getLevel(id);
    return !!(rec && rec.done);
}

function doneCount() {
    var s = load();
    var n = 0;
    for (var k in s.levels) {
        if (s.levels[k] && s.levels[k].done) n++;
    }
    return n;
}

/**
 * 记录一次通关。
 * @returns {{firstClear:boolean, bestMs:boolean}}
 */
function recordWin(id, ms, moves) {
    var s = load();
    var key = String(id);
    var rec = s.levels[key] || { done: false, bestMs: 0, bestMoves: 0, plays: 0 };

    var firstClear = !rec.done;
    var bestMs = !rec.bestMs || ms < rec.bestMs;

    rec.done = true;
    rec.plays = (rec.plays || 0) + 1;
    rec.bestMs = bestMs ? ms : rec.bestMs;
    rec.bestMoves = !rec.bestMoves || moves < rec.bestMoves ? moves : rec.bestMoves;
    s.levels[key] = rec;

    s.stats.totalWins = (s.stats.totalWins || 0) + 1;
    save();
    return { firstClear: firstClear, bestMs: bestMs };
}

function addCoins(n) {
    var s = load();
    s.coins = Math.max(0, (s.coins || 0) + n);
    save();
    return s.coins;
}

function addStat(key, n) {
    var s = load();
    s.stats[key] = (s.stats[key] || 0) + (n === undefined ? 1 : n);
    save();
}

function setSetting(key, value) {
    var s = load();
    s.settings[key] = value;
    save();
}

/** 清档（设置页用），注意不会删广告/统计之外的任何东西 */
function reset() {
    _cache = defaults();
    save();
    return _cache;
}

module.exports = {
    get: get,
    save: save,
    getLevel: getLevel,
    isDone: isDone,
    doneCount: doneCount,
    recordWin: recordWin,
    addCoins: addCoins,
    addStat: addStat,
    setSetting: setSetting,
    reset: reset
};
