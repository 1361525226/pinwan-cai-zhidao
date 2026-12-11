'use strict';

/**
 * 自测（无需抖音开发者工具，也不需要画布库）：
 *   node test/run.js
 *
 * 两部分：
 *   A. 纯逻辑单测：关卡解析、网格规则、揭晓阈值、存档
 *   B. 冒烟测试：用假的 tt + 假 canvas 启动整个游戏，模拟手指把第一张图拼完，
 *      验证 首页 → 玩法 → 结算 全链路不报错
 */

var assert = require('node:assert');

// ———————————————————— 假平台环境 ————————————————————

var rafCb = null;
global.requestAnimationFrame = function (cb) {
    rafCb = cb;
    return 1;
};

function createFakeCtx(canvas) {
    var ctx = {
        canvas: canvas,
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        font: '15px sans-serif',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        globalAlpha: 1,
        shadowColor: 'transparent',
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        texts: []
    };
    var noop = function () {};
    [
        'clearRect', 'fillRect', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'arcTo',
        'rect', 'fill', 'stroke', 'clip', 'save', 'restore', 'drawImage', 'setTransform',
        'scale', 'translate', 'strokeRect', 'quadraticCurveTo', 'bezierCurveTo', 'putImageData'
    ].forEach(function (m) { ctx[m] = noop; });

    ctx.fillText = function (s) { ctx.texts.push(String(s)); };
    ctx.measureText = function (s) { return { width: String(s).length * 7 }; };
    return ctx;
}

var mainCanvas = null;
var storageMap = Object.create(null);
var touchHandlers = { start: [], move: [], end: [], cancel: [] };

global.tt = {
    getSystemInfoSync: function () {
        return {
            windowWidth: 375,
            windowHeight: 812,
            screenWidth: 375,
            screenHeight: 812,
            pixelRatio: 2,
            statusBarHeight: 44,
            platform: 'devtools',
            safeArea: { top: 44, bottom: 778, left: 0, right: 375, width: 375, height: 734 }
        };
    },
    createCanvas: function () {
        var canvas = { width: 0, height: 0, _ctx: null };
        canvas.getContext = function () {
            if (!canvas._ctx) canvas._ctx = createFakeCtx(canvas);
            return canvas._ctx;
        };
        if (!mainCanvas) mainCanvas = canvas;
        return canvas;
    },
    setStorageSync: function (k, v) { storageMap[k] = v; },
    getStorageSync: function (k) { return k in storageMap ? storageMap[k] : ''; },
    removeStorageSync: function (k) { delete storageMap[k]; },
    showToast: function () {},
    vibrateShort: function () {},
    shareAppMessage: function () {},
    showShareMenu: function () {},
    onTouchStart: function (cb) { touchHandlers.start.push(cb); },
    onTouchMove: function (cb) { touchHandlers.move.push(cb); },
    onTouchEnd: function (cb) { touchHandlers.end.push(cb); },
    onTouchCancel: function (cb) { touchHandlers.cancel.push(cb); }
};

// ———————————————————— 断言辅助 ————————————————————

var passed = 0;
var failed = 0;

function test(name, fn) {
    try {
        fn();
        passed++;
        console.log('  ok   ' + name);
    } catch (e) {
        failed++;
        console.log('  FAIL ' + name);
        console.log('       ' + (e && e.message));
    }
}

function section(title) {
    console.log('\n' + title);
}

function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
}

function pump(times) {
    var n = times || 1;
    for (var i = 0; i < n; i++) {
        if (!rafCb) break;
        var cb = rafCb;
        rafCb = null;
        cb();
    }
}

function lastTexts() {
    return mainCanvas && mainCanvas._ctx ? mainCanvas._ctx.texts.slice() : [];
}

function clearTexts() {
    if (mainCanvas && mainCanvas._ctx) mainCanvas._ctx.texts.length = 0;
}

function fire(type, x, y) {
    var ev = {
        touches: [{ identifier: 0, clientX: x, clientY: y }],
        changedTouches: [{ identifier: 0, clientX: x, clientY: y }],
        timeStamp: Date.now()
    };
    var list = touchHandlers[type] || [];
    for (var i = 0; i < list.length; i++) list[i](ev);
}

function tap(x, y) {
    fire('start', x, y);
    fire('end', x, y);
}

// ———————————————————— A. 纯逻辑 ————————————————————

