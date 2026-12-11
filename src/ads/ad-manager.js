'use strict';

var config = require('./../config.js');
var platform = require('../platform/tt.js');
var save = require('../core/save.js');

/**
 * 广告封装。
 *
 * 设计原则：
 * 1. 激励视频只在"用户主动点了才播"，绝不自动弹
 * 2. 每个点位每张图限 1 次（由 session.adUsed 控制，这里只负责播放）
 * 3. 广告拉不到 / 用户没看完 → 一律不发奖励，并给出明确提示
 * 4. 广告位 ID 为空时，只在开发者工具里"沙盒放行"，正式包不会白送
 */

function AdManager() {
    this._rewarded = {};          // scene -> { ad, ready, loading }
    this._interstitial = null;
    this._completedSinceInterstitial = 0;
    this._busy = false;
}

AdManager.prototype._unitId = function (scene) {
    var rewarded = config.ads.rewarded || {};
    return String(rewarded[scene] || '').trim();
};

AdManager.prototype._isSandbox = function () {
    return !!config.debug && platform.isDevtools();
};

/**
 * 播激励视频。
 * @param {string} scene hint | autoFill | palette | doubleCoin
 * @returns {Promise<{ok:boolean, simulated?:boolean, reason?:string}>}
 */
AdManager.prototype.showRewarded = function (scene) {
    var self = this;
    var unitId = this._unitId(scene);

    if (!unitId) {
        if (this._isSandbox()) {
            platform.showToast({ title: '沙盒模式：已直接发放奖励', icon: 'none' });
            return Promise.resolve({ ok: true, simulated: true });
        }
        platform.showToast({ title: '广告暂不可用，请稍后再试', icon: 'none' });
        return Promise.resolve({ ok: false, reason: 'no-ad-unit' });
    }

    if (this._busy) return Promise.resolve({ ok: false, reason: 'busy' });
    this._busy = true;

    return this._getRewarded(scene, unitId).then(function (entry) {
        return showAndWait(entry.ad).then(function (ended) {
            self._busy = false;
            if (ended) {
                save.addStat('totalAds', 1);
                return { ok: true };
            }
            platform.showToast({ title: '看完广告才能领取奖励哦', icon: 'none' });
            return { ok: false, reason: 'not-finished' };
        });
    }).catch(function (err) {
        self._busy = false;
        // 开发者工具里经常拉不到真实广告，沙盒放行，避免卡住调试
        if (self._isSandbox()) {
            platform.showToast({ title: '广告拉取失败（开发模式已放行）', icon: 'none' });
            return { ok: true, simulated: true };
        }
        platform.showToast({ title: '广告加载失败，请稍后再试', icon: 'none' });
        return { ok: false, reason: (err && err.errMsg) || 'error' };
    });
};

AdManager.prototype._getRewarded = function (scene, unitId) {
    var entry = this._rewarded[scene];
    if (entry) return Promise.resolve(entry);

    var ad = platform.createRewardedVideoAd({ adUnitId: unitId });
    if (!ad) {
        return Promise.reject(new Error('rewarded ad unsupported'));
    }

    entry = { ad: ad };
    this._rewarded[scene] = entry;

    ad.onError(function (err) {
        // 只记录，具体降级在 showAndWait 的 reject 里处理
        console.warn('[ad] rewarded error', scene, err && err.errMsg);
    });

    // 预加载，失败不阻塞（show 时会再试一次）
    try {
        ad.load().catch(function () {});
    } catch (e) { /* 老版本无 load 返回值 */ }

    return Promise.resolve(entry);
};

function showAndWait(ad) {
    return new Promise(function (resolve, reject) {
        var settled = false;

        function done(ended) {
            if (settled) return;
            settled = true;
            resolve(ended);
        }

        try {
            ad.onClose(function (res) {
                // 部分基础库版本 res 为 undefined，按"已看完"处理，否则用户会被误伤
                done(res && typeof res.isEnded === 'boolean' ? res.isEnded : true);
            });
        } catch (e) { /* ignore */ }

        var p;
        try {
            p = ad.show();
        } catch (e) {
            reject(e);
            return;
        }

        if (p && typeof p.then === 'function') {
            p.then(function () { /* 已弹出，等 onClose */ })
                .catch(function () {
                    // 未预加载成功时，重新 load 再 show 一次
                    try {
                        ad.load().then(function () {
                            return ad.show();
                        }).catch(function (e) {
                            if (!settled) {
                                settled = true;
                                reject(e);
                            }
                        });
                    } catch (e) {
                        if (!settled) {
                            settled = true;
                            reject(e);
                        }
                    }
                });
        }
    });
}

/**
 * 完成一张图后调用。内部按频控决定是否真的弹插屏。
 * @returns {Promise<boolean>} 是否弹了
 */
AdManager.prototype.maybeShowInterstitial = function () {
    this._completedSinceInterstitial++;

    var every = config.ads.interstitialEveryNLevels || 2;
    if (this._completedSinceInterstitial < every) return Promise.resolve(false);
    if (!config.ads.interstitial) return Promise.resolve(false);

    this._completedSinceInterstitial = 0;

    var self = this;
    return new Promise(function (resolve) {
        var ad = self._interstitial;
        if (!ad) {
            ad = platform.createInterstitialAd({ adUnitId: config.ads.interstitial });
            if (!ad) return resolve(false);
            self._interstitial = ad;
            try { ad.onError(function () {}); } catch (e) {}
        }
        try {
            ad.load().then(function () {
                return ad.show();
            }).then(function () {
                resolve(true);
            }).catch(function () {
                resolve(false);
            });
        } catch (e) {
            resolve(false);
        }
    });
};

module.exports = new AdManager();
module.exports.AdManager = AdManager;
