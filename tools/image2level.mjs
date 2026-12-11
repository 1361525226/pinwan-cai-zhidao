/**
 * 图片 → 关卡 JSON 流水线。零依赖（只用 Node 自带 zlib）。
 *
 * 用法：
 *   node tools/image2level.mjs 素材/猫.png --size 32 --colors 8 --id 004 --name 小猫
 *   node tools/image2level.mjs a.png b.png c.png --size 24 --colors 6 --append
 *
 * 参数：
 *   --size N        网格边长，默认 32（建议 24 / 32 / 48）
 *   --colors N      调色板颜色数，默认 8（硬上限 36）
 *   --id X          关卡 id，默认按目录里已有编号自动 +1
 *   --name X        图案名（玩家通关后才看得到）
 *   --out DIR       输出目录，默认 levels
 *   --alpha N       alpha 低于该值算空格，默认 128
 *   --keep-white    不自动抠掉白底（默认会抠）
 *   --append        生成后重建 levels/index.js
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { decodePNG } from './lib/png.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';

// ———————————————————— 参数解析 ————————————————————

const argv = process.argv.slice(2);
const opts = {
    size: 32,
    colors: 8,
    id: null,
    name: '',
    out: 'levels',
    alpha: 128,
    cutWhite: true,
    append: false
};
const inputs = [];

for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
        case '--size': opts.size = parseInt(argv[++i], 10); break;
        case '--colors': opts.colors = parseInt(argv[++i], 10); break;
        case '--id': opts.id = argv[++i]; break;
        case '--name': opts.name = argv[++i]; break;
        case '--out': opts.out = argv[++i]; break;
        case '--alpha': opts.alpha = parseInt(argv[++i], 10); break;
        case '--keep-white': opts.cutWhite = false; break;
        case '--append': opts.append = true; break;
        default:
            if (a.startsWith('--')) {
                console.error('未知参数: ' + a);
                process.exit(1);
            }
            inputs.push(a);
    }
}

if (inputs.length === 0) {
    console.log('用法: node tools/image2level.mjs <图片.png> [更多图片] [--size 32] [--colors 8] [--id 004] [--name 名字] [--append]');
    process.exit(1);
}

opts.size = Math.max(4, Math.min(64, opts.size || 32));
opts.colors = Math.max(1, Math.min(36, opts.colors || 8));

const OUT_DIR = path.isAbsolute(opts.out) ? opts.out : path.join(ROOT, opts.out);
fs.mkdirSync(OUT_DIR, { recursive: true });

// ———————————————————— 图像处理 ————————————————————

/** 从边缘 flood fill，把连成一片的"白底"标记为空 */
function cutBackground(img, threshold) {
    const { width, height, data } = img;
    const mask = new Uint8Array(width * height); // 1 = 背景
    const stack = [];
    const isWhite = (i) => {
        const o = i * 4;
        if (data[o + 3] < 32) return true;
        return data[o] > threshold && data[o + 1] > threshold && data[o + 2] > threshold;
    };

    const push = (x, y) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const i = y * width + x;
        if (mask[i] || !isWhite(i)) return;
        mask[i] = 1;
        stack.push(i);
    };

    for (let x = 0; x < width; x++) { push(x, 0); push(x, height - 1); }
    for (let y = 0; y < height; y++) { push(0, y); push(width - 1, y); }

    while (stack.length) {
        const i = stack.pop();
        const x = i % width;
        const y = (i / width) | 0;
        push(x - 1, y); push(x + 1, y); push(x, y - 1); push(x, y + 1);
    }
    return mask;
}

/** 中位切分量化 */
function medianCut(samples, target) {
    function makeBox(px) {
        let minR = 255, minG = 255, minB = 255, maxR = 0, maxG = 0, maxB = 0;
        let sr = 0, sg = 0, sb = 0;
        for (const p of px) {
            if (p[0] < minR) minR = p[0];
            if (p[1] < minG) minG = p[1];
            if (p[2] < minB) minB = p[2];
            if (p[0] > maxR) maxR = p[0];
            if (p[1] > maxG) maxG = p[1];
            if (p[2] > maxB) maxB = p[2];
            sr += p[0]; sg += p[1]; sb += p[2];
        }
        const n = px.length || 1;
        return {
            px,
            range: {
                r: maxR - minR,
                g: maxG - minG,
                b: maxB - minB
            },
            avg: [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)]
        };
    }

    let boxes = [makeBox(samples)];

    while (boxes.length < target) {
        let idx = -1;
        let best = 0;
        for (let i = 0; i < boxes.length; i++) {
            const b = boxes[i];
            if (b.px.length < 2) continue;
            const v = Math.max(b.range.r, b.range.g, b.range.b);
            if (v > best) { best = v; idx = i; }
        }
        if (idx < 0) break;

        const box = boxes[idx];
        const ch = box.range.r >= box.range.g && box.range.r >= box.range.b ? 0
            : (box.range.g >= box.range.b ? 1 : 2);
        const sorted = box.px.slice().sort((a, b) => a[ch] - b[ch]);
        const mid = sorted.length >> 1;
        boxes.splice(idx, 1, makeBox(sorted.slice(0, mid)), makeBox(sorted.slice(mid)));
        if (boxes[boxes.length - 1].px.length === 0) boxes.pop();
    }

    return boxes.map(b => b.avg);
}