async function run() {
    var levelKit = require('../src/core/level.js');
    var gridKit = require('../src/core/grid.js');
    var sessionKit = require('../src/core/session.js');
    var saveKit = require('../src/core/save.js');

    section('A. 纯逻辑');

    var rawLevel = {
        id: 't1',
        name: '测试',
        size: 4,
        palette: ['#000000', '#FFFFFF'],
        grid: '0011' + '0011' + '1100' + '1100'
    };

    test('关卡解析：正常解析并统计格子数', function () {
        var lv = levelKit.parse(rawLevel);
        assert.strictEqual(lv.size, 4);
        assert.strictEqual(lv.total, 16);
        assert.deepStrictEqual(lv.countsByColor, [8, 8]);
        assert.strictEqual(lv.cells[0], 0);
        assert.strictEqual(lv.cells[2], 1);
    });

    test('关卡解析：grid 长度不符要报错', function () {
        var bad = Object.assign({}, rawLevel, { grid: '001' });
        assert.throws(function () { levelKit.parse(bad); }, /grid 长度/);
    });

    test('关卡解析：字符超出调色板要报错', function () {
        var bad = Object.assign({}, rawLevel, { grid: '2233' + '0000' + '0000' + '0000' });
        assert.throws(function () { levelKit.parse(bad); }, /palette/);
    });

    test('关卡解析：. 表示空格子', function () {
        var lv = levelKit.parse(Object.assign({}, rawLevel, { grid: '..11' + '0011' + '1100' + '1100' }));
        assert.strictEqual(lv.cells[0], -1);
        assert.strictEqual(lv.total, 14);
    });

    test('网格：颜色对了才落子', function () {
        var lv = levelKit.parse(rawLevel);
        var g = gridKit.create(lv);
        assert.strictEqual(g.total, 16);

        var wrong = gridKit.fill(g, 0, 1);
        assert.strictEqual(wrong.ok, false);
        assert.strictEqual(wrong.reason, gridKit.REASON.WRONG);
        assert.strictEqual(g.filledCount, 0);

        var ok = gridKit.fill(g, 0, 0);
        assert.strictEqual(ok.ok, true);
        assert.strictEqual(g.filledCount, 1);

        var again = gridKit.fill(g, 0, 0);
        assert.strictEqual(again.reason, gridKit.REASON.FILLED);
    });

    test('网格：空格子不能落子', function () {
        var lv = levelKit.parse(Object.assign({}, rawLevel, { grid: '..11' + '0011' + '1100' + '1100' }));
        var g = gridKit.create(lv);
        assert.strictEqual(gridKit.fill(g, 0, 0).reason, gridKit.REASON.BEADLESS);
    });

    test('网格：填满即通关', function () {
        var lv = levelKit.parse(rawLevel);
        var g = gridKit.create(lv);
        for (var i = 0; i < 16; i++) gridKit.fill(g, i, lv.cells[i]);
        assert.strictEqual(gridKit.isDone(g), true);
        assert.strictEqual(gridKit.progress(g), 1);
        assert.strictEqual(gridKit.fill(g, 0, 0).reason, gridKit.REASON.DONE);
    });

    test('网格：remainingByColor 正确递减', function () {
        var lv = levelKit.parse(rawLevel);
        var g = gridKit.create(lv);
        gridKit.fill(g, 0, 0);
        gridKit.fill(g, 2, 1);
        var rem = gridKit.remainingByColor(g);
        assert.strictEqual(rem[0], 7);
        assert.strictEqual(rem[1], 7);
    });

    test('网格：autoFill 只填指定数量', function () {
        var lv = levelKit.parse(rawLevel);
        var g = gridKit.create(lv);
        var filled = gridKit.autoFill(g, 5);
        assert.strictEqual(filled.length, 5);
        assert.strictEqual(g.filledCount, 5);
    });

    test('网格：nextHint 不返回已填/空格子', function () {
        var lv = levelKit.parse(rawLevel);
        var g = gridKit.create(lv);
        for (var i = 0; i < 16; i++) {
            if (i === 5) continue;
            gridKit.fill(g, i, lv.cells[i]);
        }
        assert.strictEqual(gridKit.nextHint(g), 5);
    });

    test('揭晓：30% / 60% / 100% 分段触发', function () {
        var lv = levelKit.parse(rawLevel);
        var s = sessionKit.create(lv, { hintDots: true });
        assert.strictEqual(s.revealStage, 0);
        assert.strictEqual(sessionKit.checkReveal(s), 0);

        gridKit.autoFill(s.grid, 5);      // 31%
        assert.strictEqual(sessionKit.checkReveal(s), 1);
        assert.strictEqual(s.revealStage, 1);
        // 同一阶段不重复触发
        assert.strictEqual(sessionKit.checkReveal(s), 0);

        gridKit.autoFill(s.grid, 5);      // 62%
        assert.strictEqual(sessionKit.checkReveal(s), 2);

        gridKit.autoFill(s.grid, 6);      // 100%
        assert.strictEqual(sessionKit.checkReveal(s), 3);
    });

    test('存档：记账、通关记录、金币累加', function () {
        saveKit.reset();
        assert.strictEqual(saveKit.doneCount(), 0);

        var r1 = saveKit.recordWin('t1', 65000, 40);
        assert.strictEqual(r1.firstClear, true);
        assert.strictEqual(saveKit.isDone('t1'), true);
        assert.strictEqual(saveKit.doneCount(), 1);

        var r2 = saveKit.recordWin('t1', 30000, 30);
        assert.strictEqual(r2.firstClear, false);

        assert.strictEqual(saveKit.getLevel('t1').bestMs, 30000);
        assert.strictEqual(saveKit.addCoins(20), 20);
        assert.strictEqual(saveKit.addCoins(-5), 15);
    });

    test('存档：脏数据不会让游戏崩', function () {
        var storage = require('../src/platform/storage.js');
        var config = require('../src/config.js');
        storage.write(config.storageKey, { coins: 'x', levels: 42, stats: null });
        // 清掉内存缓存，强制重新走 migrate
        delete require.cache[require.resolve('../src/core/save.js')];
        var fresh = require('../src/core/save.js');
        var s = fresh.get();
        assert.strictEqual(s.coins, 0);
        assert.deepStrictEqual(s.levels, {});
    });

    // ———————————————————— B. 冒烟 ————————————————————

    section('B. 冒烟（模拟真机操作）');

    storageMap = Object.create(null);
    delete require.cache[require.resolve('../src/core/save.js')];

    require('../game.js');
    // 游戏内部 require 的是清缓存后的新实例，这里拿同一个引用，否则断言看的是旧缓存
    saveKit = require('../src/core/save.js');
    pump(2);

    var texts = lastTexts();
    test('启动后进入首页并绘制标题', function () {
        assert.ok(texts.indexOf('拼完才知道') >= 0, '首页没画出来，实际文本: ' + texts.join('|'));
        assert.ok(texts.indexOf('继续拼豆') >= 0, '首页缺少"继续拼豆"按钮');
    });

    // 点"继续拼豆"
    var info = tt.getSystemInfoSync();
    var btnW = Math.min(280, info.windowWidth - 64);
    var continueY = info.windowHeight - 34 - 60 + 23;
    clearTexts();
    tap(info.windowWidth / 2, continueY);
    pump(2);

    texts = lastTexts();
    test('进入玩法屏，出现提示/补豆按钮和百分比', function () {
        assert.ok(texts.indexOf('提示') >= 0, '玩法屏没画出来，实际文本: ' + texts.join('|'));
        assert.ok(texts.indexOf('补 5 颗') >= 0 || texts.indexOf('补豆已用') >= 0);
        assert.ok(texts.some(function (t) { return /%$/.test(t); }), '没看到进度百分比');
    });

    // 在网格区域内扫点，把第一张图拼完
    var gridX = 16;
    var gridW = Math.min(info.windowWidth - 32, info.windowHeight - 100 - 34 - 176);
    var gridY = 100;
    var step = 5;
    var passes = 0;
    var maxPasses = 8;

    while (passes < maxPasses && !saveKit.isDone('001')) {
        passes++;
        for (var y = gridY + 2; y < gridY + gridW - 1; y += step) {
            for (var x = gridX + 2; x < gridX + gridW - 1; x += step) {
                tap(x, y);
            }
        }
        pump(1);
    }
    pump(2);

    test('扫点后第一关通关并写入存档', function () {
        assert.strictEqual(saveKit.isDone('001'), true, '没能拼完第一关（扫点 ' + passes + ' 轮）');
    });

    await sleep(1500);
    clearTexts();
    pump(4);

    texts = lastTexts();
    test('完成后进入结算屏并揭晓图案名', function () {
        assert.ok(texts.indexOf('拼完了！') >= 0, '没进结算屏，实际文本: ' + texts.join('|'));
        assert.ok(texts.indexOf('「爱心」') >= 0, '结算屏没揭晓图案名');
        assert.ok(texts.indexOf('分享我的作品') >= 0);
    });

    // 点"返回首页"
    var px = info.windowWidth / 2;
    clearTexts();
    var panelH = 436;
    var panelY = Math.max(44 + 10, (info.windowHeight - panelH) / 2 - 10);
    tap(px, panelY + 372 + 18);
    pump(2);

    texts = lastTexts();
    test('返回首页后显示已完成数与金币', function () {
        assert.ok(texts.indexOf('继续拼豆') >= 0 || texts.indexOf('再拼一遍') >= 0);
        assert.ok(texts.some(function (t) { return t.indexOf('已完成') === 0; }));
    });

    // ———————————————————— 汇总 ————————————————————

    console.log('\n——————————————');
    console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
    if (failed > 0) process.exitCode = 1;
}

run().catch(function (e) {
    console.error('测试运行异常：', e);
    process.exitCode = 1;
});
