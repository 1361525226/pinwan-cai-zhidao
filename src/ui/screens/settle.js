'use strict';

var theme = require('../../render/theme.js');
var w = require('../widgets.js');
var config = require('../../config.js');
var platform = require('../../platform/tt.js');

/**
 * 结算屏：揭晓成品 + 三个数据 + 分享 / 翻倍 / 下一张。
 */
module.exports = function (app) {
    var data = null;
    var rects = null;
    var doubled = false;
    var adTimer = 0;

    function computeLayout() {
        var panelW = Math.min(app.W - 40, 330);
        var panelH = 436;
        var px = (app.W - panelW) / 2;
        var py = Math.max(app.safeTop + 10, (app.H - panelH) / 2 - 10);

        var padX = 22;
        var innerW = panelW - padX * 2;

        var thumbSize = Math.min(154, innerW);

        rects = {
            panel: { x: px, y: py, w: panelW, h: panelH },
            thumb: { x: px + (panelW - thumbSize) / 2, y: py + 70, w: thumbSize, h: thumbSize },
            share: { x: px + padX, y: py + 268, w: innerW, h: 44 },
            doubleBtn: { x: px + padX, y: py + 320, w: (innerW - 10) / 2, h: 44 },
            next: { x: px + padX + (innerW - 10) / 2 + 10, y: py + 320, w: (innerW - 10) / 2, h: 44 },
            home: { x: px + padX, y: py + 372, w: innerW, h: 36 }
        };
    }

    function hasNext() {
        return data && data.fromIndex + 1 < app.levels.length;
    }

    return {
        enter: function (args) {
            data = args || {};
            doubled = false;
            computeLayout();

            // 结算完成后再弹插屏，避免打断"揭晓"的爽感
            adTimer = setTimeout(function () {
                adTimer = 0;
                app.ads.maybeShowInterstitial();
            }, 700);
        },

        leave: function () {
            if (adTimer) {
                clearTimeout(adTimer);
                adTimer = 0;
            }
        },

        draw: function (ctx) {
            if (!rects) return;

            // 遮罩
            ctx.fillStyle = theme.color.mask;
            ctx.fillRect(0, 0, app.W, app.H);

            w.panel(ctx, rects.panel, 20);

            var cx = app.W / 2;
            var top = rects.panel.y;

            w.text(ctx, '拼完了！', cx, top + 32, {
                font: theme.font.title, align: 'center', color: theme.color.text
            });

            var name = data.level && data.level.name ? data.level.name : '神秘图案';
            w.text(ctx, '「' + name + '」', cx, top + 56, {
                font: theme.font.body, align: 'center', color: theme.color.sub
            });

            drawThumbnail(ctx, rects.thumb, data.level);

            // 数据行
            var statY = top + 244;
            var cols = 3;
            var colW = rects.panel.w / cols;
            var stats = [
                { label: '用时', value: w.formatTime(data.ms || 0) },
                { label: '步数', value: String(data.moves || 0) },
                { label: '金币', value: '+' + (data.coins || 0) }
            ];
            for (var i = 0; i < stats.length; i++) {
                var sx = rects.panel.x + colW * i + colW / 2;
                w.text(ctx, stats[i].value, sx, statY, {
                    font: theme.font.num, align: 'center', color: theme.color.text
                });
                w.text(ctx, stats[i].label, sx, statY + 18, {
                    font: theme.font.small, align: 'center', color: theme.color.sub
                });
            }

            if (data.firstClear) {
                w.text(ctx, '首次通关 · 已解锁图案名称', cx, top + 292, {
                    font: theme.font.small, align: 'center', color: theme.color.gold
                });
            }

            w.button(ctx, rects.share, '分享我的作品', { style: 'ghost' });
            w.button(ctx, rects.doubleBtn, doubled ? '已翻倍' : '金币翻倍', {
                style: doubled ? 'ghost' : 'primary',
                badge: doubled ? '' : 'AD',
                disabled: doubled
            });
            w.button(ctx, rects.next, hasNext() ? '下一张' : '回到首页', { style: 'primary' });
            w.button(ctx, rects.home, '返回首页', { style: 'plain' });
        },

        onTouchStart: function (p) {
            if (w.hit(rects.share, p.x, p.y)) { share(); return; }
            if (w.hit(rects.doubleBtn, p.x, p.y) && !doubled) { doubleCoins(); return; }
            if (w.hit(rects.next, p.x, p.y)) { goNext(); return; }
            if (w.hit(rects.home, p.x, p.y)) { app.go('home'); return; }
        },

        onTouchEnd: function () {},
        needsFrames: false
    };

    function share() {
        platform.shareAppMessage({
            title: config.share.title,
            imageUrl: config.share.imageUrl || undefined,
            query: 'level=' + (data.level ? data.level.id : '')
        });
    }

    function doubleCoins() {
        app.ads.showRewarded('doubleCoin').then(function (r) {
            if (!r || !r.ok) return;
            doubled = true;
            app.save.addCoins(data.coins || 0);
            app.toast('金币已翻倍');
            app.invalidate();
        });
    }

    function goNext() {
        if (hasNext()) {
            app.go('play', { index: data.fromIndex + 1 });
        } else {
            app.go('home');
        }
    }

    function drawThumbnail(ctx, rect, level) {
        if (!level) return;
        var size = level.size;
        var cell = rect.w / size;

        w.fillRoundRect(ctx, rect.x - 6, rect.y - 6, rect.w + 12, rect.h + 12, 12, '#F2F0EC');

        for (var i = 0; i < level.cells.length; i++) {
            var c = level.cells[i];
            if (c < 0) continue;
            ctx.fillStyle = level.palette[c];
            var x = rect.x + (i % size) * cell;
            var y = rect.y + ((i / size) | 0) * cell;
            // 加一点缝，像素感更像拼豆
            var gap = cell > 3 ? 0.4 : 0;
            ctx.fillRect(x + gap, y + gap, cell - gap, cell - gap);
        }
    }
};
