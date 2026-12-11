'use strict';

var theme = require('../../render/theme.js');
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

            // 标题
            w.text(ctx, config.productName, W / 2, app.safeTop + 42, {
                font: theme.font.title,
                align: 'center',
                color: theme.color.text
            });
            w.text(ctx, '拼到最后一颗才知道是什么', W / 2, app.safeTop + 68, {
                font: theme.font.small,
                align: 'center',
                color: theme.color.sub
            });

            var done = app.save.doneCount();
            var total = app.levels.length;
            var coins = app.save.get().coins;

            // 进度条
            var barW = W - 96;
            w.progressBar(ctx, { x: 48, y: app.safeTop + 84, w: barW, h: 6 }, total ? done / total : 0);

            w.text(ctx, '已完成 ' + done + ' / ' + total, 20, app.safeTop + 106, {
                font: theme.font.small, color: theme.color.sub
            });
            w.text(ctx, '金币 ' + coins, W - 20, app.safeTop + 106, {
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

    function drawCard(ctx, rect, level, index) {
        var done = app.save.isDone(level.id);
        var rec = app.save.getLevel(level.id);

        w.panel(ctx, rect, 14);

        // 序号
        var cx = rect.x + 34;
        var cy = rect.y + rect.h / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 17, 0, Math.PI * 2);
        ctx.fillStyle = done ? theme.color.accent : '#EFEDF3';
        ctx.fill();
        w.text(ctx, String(index + 1), cx, cy + 1, {
            font: theme.font.num,
            align: 'center',
            color: done ? '#FFFFFF' : theme.color.sub
        });

        var title = done && level.name ? level.name : '第 ' + (index + 1) + ' 关';
        w.text(ctx, title, rect.x + 62, cy - 10, { font: theme.font.h1 });
        w.text(ctx, level.size + '×' + level.size + ' · ' + level.palette.length + ' 色', rect.x + 62, cy + 12, {
            font: theme.font.small,
            color: theme.color.sub
        });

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
