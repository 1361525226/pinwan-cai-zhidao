'use strict';

var theme = require('../../render/theme.js');
var bead = require('../../render/bead.js');
var w = require('../widgets.js');
var config = require('../../config.js');

/**
 * 首页：继续按钮 + 关卡列表。
 * 注意：未通关的关卡**不显示图案名称**，否则"拼完才知道"就没悬念了。
 */
module.exports = function (app) {
    var state = {
        scroll: 0,
        maxScroll: 0,
        dragging: false,
        dragStartY: 0,
        dragStartScroll: 0,
        moved: 0,
        continueRect: null,
        cardRects: []
    };

    function headerHeight() {
        return app.safeTop + 118;
    }

    function bottomBarHeight() {
        return 78 + app.safeBottom;
    }

    function listViewport() {
        var top = headerHeight();
        var bottom = app.H - bottomBarHeight();
        return { top: top, height: Math.max(0, bottom - top) };
    }

    function cardHeight() {
        return 66;
    }

    function cardGap() {
        return 10;
    }

    function computeLayout() {
        var vp = listViewport();
        var n = app.levels.length;
        var content = n * (cardHeight() + cardGap());
        state.maxScroll = Math.max(0, content - vp.height);
        if (state.scroll > state.maxScroll) state.scroll = state.maxScroll;
        if (state.scroll < 0) state.scroll = 0;

        var btnW = Math.min(280, app.W - 64);
        state.continueRect = {
            x: (app.W - btnW) / 2,
            y: app.H - app.safeBottom - 60,
            w: btnW,
            h: 46
        };
    }

    function firstUnfinished() {
        for (var i = 0; i < app.levels.length; i++) {
            if (!app.save.isDone(app.levels[i].id)) return i;
        }
        return 0;
    }

    function cardRect(i) {
        var vp = listViewport();
        return {
            x: theme.space.page,
            y: vp.top + i * (cardHeight() + cardGap()) - state.scroll,
            w: app.W - theme.space.page * 2,
            h: cardHeight()
        };
    }

    return {
        enter: function () {
            computeLayout();
        },

        draw: function (ctx) {
            var W = app.W;

            drawBackdrop(ctx);

            // 标题上方的小豆子装饰，把"拼豆"这件事先摆出来
            var deco = ['#FF5B5B', '#F0A32E', '#4C7DF0'];
            for (var d = 0; d < deco.length; d++) {
                bead.drawBead(ctx, W / 2 + (d - 1) * 20, app.safeTop + 16, 6, deco[d], {
                    scale: d === 1 ? 1.12 : 1
                });
            }

            w.text(ctx, config.productName, W / 2, app.safeTop + 44, {
                font: theme.font.title,
                align: 'center',
                color: theme.color.text
            });
            w.text(ctx, '拼到最后一颗才知道是什么', W / 2, app.safeTop + 70, {
                font: theme.font.small,
                align: 'center',
                color: theme.color.sub
            });

            var done = app.save.doneCount();
            var total = app.levels.length;
            var coins = app.save.get().coins;

            // 进度条
            var barW = W - 96;
            w.progressBar(ctx, { x: 48, y: app.safeTop + 86, w: barW, h: 7 }, total ? done / total : 0);

            w.text(ctx, '已完成 ' + done + ' / ' + total, 20, app.safeTop + 108, {
                font: theme.font.small, color: theme.color.sub
            });
            w.text(ctx, '金币 ' + coins, W - 20, app.safeTop + 108, {
                font: theme.font.small, color: theme.color.gold, align: 'right'
            });

            // 列表
            var vp = listViewport();
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, vp.top, W, vp.height);
            ctx.clip();

            state.cardRects = [];
            for (var i = 0; i < app.levels.length; i++) {
                var rect = cardRect(i);
                state.cardRects.push(rect);
                if (rect.y + rect.h < vp.top - 20 || rect.y > vp.top + vp.height + 20) continue;
                drawCard(ctx, rect, app.levels[i], i);
            }
            ctx.restore();

            // 关卡不多时下面会空出一大块，用一张"怎么玩"的小卡片撑住
            var listBottom = vp.top + app.levels.length * (cardHeight() + cardGap()) - state.scroll;
            var roomBelow = app.H - bottomBarHeight() - 16 - listBottom;
            if (roomBelow >= 108) {
                drawTips(ctx, {
                    x: theme.space.page,
                    y: listBottom + 12,
                    w: app.W - theme.space.page * 2,
                    h: Math.min(96, roomBelow - 12)
                });
                drawOrnament(ctx, listBottom + 124, app.H - bottomBarHeight() - 24);
            }

            // 继续按钮
            if (state.continueRect) {
                var allDone = done >= total;
                w.button(ctx, state.continueRect, allDone ? '再拼一遍' : '继续拼豆', {
                    style: allDone ? 'ghost' : 'primary'
                });
            }
        },

        onTouchStart: function (p) {
            state.dragging = true;
            state.dragStartY = p.y;
            state.dragStartScroll = state.scroll;
            state.moved = 0;
        },

        onTouchMove: function (p) {
            if (!state.dragging) return;
            var dy = p.y - state.dragStartY;
            state.moved = Math.max(state.moved, Math.abs(dy));
            if (state.maxScroll > 0) {
                state.scroll = Math.max(0, Math.min(state.maxScroll, state.dragStartScroll - dy));
                app.invalidate();
            }
        },

        onTouchEnd: function (p) {
            state.dragging = false;
            if (state.moved > 10) return;  // 拖动过就不算点击

            if (w.hit(state.continueRect, p.x, p.y)) {
                app.go('play', { index: firstUnfinished() });
                return;
            }

            for (var i = 0; i < state.cardRects.length; i++) {
                if (w.hit(state.cardRects[i], p.x, p.y)) {
                    app.go('play', { index: i });
                    return;
                }
            }
        }
    };

    /** 顶部一层很淡的暖光，避免整屏一个平色 */
    function drawBackdrop(ctx) {
        if (typeof ctx.createRadialGradient !== 'function') return;
        var g = ctx.createRadialGradient(
            app.W / 2, app.safeTop + 30, 8,
            app.W / 2, app.safeTop + 30, app.W * 0.95
        );
        g.addColorStop(0, 'rgba(255,255,255,0.85)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, app.W, app.H);
    }

    /**
     * 背景装饰：用豆子排一个问号。
     * 名字叫"拼完才知道"，上半屏全是已知的关卡，下半屏空着就用问号填，
     * 透明度压到很低，只当纹理。
     */
    function drawOrnament(ctx, top, bottom) {
        var shape = [
            '.###.',
            '##.##',
            '....#',
            '...#.',
            '..#..',
            '..#..',
            '.....',
            '..#..'
        ];
        var step = 15;
        var h = shape.length * step;
        if (bottom - top < h + 16) return;

        var ox = (app.W - 5 * step) / 2;
        var oy = top + (bottom - top - h) / 2;

        ctx.save();
        ctx.globalAlpha = 0.3;
        for (var r = 0; r < shape.length; r++) {
            for (var c = 0; c < shape[r].length; c++) {
                if (shape[r].charAt(c) !== '#') continue;
                bead.drawBead(ctx, ox + c * step + step / 2, oy + r * step + step / 2,
                    step * 0.42, theme.color.accent, { hole: false, inkAlpha: 0.2 });
            }
        }
        ctx.restore();
    }

    /** "怎么玩"小卡片：三行，每行一颗豆当项目符号 */
    function drawTips(ctx, rect) {
        var rows = [
            { dot: theme.color.accent, text: '选颜色，在板上按住拖拽，连着填' },
            { dot: theme.color.gold, text: '30% / 60% 分段揭晓，100% 才知道是什么' },
            { dot: theme.color.accent2, text: '填错了会红一下，用「提示」救场' }
        ];
        w.plate(ctx, rect, theme.radius.card, {
            fill: 'rgba(255,253,248,0.72)',
            shadowColor: 'rgba(74,52,40,0.08)',
            shadowBlur: 10,
            shadowOffsetY: 3,
            edge: 'rgba(36,23,38,0.08)'
        });

        var stepY = rect.h / rows.length;
        for (var i = 0; i < rows.length; i++) {
            var y = rect.y + stepY * (i + 0.5);
            bead.drawBead(ctx, rect.x + 20, y, 5.5, rows[i].dot, { hole: false });
            w.text(ctx, rows[i].text, rect.x + 36, y + 0.5, {
                font: theme.font.small, color: theme.color.sub
            });
        }
    }

    function drawCard(ctx, rect, level, index) {
        var done = app.save.isDone(level.id);
        var rec = app.save.getLevel(level.id);

        w.plate(ctx, rect, theme.radius.card, {
            shadowColor: theme.shadow.soft,
            shadowBlur: 12,
            shadowOffsetY: 3
        });

        // 序号位：没通关是个"空板位"，通关了是一颗填好的红豆
        var cx = rect.x + 34;
        var cy = rect.y + rect.h / 2;
        if (done) {
            bead.drawBead(ctx, cx, cy, 15, theme.color.accent);
            w.text(ctx, String(index + 1), cx, cy + 0.5, {
                font: theme.font.num,
                align: 'center',
                color: '#FFFFFF'
            });
            bead.drawBead(ctx, cx + 12, cy - 12, 4, theme.color.gold, { hole: false });
        } else {
            ctx.beginPath();
            ctx.arc(cx, cy, 15, 0, Math.PI * 2);
            ctx.fillStyle = theme.color.board;
            ctx.fill();
            ctx.strokeStyle = 'rgba(36,23,38,0.18)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            w.text(ctx, String(index + 1), cx, cy + 0.5, {
                font: theme.font.num,
                align: 'center',
                color: theme.color.sub
            });
        }

        var title = done && level.name ? level.name : '第 ' + (index + 1) + ' 关';
        w.text(ctx, title, rect.x + 62, cy - 10, { font: theme.font.h1 });

        var meta = level.size + '×' + level.size + ' · ' + level.palette.length + ' 色';
        w.text(ctx, meta, rect.x + 62, cy + 12, {
            font: theme.font.small,
            color: theme.color.sub
        });

        // 调色盘预览：这一关一共要用哪几种颜色
        ctx.save();
        ctx.font = theme.font.small;
        var metaW = ctx.measureText ? ctx.measureText(meta).width : 70;
        ctx.restore();
        var dotX = rect.x + 62 + metaW + 12;
        var maxDots = Math.min(level.palette.length, 6);
        for (var s = 0; s < maxDots; s++) {
            bead.drawBead(ctx, dotX + s * 12, cy + 12, 4, level.palette[s], {
                hole: false, inkAlpha: 0.3
            });
        }

        if (done && rec && rec.bestMs) {
            w.text(ctx, w.formatTime(rec.bestMs), rect.x + rect.w - 18, cy, {
                font: theme.font.small,
                color: theme.color.accent,
                align: 'right'
            });
        } else {
            w.text(ctx, '未开始', rect.x + rect.w - 18, cy, {
                font: theme.font.small,
                color: theme.color.sub,
                align: 'right'
            });
        }
    }
};
