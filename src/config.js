'use strict';

/**
 * 全局配置。上线前必须改的只有 ads 里的广告位 ID。
 */
module.exports = {
    productName: '拼完才知道',
    version: '0.1.0',

    /**
     * debug = true 时，如果广告位 ID 为空，开发者工具里会直接发放奖励（沙盒放行）。
     * 正式发布前改成 false，避免线上白送奖励。
     */
    debug: true,

    ads: {
        // 激励视频广告位：每个点位可以复用同一个 ID，这里分开是为了后续单独看数据
        rewarded: {
            hint: '',        // 提示：高亮 1 个空格
            autoFill: '',    // 自动填充 5 格
            revealDots: '',  // 神秘模式下"显示颜色提示"
            doubleCoin: ''   // 结算金币翻倍
        },
        // 插屏广告位
        interstitial: '',
        // 每完成 N 张图弹一次插屏（不在拼图过程中打断）
        interstitialEveryNLevels: 2
    },

    gameplay: {
        // true：未填格子显示"所需颜色小点"，好上手
        // false：未填格子纯灰，纯靠推理 → 即"拼完才知道"神秘模式
        hintDotsDefault: true,
        autoFillCount: 5,
        // 三段揭晓阈值
        revealThresholds: [0.3, 0.6, 1.0],
        // 按住拖动连续填色
        dragFill: true
    },

    share: {
        title: '拼完才知道！拼到最后我都没认出来是什么',
        imageUrl: ''
    },

    storageKey: 'pinwan_save_v1'
};
