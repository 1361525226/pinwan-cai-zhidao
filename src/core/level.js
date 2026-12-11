'use strict';

/**
 * 关卡数据的解析与校验（纯逻辑，不依赖任何平台 API）。
 *
 * 存储格式（体积优先，一张 48x48 图约 2.3KB）：
 * {
 *   id: '001',
 *   name: '爱心',
 *   size: 16,
 *   palette: ['#E86A6A', '#F7C9C9', '#FFFFFF'],
 *   grid: '001122...'    // size*size 个字符，base36 索引 palette；'.' 表示该格无豆
 * }
 */

var BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';

function normalizeHex(hex) {
    if (typeof hex !== 'string') return '#000000';
    var s = hex.trim();
    if (s.charAt(0) !== '#') s = '#' + s;
    if (s.length === 4) {
        // #abc -> #aabbcc
        return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
    }
    if (s.length === 7) return s.toUpperCase();
    return '#000000';
}

/**
 * @param {object} raw 原始关卡对象
 * @returns {object} 解析后的关卡
 */
function parse(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('level: 关卡对象为空');

    var size = raw.size | 0;
    if (size < 4 || size > 64) throw new Error('level: size 必须在 4~64 之间，当前 ' + raw.size);

    var palette = (raw.palette || []).map(normalizeHex);
    if (palette.length === 0) throw new Error('level: palette 为空');
    if (palette.length > BASE36.length) throw new Error('level: palette 超过 ' + BASE36.length + ' 色');

    var grid = String(raw.grid || '');
    if (grid.length !== size * size) {
        throw new Error('level: grid 长度应为 ' + (size * size) + '，实际 ' + grid.length);
    }

    var cells = new Int8Array(size * size);
    var total = 0;
    var used = Object.create(null);

    for (var i = 0; i < cells.length; i++) {
        var ch = grid.charAt(i);
        if (ch === '.' || ch === ' ') {
            cells[i] = -1;
            continue;
        }
        var idx = BASE36.indexOf(ch);
        if (idx < 0 || idx >= palette.length) {
            throw new Error('level: grid 第 ' + i + ' 位字符 "' + ch + '" 不在 palette 范围内');
        }
        cells[i] = idx;
        used[idx] = (used[idx] || 0) + 1;
        total++;
    }

    // 只保留真正用到的颜色数量信息，渲染时用来显示"还剩几颗"
    var counts = [];
    for (var c = 0; c < palette.length; c++) counts.push(used[c] || 0);

    return {
        id: String(raw.id || ''),
        name: raw.name || '',
        size: size,
        palette: palette,
        cells: cells,
        total: total,
        countsByColor: counts,
        // 预估难度：格子数 + 颜色数
        difficulty: Math.round(size * size / 100) + palette.length
    };
}

/** 供工具/调试用：把关卡再编码回字符串 */
function encode(level) {
    var out = '';
    for (var i = 0; i < level.cells.length; i++) {
        var c = level.cells[i];
        out += c < 0 ? '.' : BASE36.charAt(c);
    }
    return out;
}

module.exports = { parse: parse, encode: encode, normalizeHex: normalizeHex, BASE36: BASE36 };