function toHex(c) {
    return '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * @param {string} file
 * @param {object} o
 */
function convert(file, o) {
    const buf = fs.readFileSync(file);
    const img = decodePNG(buf);
    const { width, height, data } = img;

    const bg = o.cutWhite ? cutBackground(img, 238) : null;

    const isOpaque = (i) => {
        if (bg && bg[i]) return false;
        return data[i * 4 + 3] >= o.alpha;
    };

    // 采样做量化（控制内存/耗时）
    const totalPx = width * height;
    const stride = Math.max(1, Math.floor(totalPx / 40000));
    const samples = [];
    for (let i = 0; i < totalPx; i += stride) {
        if (!isOpaque(i)) continue;
        const off = i * 4;
        samples.push([data[off], data[off + 1], data[off + 2]]);
    }
    if (samples.length === 0) throw new Error('整张图都是透明/白底，没有可用的主体');

    let palette = medianCut(samples, o.colors);

    // 降采样：每个格子取块内平均色，再吸附到调色板
    const size = o.size;
    const cells = new Int8Array(size * size).fill(-1);
    const blockW = width / size;
    const blockH = height / size;

    for (let gy = 0; gy < size; gy++) {
        for (let gx = 0; gx < size; gx++) {
            const x0 = Math.floor(gx * blockW);
            const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((gx + 1) * blockW)));
            const y0 = Math.floor(gy * blockH);
            const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((gy + 1) * blockH)));

            let r = 0, g = 0, b = 0, cnt = 0, opaque = 0, total = 0;
            for (let y = y0; y < y1; y++) {
                for (let x = x0; x < x1; x++) {
                    const i = y * width + x;
                    total++;
                    if (!isOpaque(i)) continue;
                    opaque++;
                    const off = i * 4;
                    r += data[off]; g += data[off + 1]; b += data[off + 2];
                    cnt++;
                }
            }

            if (cnt === 0 || opaque / total < 0.5) continue;
            r /= cnt; g /= cnt; b /= cnt;

            let bestIdx = 0;
            let bestDist = Infinity;
            for (let p = 0; p < palette.length; p++) {
                const c = palette[p];
                const d = (c[0] - r) * (c[0] - r) + (c[1] - g) * (c[1] - g) + (c[2] - b) * (c[2] - b);
                if (d < bestDist) { bestDist = d; bestIdx = p; }
            }
            cells[gy * size + gx] = bestIdx;
        }
    }

    // 去掉没用到的颜色并重排
    const used = new Set();
    for (let i = 0; i < cells.length; i++) if (cells[i] >= 0) used.add(cells[i]);
    if (used.size === 0) throw new Error('降采样后所有格子都是空的，请调整 --size 或换一张图');

    const map = new Map();
    const finalPalette = [];
    [...used].sort((a, b) => a - b).forEach((oldIdx, newIdx) => {
        map.set(oldIdx, newIdx);
        finalPalette.push(toHex(palette[oldIdx]));
    });

    let grid = '';
    for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        grid += c < 0 ? '.' : BASE36[map.get(c)];
    }

    return { size, palette: finalPalette, grid };
}

function nextId(dir) {
    let max = 0;
    for (const f of fs.readdirSync(dir)) {
        const m = /^(\d{3})\.js$/.exec(f);
        if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return String(max + 1).padStart(3, '0');
}

function rebuildIndex(dir) {
    const ids = fs.readdirSync(dir)
        .filter(f => /^\d{3}\.js$/.test(f))
        .sort();
    const body = [
        '// 由 tools/image2level.mjs --append 自动重建。',
        'module.exports = [',
        ...ids.map((f, i) => `    require('./${f}')${i < ids.length - 1 ? ',' : ''}`),
        '];',
        ''
    ].join('\n');
    fs.writeFileSync(path.join(dir, 'index.js'), body, 'utf8');
    return ids.length;
}

// ———————————————————— 主流程 ————————————————————

const levelKit = require(path.join(ROOT, 'src/core/level.js'));
let autoId = opts.id || nextId(OUT_DIR);

for (const file of inputs) {
    const abs = path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
    if (!fs.existsSync(abs)) {
        console.error('找不到文件: ' + file);
        process.exitCode = 1;
        continue;
    }

    try {
        const result = convert(abs, opts);
        const id = opts.id || autoId;
        if (!opts.id) autoId = String(parseInt(autoId, 10) + 1).padStart(3, '0');

        const level = {
            id,
            name: opts.name || path.basename(file, path.extname(file)),
            size: result.size,
            palette: result.palette,
            grid: result.grid
        };

        // 用游戏自己的解析器校验一遍，避免产出坏数据
        levelKit.parse(level);

        const body = [
            '// 由 tools/image2level.mjs 自动生成，不要手改。',
            'module.exports = ' + JSON.stringify(level, null, 4).replace(/"([a-zA-Z]+)":/g, (m, k) => k + ':') + ';',
            ''
        ].join('\n');

        const outFile = path.join(OUT_DIR, id + '.js');
        fs.writeFileSync(outFile, body, 'utf8');

        const dots = (result.grid.match(/\./g) || []).length;
        console.log(
            `${id}  ${level.name}  ${result.size}x${result.size}  ${result.palette.length}色  ` +
            `空格 ${dots}  → ${path.relative(ROOT, outFile)}`
        );
    } catch (e) {
        console.error(`✗ ${file}: ${e.message}`);
        process.exitCode = 1;
    }
}

if (opts.append) {
    const n = rebuildIndex(OUT_DIR);
    console.log(`已重建 ${path.relative(ROOT, path.join(OUT_DIR, 'index.js'))}（共 ${n} 关）`);
}
