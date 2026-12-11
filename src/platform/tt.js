'use strict';

/**
 * 平台适配层。
 *
 * 规矩：所有对全局 tt 的访问都走这里，且只在「调用时」访问。
 * 这样 Node 下（单元测试）require 这个文件不会炸，渲染层也天然可测。
 */

var _shim = null;

function hasTT() {
    return typeof tt !== 'undefined' && tt && typeof tt.createCanvas === 'function';
}

function call(name, args) {
    var a = api();
    if (typeof a[name] !== 'function') return undefined;
    return a[name].apply(a, args || []);
}

/** Node / 无 tt 环境下的最小替身，只保证 core 层能跑 */
function shim() {
    if (_shim) return _shim;
    var store = Object.create(null);
    _shim = {
        __isShim: true,
        getSystemInfoSync: function () {
            return {
                windowWidth: 375,
                windowHeight: 812,
                screenWidth: 375,
                screenHeight: 812,
                pixelRatio: 2,
                statusBarHeight: 44,
                platform: 'node',
                safeArea: { top: 44, bottom: 778, left: 0, right: 375, width: 375, height: 734 }
            };
        },
        createCanvas: function () { return null; },
        setStorageSync: function (k, v) { store[k] = v; },
        getStorageSync: function (k) { return k in store ? store[k] : ''; },
        removeStorageSync: function (k) { delete store[k]; },
        showToast: function () {},
        vibrateShort: function () {},
        shareAppMessage: function (o) { if (o && o.fail) o.fail({ errMsg: 'shim' }); }
    };
    return _shim;
}

function api() {
    return hasTT() ? tt : shim();
}

module.exports = {
    isAvailable: hasTT,

    isDevtools: function () {
        try {
            var info = api().getSystemInfoSync();
            return info.platform === 'devtools' || info.platform === 'node';
        } catch (e) {
            return true;
        }
    },

    getSystemInfo: function () {
        try {
            return api().getSystemInfoSync();
        } catch (e) {
            return shim().getSystemInfoSync();
        }
    },

    createCanvas: function () {
        return api().createCanvas();
    },

    // —— 存储 ——
    getStorageSync: function (key) { return call('getStorageSync', [key]); },
    setStorageSync: function (key, value) { return call('setStorageSync', [key, value]); },
    removeStorageSync: function (key) { return call('removeStorageSync', [key]); },

    // —— 广告 ——
    createRewardedVideoAd: function (opts) {
        if (!hasTT() || typeof tt.createRewardedVideoAd !== 'function') return null;
        return tt.createRewardedVideoAd(opts);
    },
    createInterstitialAd: function (opts) {
        if (!hasTT() || typeof tt.createInterstitialAd !== 'function') return null;
        return tt.createInterstitialAd(opts);
    },

    // —— 交互反馈 ——
    showToast: function (opts) { call('showToast', [opts]); },
    vibrateShort: function (type) {
        try {
            call('vibrateShort', [{ type: type || 'light' }]);
        } catch (e) { /* 部分机型不支持，忽略 */ }
    },

    // —— 分享 ——
    shareAppMessage: function (opts) { call('shareAppMessage', [opts]); },
    showShareMenu: function () { call('showShareMenu', [{ withShareTicket: true }]); },

    // —— 触摸事件 ——
    onTouchStart: function (cb) { call('onTouchStart', [cb]); },
    onTouchMove: function (cb) { call('onTouchMove', [cb]); },
    onTouchEnd: function (cb) { call('onTouchEnd', [cb]); },
    onTouchCancel: function (cb) { call('onTouchCancel', [cb]); },

    // —— 切前后台 ——（用于暂停计时，否则后台挂 10 分钟会把"用时"算进去）
    onShow: function (cb) { call('onShow', [cb]); },
    onHide: function (cb) { call('onHide', [cb]); }
};
