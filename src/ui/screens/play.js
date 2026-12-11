'use strict';

var theme = require('../../render/theme.js');
var bead = require('../../render/bead.js');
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
    var banner = { text: '', until: 0, at: 0 };
    var lastSecond = -1;
    var finishing = false;
    var settleTimer = 0;
    var paletteColors = [];    // 本关真正用到的颜色下标（0 颗的颜色不放出来）

    // ———————————————————— 布局 ————————————————————

    function computeLayout() {
        var pad = theme.space.page;
        var topY = app.safeTop + 8;

        var back = { x: 10, y: topY, w: 44, h: 32 };
        var timerW = 62;
        var barX = back.x + back.w + 8;
        var bar = { x: barX, y: topY + 12, w: Math.max(40, app.W - barX - pad - timerW), h: 8 };
        var timer = { x: app.W - pad - timerW, y: topY, w: timerW, h: 32 };

        var gridTop = topY + back.h + 16;
        var toolbarY = app.H - app.safeBottom - 56;
        var widthSide = app.W - pad * 2;

        // 从上往下排：板子 → 横幅槽 → 调色盘 → 揭晓里程条 → 工具栏
        var n = paletteColors.length;
        if (!s.hintDots) n += 1;   // 神秘模式多一个"显示颜色"按钮位

        var bannerSlot = { gap: 8, h: 40 };
        var bannerBlock = bannerSlot.gap + bannerSlot.h;
        var paletteGap = 14;
        var mileBlock = 18 + 54;   // 间距 + 高

        var sw = 46;
        var gap = 12;
        var cols = Math.max(1, Math.floor((widthSide + gap) / (sw + gap)));
        var rows = Math.ceil(n / cols);
        var paletteH = rows * (sw + gap);

        var bottomLimit = toolbarY - 10;
        var room = function () {
            return bottomLimit - gridTop - bannerBlock - paletteGap - paletteH - mileBlock;
        };
        var side = Math.max(140, Math.min(widthSide, room()));

        // 竖直空间不够：先缩色块，让板子吃满宽度
        while (room() < widthSide && sw > 30) {
            sw -= 4;
            cols = Math.max(1, Math.floor((widthSide + gap) / (sw + gap)));
            rows = Math.ceil(n / cols);
            paletteH = rows * (sw + gap);
            side = Math.max(140, Math.min(widthSide, room()));
        }

        // 还挤就先撤掉里程条
        var showMile = bottomLimit - (gridTop + side + bannerBlock + paletteGap + paletteH) >= mileBlock;
        if (!showMile) {
            mileBlock = 0;
            side = Math.max(140, Math.min(widthSide, room()));
        }

        var gridRect = { x: (app.W - side) / 2, y: gridTop, w: side, h: side };
        var bannerRect = {
            x: pad, y: gridRect.y + side + bannerSlot.gap,
            w: widthSide, h: bannerSlot.h
        };
        var paletteRect = {
            x: pad, y: bannerRect.y + bannerSlot.h + paletteGap,
            w: widthSide, h: paletteH
        };
        var mileRect = showMile ? {
            x: pad, y: paletteRect.y + paletteH + 18,
            w: widthSide, h: 54
        } : null;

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
            grid: gridRect, banner: bannerRect, palette: paletteRect, mile: mileRect,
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

    /** 本关实际用到的颜色（生图工具偶尔会留下 0 颗的颜色，不放出来占位） */
    function buildPaletteColors() {
        paletteColors = [];
        var counts = s.level.countsByColor;
        for (var i = 0; i < counts.length; i++) {
            if (counts[i] > 0) paletteColors.push(i);
        }
        if (!paletteColors.length) paletteColors.push(0);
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
            renderer.popCell(idx, Date.now());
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
        var now = Date.now();
        if (s.revealStage === 1) {
            banner = { text: pct + '% · 好像看出点什么了', until: now + 1500, at: now };
        } else if (s.revealStage === 2) {
            banner = { text: pct + '% · 猜到了吗？', until: now + 1500, at: now };
        } else {
            banner = { text: '100% · 全部拼完！', until: now + 1800, at: now };
        }
    }

    function complete() {
        if (finishing) return;
        finishing = true;
        sessionKit.finish(s);
        renderer.celebrate(Date.now());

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
            var now = Date.now();
            for (var i = 0; i < idxs.length; i++) {
                renderer.popCell(idxs[i], now, i * 55);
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
            buildPaletteColors();

            renderer = new GridRenderer(level, { hintDots: s.hintDots, dpr: app.dpr });

            dragging = false;
            lastCell = -1;
            finishing = false;
            lastSecond = -1;
            settleTimer = 0;
            banner = { text: '', until: 0, at: 0 };
            this.needsFrames = false;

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

            // 落子动画播完的豆子在这里提交进 ink 层
            renderer.step(t);

            var animating = banner.until > t || renderer.busy(t);
            if (animating !== this.needsFrames) app.invalidate();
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

            // —— 网格（外面套一层"拼豆板"） ——
            var bp = theme.space.boardPad;
            w.plate(ctx, {
                x: L.grid.x - bp, y: L.grid.y - bp,
                w: L.grid.w + bp * 2, h: L.grid.h + bp * 2
            }, 14, {
                fill: theme.color.board,
                shadowColor: theme.shadow.lifted,
                shadowBlur: 20,
                shadowOffsetY: 8,
                edge: 'rgba(36,23,38,0.16)'
            });

            renderer.draw(ctx, s_.grid, t);

            // —— 调色盘：垫一层白色托盘（贴着色块，别拉成一条长白条） ——
            var rem = remaining();
            var usedCols = Math.min(L.cols, paletteColors.length + (s_.hintDots ? 0 : 1));
            var trayW = usedCols * (L.swatch + L.gap) - L.gap + 24;
            var tray = {
                x: (app.W - trayW) / 2,
                y: L.palette.y - 8,
                w: trayW,
                h: L.palette.h - L.gap + 16
            };
            w.plate(ctx, tray, 16, {
                fill: theme.color.panel,
                shadowColor: theme.shadow.soft,
                shadowBlur: 12,
                shadowOffsetY: 4,
                edge: 'rgba(36,23,38,0.08)'
            });

            for (var pi = 0; pi < paletteColors.length; pi++) {
                var ci = paletteColors[pi];
                drawSwatch(ctx, swatchRect(pi), ci, rem[ci]);
            }
            if (!s_.hintDots) {
                w.button(ctx, swatchRect(paletteColors.length), '显色', {
                    style: 'ghost', font: theme.font.small, radius: 10, badge: 'AD'
                });
            }

            // —— 揭晓里程：让玩家知道 30% / 60% / 100% 各会发生什么 ——
            if (L.mile) drawMilestones(ctx, L.mile, pct);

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

            // —— 揭晓横幅：落在板子下方的专属槽位，不挡刚拼出来的画 ——
            if (banner.until > t) {
                var alpha = Math.min(1, (banner.until - t) / 320);
                var bp2 = Math.min(1, (t - banner.at) / 240);
                var pop = 0.88 + 0.12 * (1 - Math.pow(1 - bp2, 3)) + 0.035 * Math.sin(bp2 * Math.PI);
                var bw = Math.min(app.W - 64, 300);
                var bh = L.banner.h;
                var bx = (app.W - bw) / 2;
                var by = L.banner.y;
                var cx0 = app.W / 2;
                var cy0 = by + bh / 2;

                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.translate(cx0, cy0);
                ctx.scale(pop, pop);
                ctx.translate(-cx0, -cy0);

                w.pill(ctx, { x: bx, y: by, w: bw, h: bh }, 'rgba(36,23,38,0.90)');
                bead.drawBead(ctx, bx + 24, cy0, 6, theme.color.gold, { hole: false, inkAlpha: 0.3 });
                w.text(ctx, banner.text, app.W / 2 + 6, cy0 + 0.5, {
                    font: theme.font.num, align: 'center', color: '#FFF8EC'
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
            for (var i = 0; i < paletteColors.length; i++) {
                if (w.hit(swatchRect(i), p.x, p.y)) {
                    selectColor(paletteColors[i]);
                    return;
                }
            }
            if (!s.hintDots && w.hit(swatchRect(paletteColors.length), p.x, p.y)) {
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

    /**
     * 揭晓里程：30% / 60% / 100% 三个节点。
     * 让"拼完才知道"的节奏先被看见，也给下半屏一点内容。
     */
    function drawMilestones(ctx, rect, pct) {
        var nodes = [
            { at: 30, label: '露轮廓' },
            { at: 60, label: '看出大概' },
            { at: 100, label: '全揭晓' }
        ];
        var padX = 28;
        var y = rect.y + 15;
        var x0 = rect.x + padX;
        var span = rect.w - padX * 2;

        w.fillRoundRect(ctx, x0, y - 1.5, span, 3, 1.5, 'rgba(36,23,38,0.09)');
        var fillW = span * Math.min(1, pct / 100);
        if (fillW > 2) {
            w.fillRoundRect(ctx, x0, y - 1.5, fillW, 3, 1.5, 'rgba(255,91,91,0.5)');
        }

        for (var i = 0; i < nodes.length; i++) {
            var nx = x0 + span * (nodes[i].at / 100);
            var reached = pct >= nodes[i].at;

            if (reached) {
                bead.drawBead(ctx, nx, y, 8, theme.color.accent, { hole: false });
            } else {
                ctx.beginPath();
                ctx.arc(nx, y, 8, 0, Math.PI * 2);
                ctx.fillStyle = theme.color.panel;
                ctx.fill();
                ctx.strokeStyle = 'rgba(36,23,38,0.18)';
                ctx.lineWidth = 1.5;
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(nx, y, 3, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(36,23,38,0.16)';
                ctx.fill();
            }

            w.text(ctx, nodes[i].at + '%', nx, y + 21, {
                font: theme.font.tiny, align: 'center',
                color: reached ? theme.color.accent : theme.color.sub
            });
            w.text(ctx, nodes[i].label, nx, y + 35, {
                font: theme.font.tiny, align: 'center', color: theme.color.sub
            });
        }
    }

    function drawSwatch(ctx, rect, index, left) {
        var color = s.level.palette[index];
        var selected = s.selectedColor === index;
        var empty = left <= 0;
        var cx = rect.x + rect.w / 2;
        var cy = rect.y + rect.h / 2;
        var r = rect.w / 2 - 4;

        if (selected) {
            // 选中：白色圆片 + 红墨线环，豆子略微放大
            ctx.beginPath();
            ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
            ctx.fillStyle = theme.color.panel;
            ctx.fill();
            ctx.strokeStyle = theme.color.accent;
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        var scale = selected ? 1.06 : 1;
        if (empty) ctx.globalAlpha = 0.34;
        bead.drawBead(ctx, cx, cy, r, color, { scale: scale, inkAlpha: 0.4 });
        ctx.globalAlpha = 1;

        if (empty) {
            // 这种颜色用完了：打勾（先描一圈白边，浅色豆上也看得清）
            var jx = cx - 5.5, jy = cy + 0.5;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(jx, jy);
            ctx.lineTo(jx + 4, jy + 4.5);
            ctx.lineTo(jx + 11.5, jy - 5);
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.lineWidth = 4;
            ctx.stroke();
            ctx.strokeStyle = theme.color.accentDark;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.lineCap = 'butt';
            ctx.lineJoin = 'miter';
        }

        // 剩余数量角标
        if (left > 0) {
            ctx.beginPath();
            ctx.arc(rect.x + rect.w - 3, rect.y + rect.h - 3, 8.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(36,23,38,0.82)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.35)';
            ctx.lineWidth = 1;
            ctx.stroke();
            w.text(ctx, String(left), rect.x + rect.w - 3, rect.y + rect.h - 2.5, {
                font: '9px sans-serif', align: 'center', color: '#FFFFFF'
            });
        }
    }
};
