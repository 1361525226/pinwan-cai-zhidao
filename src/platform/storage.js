'use strict';

var platform = require('./tt.js');

/**
 * 存档读写。tt.setStorageSync 既能存对象也能存字符串，
 * 这里统一按"对象优先、字符串兜底"解析，避免不同基础库版本差异。
 */
function read(key, fallback) {
    try {
        var raw = platform.getStorageSync(key);
        if (raw === '' || raw === null || raw === undefined) return fallback;
        if (typeof raw === 'string') {
            try {
                return JSON.parse(raw);
            } catch (e) {
                return fallback;
            }
        }
        return raw;
    } catch (e) {
        return fallback;
    }
}

function write(key, value) {
    try {
        platform.setStorageSync(key, value);
        return true;
    } catch (e) {
        return false;
    }
}

function remove(key) {
    try {
        platform.removeStorageSync(key);
        return true;
    } catch (e) {
        return false;
    }
}

module.exports = { read: read, write: write, remove: remove };
