'use strict';

var theme = require('../../render/theme.js');
var bead = require('../../render/bead.js');
var w = require('../widgets.js');
var config = require('../../config.js');
var platform = require('../../platform/tt.js');

/**
 * 结算屏：揭晓成品 + 三个数据 + 分享 / 翻倍 / 下一张。
 *
 * 观感：面板 300ms 弹入，成品图按对角线波次落豆（每颗 180ms 的回弹），
 * 让"揭晓"这一步有过程，而不是一下子出现。
 */
module.exports = function (app) {
    var data = null;
    var rects = null;
    var doubled = false;
    var adTimer = 0;
    var openedAt = 0;

    var PANEL_IN_MS = 300;
    var REVEAL_START = 200;
    var REVEAL_STEP = 14;    // 每格波次间隔
    var BEAD_IN_MS = 180;
    var ANIM_MS = 1400;

    function clamp01(v) {
        return v < 0 ? 0 : (v > 1 ? 1 : v);
    }

    function easeOutCubic(p) {
        var q = 1 - p;
        return 1 - q * q * q;
    }

    function easeOutBack(p) {
        var c1 = 1.6;
        var c3 = c1 + 1;
        var q = p - 1;
        return 1 + c3 * q * q * q + c1 * q * q;
    }

    function computeLayout() {
        var panelW = Math.min(app.W - 40, 330);
        var panelH = 466;
        var px = (app.W - panelW) / 2;
        var py = Math.max(app.safeTop + 10, (app.H - panelH) / 2 - 10);

        var padX = 22;
        var innerW = panelW - padX * 2;

        var thumbSize = Math.min(146, innerW);

        rects = {
            panel: { x: px, y: py, w: panelW, h: panelH },
            thumb: { x: px + (panelW - thumbSize) / 2, y: py + 84, w: thumbSize, h: thumbSize },
            share: { x: px + padX, y: py + 302, w: innerW, h: 44 },
            doubleBtn: { x: px + padX, y: py + 352, w: (innerW - 10) / 2, h: 44 },
            next: { x: px + padX + (innerW - 10) / 2 + 10, y: py + 352, w: (innerW - 10) / 2, h: 44 },
            home: { x: px + padX, y: py + 404, w: innerW, h: 36 }
        };
    }

    function hasNext() {
        return data && data.fromIndex + 1 < app.levels.length;
    }

    return {
        needsFrames: false,

        enter: function (args) {
            data = args || {};
            doubled = false;
            openedAt = Date.now();
            this.needsFrames = true;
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
            this.needsFrames = false;
        },

        onTick: function (t) {
            var animating = (t - openedAt) < ANIM_MS;
            if (animating !== this.needsFrames) app.invalidate();
            this.needsFrames = animating;
        },

        draw: function (ctx, t) {
            if (!rects) return;

            var now = t || Date.now();

            // 遮罩
            ctx.fillStyle = theme.color.mask;
            ctx.fillRect(0, 0, app.W, app.H);

            // 面板弹入
            var pin = clamp01((now - openedAt) / PANEL_IN_MS);
            var pScale = 0.94 + 0.06 * easeOutCubic(pin);
            var panel = rects.panel;
            var pcx = panel.x + panel.w / 2;
            var pcy = panel.y + panel.h / 2;

            ctx.save();
            ctx.translate(pcx, pcy);
            ctx.scale(pScale, pScale);
            ctx.translate(-pcx, -pcy);

            w.plate(ctx, panel, 20, {
                shadowColor: 'rgba(20,14,24,0.34)',
                shadowBlur: 26,
                shadowOffsetY: 10
            });

            var cx = app.W / 2;
            var top = rects.panel.y;

            w.text(ctx, '拼完了！', cx, top + 32, {
                font: theme.font.title, align: 'center', color: theme.color.text
            });

            var name = data.level && data.level.name ? data.level.name : '神秘图案';
            w.text(ctx, '「' + name + '」', cx, top + 60, {
                font: theme.font.body, align: 'center', color: theme.color.sub
            });

            drawThumbnail(ctx, rects.thumb, data.level, now);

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
                w.text(ctx, '首次通关 · 已解锁图案名称', cx, top + 286, {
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

            ctx.restore();
        },

        onTouchStart: function (p) {
            if (w.hit(rects.share, p.x, p.y)) { share(); return; }
            if (w.hit(rects.doubleBtn, p.x, p.y) && !doubled) { doubleCoins(); return; }
            if (w.hit(rects.next, p.x, p.y)) { goNext(); return; }
            if (w.hit(rects.home, p.x, p.y)) { app.go('home'); return; }
        },

        onTouchEnd: function () {}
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

    function drawThumbnail(ctx, rect, level, now) {
        if (!level) return;
        var size = level.size;
        var cell = rect.w / size;
        var round = cell >= 5.5;

        // 成品后面垫一层光，让揭晓更"亮"
        if (typeof ctx.createRadialGradient === 'function') {
            var g = ctx.createRadialGradient(
                rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w * 0.2,
                rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w * 0.95
            );
            g.addColorStop(0, 'rgba(255,255,255,0.95)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(rect.x - rect.w * 0.4, rect.y - rect.h * 0.4, rect.w * 1.8, rect.h * 1.8);
        }

        w.plate(ctx, {
            x: rect.x - 7, y: rect.y - 7,
            w: rect.w + 14, h: rect.h + 14
        }, 12, {
            fill: theme.color.board,
            shadowColor: 'rgba(74,52,40,0.18)',
            shadowBlur: 12,
            shadowOffsetY: 4,
            edge: 'rgba(36,23,38,0.16)'
        });

        for (var i = 0; i < level.cells.length; i++) {
            var c = level.cells[i];
            if (c < 0) continue;

            var col = i % size;
            var row = (i / size) | 0;
            var color = level.palette[c];
            if (!color) continue;

            // 从左上到右下的波次
            var delay = REVEAL_START + (col + row) * REVEAL_STEP;
            var p = clamp01((now - openedAt - delay) / BEAD_IN_MS);
            var s = 0.45 + 0.55 * easeOutBack(p);

            if (round) {
                bead.drawBead(ctx, rect.x + (col + 0.5) * cell, rect.y + (row + 0.5) * cell,
                    cell * 0.46, color, { scale: s });
            } else {
                var half = cell * 0.5 * s;
                ctx.fillStyle = color;
                ctx.fillRect(
                    rect.x + (col + 0.5) * cell - half,
                    rect.y + (row + 0.5) * cell - half,
                    half * 2, half * 2
                );
            }
        }
    }
};
