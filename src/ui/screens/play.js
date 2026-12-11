'use strict';

var theme = require('../../render/theme.js');
var w = require('../widgets.js');
var config = require('../../config.js');
var platform = require('../../platform/tt.js');
var sessionKit = require('../../core/session.js');
var gridKit = require('../../core/grid.js');
var GridRenderer = require('../../render/grid-renderer.js');

/**
 * 主玩法屏：网格 + 调色盘 + 工具栏。
 */
module.exports = function (app) {
    var s = null;              // 当前会话
    var renderer = null;
    var layoutRects = null;

    var dragging = false;
    var lastCell = -1;
    var banner = { text: '', until: 0 };
    var lastSecond = -1;
    var finishing = false;
    var settleTimer = 0;

    // ———————————————————— 布局 ————————————————————

    function computeLayout() {
        var pad = theme.space.page;
        var topY = app.safeTop + 8;

        var back = { x: 10, y: topY, w: 44, h: 32 };
        var timerW = 62;
        var barX = back.x + back.w + 8;
        var bar = { x: barX, y: topY + 13, w: Math.max(40, app.W - barX - pad - timerW), h: 6 };
        var timer = { x: app.W - pad - timerW, y: topY, w: timerW, h: 32 };

        var gridTop = topY + back.h + 16;
        var toolbarY = app.H - app.safeBottom - 56;
        var reserve = 176;   // 调色盘 + 工具栏预留
        var side = Math.min(app.W - pad * 2, app.H - gridTop - app.safeBottom - reserve);
        side = Math.max(140, side);

        var gridRect = { x: (app.W - side) / 2, y: gridTop, w: side, h: side };

        var paletteTop = gridRect.y + side + 16;
        var paletteAvail = toolbarY - 10 - paletteTop;

        var n = s.level.palette.length;
        if (!s.hintDots) n += 1;   // 神秘模式多一个"显示颜色"按钮位
        var sw = 40;
        var gap = 10;
        var cols = Math.max(1, Math.floor((app.W - pad * 2 + gap) / (sw + gap)));
        var rows = Math.ceil(n / cols);

        // 一行装不下就缩色块
        while (rows * (sw + gap) > paletteAvail && sw > 26 && cols > 1) {
            sw -= 4;
            cols = Math.max(1, Math.floor((app.W - pad * 2 + gap) / (sw + gap)));
            rows = Math.ceil(n / cols);
        }

        var paletteRect = { x: pad, y: paletteTop, w: app.W - pad * 2, h: rows * (sw + gap) };

        var btnW = (app.W - pad * 2 - 20) / 3;
        var toolbar = {
            y: toolbarY,
            h: 44,
            hint: { x: pad, y: toolbarY, w: btnW, h: 44 },
            auto: { x: pad + btnW + 10, y: toolbarY, w: btnW, h: 44 },
            reset: { x: pad + (btnW + 10) * 2, y: toolbarY, w: btnW, h: 44 }
        };

        layoutRects = {
            back: back, bar: bar, timer: timer,
            grid: gridRect, palette: paletteRect,
            swatch: sw, gap: gap, cols: cols,
            toolbar: toolbar
        };

        renderer.layout(gridRect, app.dpr);
        renderer.paintFilled(s.grid);
    }

    function swatchRect(i) {
        var L = layoutRects;
        var col = i % L.cols;
        var row = (i / L.cols) | 0;
        return {
            x: L.palette.x + col * (L.swatch + L.gap),
            y: L.palette.y + row * (L.swatch + L.gap),
            w: L.swatch,
            h: L.swatch
        };
    }

    // ———————————————————— 状态 ————————————————————

    function remaining() {
        return gridKit.remainingByColor(s.grid);
    }

    function firstPlayableColor(rem) {
        for (var i = 0; i < rem.length; i++) {
            if (rem[i] > 0) return i;
        }
        return 0;
    }

    function selectColor(index) {
        s.selectedColor = index;
        renderer.setSelected(index);
        app.invalidate();
    }

    // ———————————————————— 玩法动作 ————————————————————

    function fillAt(p) {
        if (!s || finishing) return;
        var idx = renderer.hitTest(p.x, p.y);
        if (idx < 0) return;
        if (idx === lastCell) return;
        lastCell = idx;

        var res = gridKit.fill(s.grid, idx, s.selectedColor);

        if (res.ok) {
            renderer.paintCell(s.grid, idx);
            s.moves++;
            if (app.save.get().settings.vibrate) platform.vibrateShort('light');

            // 选中的颜色填完了，自动跳到下一个还有剩余的颜色
            var rem = remaining();
            if (rem[s.selectedColor] === 0) {
                selectColor(firstPlayableColor(rem));
            }

            checkReveal();
            if (res.done) complete();
            app.invalidate();
        } else if (res.reason === gridKit.REASON.WRONG) {
            renderer.flash(idx);
            s.wrong++;
            if (app.save.get().settings.vibrate) platform.vibrateShort('medium');
            app.invalidate();
        }
    }

    function checkReveal() {
        var stage = sessionKit.checkReveal(s);
        if (!stage) return;
        var pct = Math.round(gridKit.progress(s.grid) * 100);
        if (s.revealStage === 1) {
            banner = { text: pct + '% · 好像看出点什么了', until: Date.now() + 1500 };
        } else if (s.revealStage === 2) {
            banner = { text: pct + '% · 猜到了吗？', until: Date.now() + 1500 };
        } else {
            banner = { text: '100% · 全部拼完！', until: Date.now() + 1800 };
        }
    }

    function complete() {
        if (finishing) return;
        finishing = true;
        sessionKit.finish(s);

        var ms = sessionKit.elapsedMs(s);
        var rec = app.save.recordWin(s.level.id, ms, s.moves);
        var coins = rec.firstClear ? 20 : 8;
        app.save.addCoins(coins);
        app.save.addStat('totalFilled', s.grid.total);

        // 记住定时器，用户中途返回首页时要能取消（否则会被强行拉回结算页）
        settleTimer = setTimeout(function () {
            settleTimer = 0;
            app.go('settle', {
                level: s.level,
                ms: ms,
                moves: s.moves,
                wrong: s.wrong,
                coins: coins,
                firstClear: rec.firstClear,
                fromIndex: s._index
            });
        }, 1200);
    }

    function doHint() {
        if (finishing) return;
        if (s.adUsed.hint) {
            app.toast('这张图的提示已经用过了');
            return;
        }
        app.ads.showRewarded('hint').then(function (r) {
            if (!r || !r.ok) return;
            s.adUsed.hint = true;

            var idx = gridKit.nextHint(s.grid);
            if (idx < 0) return;

            var need = s.grid.solution[idx];
            selectColor(need);
            renderer.flash(idx, 1400, '245,166,35');
            app.invalidate();
        });
    }

    function doAutoFill() {
        if (finishing) return;
        if (s.adUsed.autoFill) {
            app.toast('这张图的机会已经用过了');
            return;
        }
        app.ads.showRewarded('autoFill').then(function (r) {
            if (!r || !r.ok) return;
            s.adUsed.autoFill = true;

            var idxs = gridKit.autoFill(s.grid, config.gameplay.autoFillCount);
            for (var i = 0; i < idxs.length; i++) {
                renderer.paintCell(s.grid, idxs[i]);
                renderer.flash(idxs[i], 900, '76,125,240');
            }
            checkReveal();
            if (gridKit.isDone(s.grid)) complete();
            app.invalidate();
        });
    }

    function doRevealDots() {
        app.ads.showRewarded('revealDots').then(function (r) {
            if (!r || !r.ok) return;
            s.hintDots = true;
            renderer.hintDots = true;
            computeLayout();   // 重建底图
            app.invalidate();
        });
    }

    function doReset() {
        gridKit.reset(s.grid);
        s.moves = 0;
        s.wrong = 0;
        s.startedAt = Date.now();
        s.revealStage = 0;
        renderingReset();
        app.invalidate();
    }

    function renderingReset() {
        renderer.layout(layoutRects.grid, app.dpr);
        renderer.paintFilled(s.grid);
        selectColor(firstPlayableColor(remaining()));
    }

    // ———————————————————— 屏幕接口 ————————————————————

    return {
        needsFrames: false,

        enter: function (args) {
            var index = args && typeof args.index === 'number' ? args.index : 0;

            // 关卡文件全部解析失败时不要崩，退回首页
            if (!app.levels.length) {
                s = null;
                app.toast('关卡数据加载失败');
                app.go('home');
                return;
            }

            if (index < 0) index = 0;
            if (index >= app.levels.length) index = app.levels.length - 1;

            var level = app.levels[index];
            var settings = app.save.get().settings;

            s = sessionKit.create(level, { hintDots: settings.hintDots });
            s._index = index;

            renderer = new GridRenderer(level, { hintDots: s.hintDots, dpr: app.dpr });

            dragging = false;
            lastCell = -1;
            finishing = false;
            lastSecond = -1;
            settleTimer = 0;
            banner = { text: '', until: 0 };

            computeLayout();
            selectColor(firstPlayableColor(remaining()));
            app.invalidate();
        },

        leave: function () {
            dragging = false;
            if (settleTimer) {
                clearTimeout(settleTimer);
                settleTimer = 0;
            }
            if (s) sessionKit.pause(s);
        },

        // 切后台暂停计时，避免"用时"把挂机时间也算进去
        onHide: function () {
            if (s) sessionKit.pause(s);
        },

        onShow: function () {
            if (s) sessionKit.resume(s);
            app.invalidate();
        },

        onTick: function (t) {
            if (!s) return;

            var animating = banner.until > t;
            this.needsFrames = animating;

            var sec = Math.floor(sessionKit.elapsedMs(s) / 1000);
            if (sec !== lastSecond) {
                lastSecond = sec;
                app.invalidate();
            }
        },

        draw: function (ctx, t) {
            if (!s || !layoutRects) return;

            var L = layoutRects;
            var s_ = s;
            var pct = Math.round(gridKit.progress(s_.grid) * 100);

            // —— 顶栏 ——
            w.text(ctx, '‹ 返回', L.back.x + 4, L.back.y + L.back.h / 2, {
                font: theme.font.body, color: theme.color.sub
            });
            w.progressBar(ctx, L.bar, gridKit.progress(s_.grid), theme.color.accent);
            w.text(ctx, w.formatTime(sessionKit.elapsedMs(s_)), L.timer.x + L.timer.w, L.timer.y + L.timer.h / 2, {
                font: theme.font.num, align: 'right', color: theme.color.text
            });
            w.text(ctx, pct + '%', L.bar.x, L.bar.y + 20, {
                font: theme.font.small, color: theme.color.sub
            });

            // —— 网格 ——
            renderer.draw(ctx, s_.grid, t);

            // —— 调色盘 ——
            var rem = remaining();
            for (var i = 0; i < s_.level.palette.length; i++) {
                drawSwatch(ctx, swatchRect(i), i, rem[i]);
            }
            if (!s_.hintDots) {
                var r = swatchRect(s_.level.palette.length);
                w.button(ctx, r, '显色', {
                    style: 'ghost', font: theme.font.small, radius: 10, badge: 'AD'
                });
            }

            // —— 工具栏 ——
            w.button(ctx, L.toolbar.hint, s_.adUsed.hint ? '提示已用' : '提示', {
                style: s_.adUsed.hint ? 'ghost' : 'primary',
                badge: s_.adUsed.hint ? '' : 'AD',
                disabled: s_.adUsed.hint
            });
            w.button(ctx, L.toolbar.auto, s_.adUsed.autoFill ? '补豆已用' : '补 5 颗', {
                style: s_.adUsed.autoFill ? 'ghost' : 'primary',
                badge: s_.adUsed.autoFill ? '' : 'AD',
                disabled: s_.adUsed.autoFill
            });
            w.button(ctx, L.toolbar.reset, '重来', { style: 'ghost' });

            // —— 揭晓横幅 ——
            if (banner.until > t) {
                var alpha = Math.min(1, (banner.until - t) / 320);
                var bw = Math.min(app.W - 64, 300);
                var bh = 44;
                var bx = (app.W - bw) / 2;
                var by = L.grid.y + L.grid.h / 2 - bh / 2;
                ctx.save();
                ctx.globalAlpha = alpha;
                w.fillRoundRect(ctx, bx, by, bw, bh, 22, 'rgba(24,24,30,0.82)');
                w.text(ctx, banner.text, app.W / 2, by + bh / 2 + 0.5, {
                    font: theme.font.num, align: 'center', color: '#FFFFFF'
                });
                ctx.restore();
            }
        },

        onTouchStart: function (p) {
            if (!s || !layoutRects) return;

            if (w.hit(layoutRects.back, p.x, p.y)) {
                app.go('home');
                return;
            }

            if (w.hit(layoutRects.toolbar.hint, p.x, p.y)) { doHint(); return; }
            if (w.hit(layoutRects.toolbar.auto, p.x, p.y)) { doAutoFill(); return; }
            if (w.hit(layoutRects.toolbar.reset, p.x, p.y)) { doReset(); return; }

            // 调色盘
            var n = s.level.palette.length;
            for (var i = 0; i < n; i++) {
                if (w.hit(swatchRect(i), p.x, p.y)) {
                    selectColor(i);
                    return;
                }
            }
            if (!s.hintDots && w.hit(swatchRect(n), p.x, p.y)) {
                doRevealDots();
                return;
            }

            // 网格：按下即开始拖拽填色
            if (renderer.hitTest(p.x, p.y) >= 0) {
                dragging = true;
                lastCell = -1;
                fillAt(p);
            }
        },

        onTouchMove: function (p) {
            if (!dragging || !config.gameplay.dragFill) return;
            fillAt(p);
        },

        onTouchEnd: function () {
            dragging = false;
            lastCell = -1;
        }
    };

    function drawSwatch(ctx, rect, index, left) {
        var color = s.level.palette[index];
        var selected = s.selectedColor === index;
        var empty = left <= 0;

        if (selected) {
            w.roundRectPath(ctx, rect.x - 3, rect.y - 3, rect.w + 6, rect.h + 6, (rect.w + 6) / 2 + 2);
            ctx.strokeStyle = theme.color.accent;
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w / 2 - 1, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        if (empty) {
            ctx.beginPath();
            ctx.arc(rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w / 2 - 1, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,255,255,0.72)';
            ctx.fill();
        }

        // 剩余数量角标
        if (left > 0) {
            ctx.beginPath();
            ctx.arc(rect.x + rect.w - 4, rect.y + rect.h - 4, 8, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fill();
            w.text(ctx, String(left), rect.x + rect.w - 4, rect.y + rect.h - 3.5, {
                font: '9px sans-serif', align: 'center', color: '#FFFFFF'
            });
        }
    }
};
