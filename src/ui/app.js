'use strict';

var platform = require('../platform/tt.js');
var theme = require('../render/theme.js');
var save = require('../core/save.js');
var ads = require('../ads/ad-manager.js');
var levelLoader = require('../core/level.js');
var levelSource = require('../../levels/index.js');

/**
 * 应用外壳：画布、布局、输入、屏幕路由。
 *
 * 屏幕（screen）约定：
 *   enter(args)        进入
 *   leave()            离开
 *   draw(ctx, t)       绘制
 *   onTouchStart(p) / onTouchMove(p) / onTouchEnd(p)
 *   needsFrames        为 true 时有逐帧动画，RAF 会持续跑
 */

var canvas = null;
var ctx = null;

var app = {
    W: 0,
    H: 0,
    dpr: 1,
    safeTop: 0,
    safeBottom: 0,

    levels: [],
    save: save,
    ads: ads,

    go: null,
    invalidate: null,
    toast: null
};

var screens = {};
var current = null;
var dirty = true;
var lastTouch = { x: 0, y: 0 };

function relayout() {
    var info = platform.getSystemInfo();
    app.dpr = info.pixelRatio || 1;
    app.W = info.windowWidth;
    app.H = info.windowHeight;

    var safe = info.safeArea;
    app.safeTop = safe && typeof safe.top === 'number' ? safe.top : (info.statusBarHeight || 0);
    app.safeBottom = safe && typeof safe.bottom === 'number' ? Math.max(0, app.H - safe.bottom) : 0;
    // 部分机型顶部状态栏给的是 0，兜个底
    if (app.safeTop < 20) app.safeTop = 20;

    canvas.width = Math.round(app.W * app.dpr);
    canvas.height = Math.round(app.H * app.dpr);
    ctx = canvas.getContext('2d');
    ctx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
}

function frame() {
    var t = Date.now();
    if (current && current.onTick) current.onTick(t);
    if (dirty || (current && current.needsFrames)) {
        dirty = false;
        render(t);
    }
    requestAnimationFrame(frame);
}

function render(ts) {
    if (!ctx) return;
    ctx.clearRect(0, 0, app.W, app.H);
    ctx.fillStyle = theme.color.bg;
    ctx.fillRect(0, 0, app.W, app.H);
    if (current && current.draw) current.draw(ctx, ts);
}

function pointFromEvent(e) {
    var t = (e && e.changedTouches && e.changedTouches[0]) || (e && e.touches && e.touches[0]);
    if (!t) return null;
    return { x: t.clientX, y: t.clientY };
}

function bindInput() {
    platform.onTouchStart(function (e) {
        var p = pointFromEvent(e);
        if (!p || !current) return;
        lastTouch = p;
        if (current.onTouchStart) current.onTouchStart(p);
        dirty = true;
    });

    platform.onTouchMove(function (e) {
        var p = pointFromEvent(e);
        if (!p || !current || !current.onTouchMove) return;
        // 节流：同一格内移动不重复派发，减少无意义重绘
        if (Math.abs(p.x - lastTouch.x) < 2 && Math.abs(p.y - lastTouch.y) < 2) return;
        lastTouch = p;
        current.onTouchMove(p);
        dirty = true;
    });

    platform.onTouchEnd(function (e) {
        var p = pointFromEvent(e) || lastTouch;
        if (!current || !current.onTouchEnd) return;
        current.onTouchEnd(p);
        dirty = true;
    });

    platform.onTouchCancel(function () {
        if (current && current.onTouchEnd) current.onTouchEnd(lastTouch);
        dirty = true;
    });

    // 切后台时让当前屏幕自己处理（暂停计时、停动画）
    platform.onHide(function () {
        if (current && current.onHide) current.onHide();
    });
    platform.onShow(function () {
        if (current && current.onShow) current.onShow();
        dirty = true;
    });
}

function loadLevels() {
    var list = [];
    for (var i = 0; i < levelSource.length; i++) {
        try {
            list.push(levelLoader.parse(levelSource[i]));
        } catch (e) {
            console.error('[level] 解析失败', levelSource[i] && levelSource[i].id, e && e.message);
        }
    }
    return list;
}

function start() {
    canvas = platform.createCanvas();
    if (!canvas) {
        console.error('[app] 无法创建画布');
        return;
    }

    relayout();
    app.levels = loadLevels();

    // 屏幕注册（延迟 require，避免循环依赖）
    screens.home = require('./screens/home.js')(app);
    screens.play = require('./screens/play.js')(app);
    screens.settle = require('./screens/settle.js')(app);

    app.go = function (name, args) {
        var next = screens[name];
        if (!next) return;
        if (current && current.leave) current.leave();
        current = next;
        if (current.enter) current.enter(args || {});
        dirty = true;
    };

    app.invalidate = function () {
        dirty = true;
    };

    app.toast = function (title) {
        platform.showToast({ title: title, icon: 'none' });
    };

    bindInput();
    platform.showShareMenu();
    app.go('home');

    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(frame);
    } else {
        setInterval(frame, 16);
    }
}

module.exports = {
    start: start,
    app: app
};
