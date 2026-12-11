'use strict';

/**
 * 设计令牌。改配色只改这里。
 *
 * 取色参考（借自 claude-animated-shorts 的 look 参数，换算到本项目）：
 *   - 底色用暖纸白，不用纯白；最暗处只到墨紫 #241726，不压成死黑
 *   - 拼豆本体：本色 + 右下暗面 + 左上高光 + 中间孔 → 塑料豆的立体感
 *   - 线条：偏紫的近黑墨线，比纯黑柔和，和暖底色不打架
 */
module.exports = {
    color: {
        bg: '#F4F0E6',
        bgDeep: '#E7DFCE',
        panel: '#FFFDF8',
        panelEdge: 'rgba(36,23,38,0.14)',
        text: '#2C2430',
        sub: '#8B8395',
        line: '#E1D9C9',

        // 墨线（所有轮廓统一用它）
        ink: '#241726',
        // 拼豆板
        board: '#E9E2D1',
        boardEdge: '#D7CDB7',

        cellEmpty: '#E9E2D1',
        cellEmptyEdge: '#D7CDB7',

        accent: '#FF5B5B',
        accentDark: '#D8443F',
        accent2: '#4C7DF0',
        gold: '#F0A32E',
        mask: 'rgba(24,18,26,0.58)'
    },

    font: {
        title: 'bold 22px sans-serif',
        h1: 'bold 19px sans-serif',
        body: '15px sans-serif',
        small: '12px sans-serif',
        tiny: '10px sans-serif',
        num: 'bold 15px sans-serif',
        bigNum: 'bold 30px sans-serif'
    },

    radius: {
        panel: 18,
        card: 14,
        button: 12,
        pill: 22,
        cell: 3
    },

    space: {
        page: 16,
        gap: 12,
        topBar: 46,
        bottomBar: 58,
        // 拼豆板相对网格区域的外扩（画"板子"用，不影响格子坐标）
        boardPad: 8
    },

    shadow: {
        soft: 'rgba(74,52,40,0.14)',
        lifted: 'rgba(74,52,40,0.18)',
        accent: 'rgba(255,91,91,0.30)'
    }
};
