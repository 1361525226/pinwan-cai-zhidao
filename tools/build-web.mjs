/**
 * 把抖音小游戏源码打成一个自包含的 HTML（浏览器里直接玩）。
 *
 * 为什么要这个：
 *   1. 活动要求"可正常打开的游戏体验链接"，小游戏审核/软著没下来之前拿不到正式链接；
 *   2. 浏览器版可以直接部署到静态站点，评委点开就玩；
 *   3. 同一份源码，靠 tt 适配层切换运行时，不维护两套代码。
 *
 * 运行：node tools/build-web.mjs
 * 产物：web/index.html（单文件，无外部依赖）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'web');

// ———————————————————— 收集模块 ————————————————————

function walk(dir, acc) {
    for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const stat = fs.statSync(full);
        if (stat.isDirectory()) {
            walk(full, acc);
        } else if (name.endsWith('.js')) {
            acc.push(full);
        }
    }
    return acc;
}

const files = [
    path.join(ROOT, 'game.js'),
    ...walk(path.join(ROOT, 'src'), []),
    ...walk(path.join(ROOT, 'levels'), [])
];

const defs = [];

for (const file of files) {
    const key = path.relative(ROOT, file).split(path.sep).join('/');
    const code = fs.readFileSync(file, 'utf8');
    // 'use strict' 在函数包裹里依然生效，无需剥离
    defs.push(
        `window.__defs[${JSON.stringify(key)}] = function (module, exports, require) {\n${code}\n};`
    );
}

// ———————————————————— 运行时壳 ————————————————————

const RUNTIME = `
(function () {
    'use strict';

    var __defs = window.__defs = window.__defs || {};
    var __cache = {};

    function normalize(from, request) {
        if (request.charAt(0) !== '.') return null;
        var base = from.split('/');
        base.pop();
        var parts = request.split('/');
        for (var i = 0; i < parts.length; i++) {
            var p = parts[i];
            if (p === '.' || p === '') continue;
            if (p === '..') base.pop();
            else base.push(p);
        }
        var joined = base.join('/');
        if (!/\\.js$/.test(joined)) joined += '.js';
        return joined;
    }

    function __require(from, request) {
        var key = normalize(from, request);
        if (!key || !__defs[key]) {
            throw new Error('模块未打包: ' + request + ' (from ' + from + ')');
        }
        if (__cache[key]) return __cache[key].exports;
        var mod = { exports: {} };
        __cache[key] = mod;
        __defs[key](mod, mod.exports, function (req) { return __require(key, req); });
        return mod.exports;
    }

    // ———————————— 浏览器版 tt 适配层 ————————————

    var toastEl = null;
    var toastTimer = 0;
    function toast(opts) {
        var text = typeof opts === 'string' ? opts : (opts && opts.title);
        if (!text) return;
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.style.cssText = 'position:fixed;left:50%;top:38%;transform:translate(-50%,-50%);' +
                'max-width:76vw;padding:12px 18px;border-radius:10px;background:rgba(24,24,30,.86);' +
                'color:#fff;font:14px/1.5 -apple-system,"PingFang SC",sans-serif;text-align:center;' +
                'z-index:99;opacity:0;transition:opacity .18s;pointer-events:none;';
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = text;
        toastEl.style.opacity = '1';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { toastEl.style.opacity = '0'; }, 1600);
    }

    var mainCanvas = null;
    var showCbs = [];
    var hideCbs = [];

    function viewport() {
        return {
            w: document.documentElement.clientWidth,
            h: document.documentElement.clientHeight
        };
    }

    var touch = { start: [], move: [], end: [], cancel: [] };

    function evt(type) {
        return function (e) {
            var t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
            var point = { identifier: 0, clientX: t.clientX, clientY: t.clientY };
            var payload = { touches: [point], changedTouches: [point], timeStamp: e.timeStamp };
            var list = touch[type];
            for (var i = 0; i < list.length; i++) list[i](payload);
            if (type !== 'move') e.preventDefault();
        };
    }

    window.tt = {
        getSystemInfoSync: function () {
            var v = viewport();
            return {
                windowWidth: v.w,
                windowHeight: v.h,
                screenWidth: v.w,
                screenHeight: v.h,
                pixelRatio: window.devicePixelRatio || 1,
                statusBarHeight: 20,
                platform: 'devtools',   // 让广告走沙盒放行，演示时不卡流程
                safeArea: { top: 0, bottom: v.h, left: 0, right: v.w, width: v.w, height: v.h }
            };
        },

        createCanvas: function () {
            var canvas = document.createElement('canvas');
            if (!mainCanvas) {
                mainCanvas = canvas;
                canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';
                document.getElementById('stage').appendChild(canvas);
                canvas.addEventListener('touchstart', evt('start'), { passive: false });
                canvas.addEventListener('touchmove', evt('move'), { passive: false });
                canvas.addEventListener('touchend', evt('end'), { passive: false });
                canvas.addEventListener('touchcancel', evt('cancel'), { passive: false });
                // 桌面浏览器：鼠标也当手指
                var mouse = false;
                canvas.addEventListener('mousedown', function (e) {
                    mouse = true;
                    var p = { identifier: 0, clientX: e.clientX, clientY: e.clientY };
                    var payload = { touches: [p], changedTouches: [p], timeStamp: e.timeStamp };
                    touch.start.forEach(function (cb) { cb(payload); });
                });
                canvas.addEventListener('mousemove', function (e) {
                    if (!mouse) return;
                    var p = { identifier: 0, clientX: e.clientX, clientY: e.clientY };
                    var payload = { touches: [p], changedTouches: [p], timeStamp: e.timeStamp };
                    touch.move.forEach(function (cb) { cb(payload); });
                });
                window.addEventListener('mouseup', function (e) {
                    if (!mouse) return;
                    mouse = false;
                    var p = { identifier: 0, clientX: e.clientX, clientY: e.clientY };
                    var payload = { touches: [p], changedTouches: [p], timeStamp: e.timeStamp };
                    touch.end.forEach(function (cb) { cb(payload); });
                });
            }
            return canvas;
        },

        setStorageSync: function (k, v) {
            try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
        },
        getStorageSync: function (k) {
            try {
                var raw = localStorage.getItem(k);
                return raw === null ? '' : JSON.parse(raw);
            } catch (e) { return ''; }
        },
        removeStorageSync: function (k) {
            try { localStorage.removeItem(k); } catch (e) {}
        },

        showToast: toast,
        vibrateShort: function () { if (navigator.vibrate) navigator.vibrate(12); },
        shareAppMessage: function () { toast({ title: '分享请在小游戏内使用' }); },
        showShareMenu: function () {},

        onTouchStart: function (cb) { touch.start.push(cb); },
        onTouchMove: function (cb) { touch.move.push(cb); },
        onTouchEnd: function (cb) { touch.end.push(cb); },
        onTouchCancel: function (cb) { touch.cancel.push(cb); },
        onShow: function (cb) { showCbs.push(cb); },
        onHide: function (cb) { hideCbs.push(cb); }
    };

    document.addEventListener('visibilitychange', function () {
        var list = document.hidden ? hideCbs : showCbs;
        for (var i = 0; i < list.length; i++) list[i]();
    });

    window.addEventListener('resize', function () {
        var v = viewport();
        if (!mainCanvas) return;
        mainCanvas.style.width = v.w + 'px';
        mainCanvas.style.height = v.h + 'px';
    });

    window.__require = __require;
})();
`;

const HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="theme-color" content="#F4F0E6">
<title>拼完才知道 · 抖音小游戏</title>
<style>
  html,body{margin:0;padding:0;height:100%;background:#F4F0E6;overflow:hidden;
    -webkit-tap-highlight-color:transparent;overscroll-behavior:none;}
  #stage{position:fixed;inset:0;}
  #hint{position:fixed;left:0;right:0;bottom:72px;text-align:center;font:11px/1.4 -apple-system,"PingFang SC",sans-serif;
    color:#B4B2BE;pointer-events:none;z-index:5;}
</style>
</head>
<body>
<div id="stage"></div>
<div id="hint">拖拽连填 · 三种颜色拼完揭晓</div>
<script>
${RUNTIME}
</script>
<script>
(function () {
${defs.join('\n\n')}

    window.__require('game.js', './game.js');
})();
</script>
</body>
</html>
`;

fs.mkdirSync(OUT_DIR, { recursive: true });
const outFile = path.join(OUT_DIR, 'index.html');
fs.writeFileSync(outFile, HTML, 'utf8');

const kb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log(`已生成 ${path.relative(ROOT, outFile)}（${kb} KB，打包 ${defs.length} 个模块）`);
