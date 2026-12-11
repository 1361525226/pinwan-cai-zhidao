/**
 * 生成内置样例关卡（程序化画图，不依赖任何图片素材）。
 * 运行：node tools/make-samples.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LEVEL_DIR = path.join(ROOT, 'levels');

const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';

function createCanvas(size) {
    const cells = new Int8Array(size * size).fill(-1);

    function set(x, y, c) {
        const xi = Math.round(x);
        const yi = Math.round(y);
        if (xi < 0 || yi < 0 || xi >= size || yi >= size) return;
        cells[yi * size + xi] = c;
    }

    function ellipse(cx, cy, rx, ry, c) {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const nx = ((x + 0.5) / size - cx) / rx;
                const ny = ((y + 0.5) / size - cy) / ry;
                if (nx * nx + ny * ny <= 1) set(x, y, c);
            }
        }
    }

    function rect(x0, y0, x1, y1, c) {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const nx = (x + 0.5) / size;
                const ny = (y + 0.5) / size;
                if (nx >= x0 && nx <= x1 && ny >= y0 && ny <= y1) set(x, y, c);
            }
        }
    }

    function triangle(p1, p2, p3, c) {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const px = (x + 0.5) / size;
                const py = (y + 0.5) / size;
                const d1 = sign(px, py, p1, p2);
                const d2 = sign(px, py, p2, p3);
                const d3 = sign(px, py, p3, p1);
                const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
                const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
                if (!(hasNeg && hasPos)) set(x, y, c);
            }
        }
    }

    function sign(x, y, a, b) {
        return (x - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (y - b[1]);
    }

    /** 把已有区域内、与外边界相邻的格子换成另一色，做描边 */
    function outline(colorIndexIn, edgeColor) {
        const src = cells.slice();
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const i = y * size + x;
                if (src[i] !== colorIndexIn) continue;
                const around = [[1, 0], [-1, 0], [0, 1], [0, -1]];
                for (const [dx, dy] of around) {
                    const nx = x + dx;
                    const ny = y + dy;
                    if (nx < 0 || ny < 0 || nx >= size || ny >= size || src[ny * size + nx] === -1) {
                        cells[i] = edgeColor;
                        break;
                    }
                }
            }
        }
    }

    return { size, cells, set, ellipse, rect, triangle, outline };
}

function toLevel(id, name, canvas, palette) {
    let grid = '';
    for (let i = 0; i < canvas.cells.length; i++) {
        const c = canvas.cells[i];
        grid += c < 0 ? '.' : BASE36[c];
    }
    return { id, name, size: canvas.size, palette, grid };
}

// ———————————————————— 图案 1：爱心 20×20 ————————————————————

function makeHeart() {
    const size = 20;
    const c = createCanvas(size);
    const PALETTE = ['#7A2B3A', '#E8546B', '#FF8FA0', '#FFF1F3'];

    const scale = 2.8;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const px = ((x + 0.5) / size) * scale - 1.4;
            const py = 1.425 - ((y + 0.5) / size) * scale;
            const t = px * px + py * py - 1;
            if (t * t * t - px * px * py * py * py <= 0) {
                c.set(x, y, 1);
            }
        }
    }
    c.outline(1, 0);

    // 高光
    c.ellipse(0.36, 0.30, 0.07, 0.055, 3);
    c.outline(3, 2);

    return toLevel('001', '爱心', c, PALETTE);
}

// ———————————————————— 图案 2：蘑菇 20×20 ————————————————————

function makeMushroom() {
    const size = 20;
    const c = createCanvas(size);
    const PALETTE = ['#5E3226', '#D8483C', '#FFF6E9', '#F0DCBE'];

    // 菌柄
    c.rect(0.36, 0.56, 0.64, 0.92, 3);
    c.outline(3, 0);

    // 菌盖
    c.ellipse(0.5, 0.42, 0.40, 0.30, 1);
    c.outline(1, 0);

    // 白点
    c.ellipse(0.34, 0.34, 0.085, 0.075, 2);
    c.ellipse(0.63, 0.31, 0.07, 0.062, 2);
    c.ellipse(0.51, 0.50, 0.055, 0.05, 2);
    c.ellipse(0.24, 0.46, 0.045, 0.04, 2);

    return toLevel('002', '蘑菇', c, PALETTE);
}

// ———————————————————— 图案 3：小猫 24×24 ————————————————————

function makeCat() {
    const size = 24;
    const c = createCanvas(size);
    const PALETTE = ['#4A3A33', '#F2A65A', '#D9822B', '#FFF7EE', '#2B2B33'];

    // 耳朵
    c.triangle([0.21, 0.46], [0.26, 0.13], [0.47, 0.30], 1);
    c.triangle([0.79, 0.46], [0.74, 0.13], [0.53, 0.30], 1);

    // 头
    c.ellipse(0.5, 0.58, 0.32, 0.28, 1);

    // 描边
    c.outline(1, 2);

    // 脸部白斑
    c.ellipse(0.5, 0.67, 0.17, 0.12, 3);

    // 眼睛
    c.ellipse(0.405, 0.555, 0.048, 0.055, 4);
    c.ellipse(0.595, 0.555, 0.048, 0.055, 4);

    // 鼻子
    c.ellipse(0.5, 0.645, 0.032, 0.024, 2);

    // 耳朵内侧
    c.triangle([0.26, 0.39], [0.29, 0.20], [0.42, 0.32], 3);
    c.triangle([0.74, 0.39], [0.71, 0.20], [0.58, 0.32], 3);

    return toLevel('003', '小猫', c, PALETTE);
}

// ———————————————————— 输出 ————————————————————

const levels = [makeHeart(), makeMushroom(), makeCat()];

fs.mkdirSync(LEVEL_DIR, { recursive: true });

for (const level of levels) {
    const body = [
        '// 由 tools/make-samples.mjs 自动生成，不要手改。',
        'module.exports = ' + JSON.stringify(level, null, 4).replace(/"([a-zA-Z]+)":/g, (m, k) => k + ':') + ';',
        ''
    ].join('\n');
    fs.writeFileSync(path.join(LEVEL_DIR, level.id + '.js'), body, 'utf8');
    console.log(`已生成 levels/${level.id}.js  ${level.size}x${level.size}  ${level.palette.length}色  ${level.name}`);
}

const indexBody = [
    '// 由 tools/make-samples.mjs 自动生成，不要手改。',
    '// 新增关卡：把 xxx.js 放到本目录，并在下面的数组里追加 require。',
    'module.exports = [',
    ...levels.map((l, i) => `    require('./${l.id}.js')${i < levels.length - 1 ? ',' : ''}`),
    '];',
    ''
].join('\n');
fs.writeFileSync(path.join(LEVEL_DIR, 'index.js'), indexBody, 'utf8');
console.log('已生成 levels/index.js');
