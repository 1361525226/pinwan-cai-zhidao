/**
 * 关卡质检：把关卡渲染成 PNG，用肉眼看"拼完是否认得出来"。
 * 这是内容流水线里唯一需要人做的事（proc 判断认不认得），所以做成一条命令。
 *
 * 运行：node tools/level2png.mjs [levels/001.js ...] [--scale 16]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { encodePNG } from './lib/png.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
let scale = 16;
const files = [];

for (let i = 0; i < args.length; i++) {
    if (args[i] === '--scale') {
        scale = parseInt(args[++i], 10) || 16;
        continue;
    }
    if (args[i] === '--out') {
        i++; // 兼容旧参数，忽略
        continue;
    }
    files.push(args[i]);
}

if (files.length === 0) {
    const levelDir = path.join(ROOT, 'levels');
    for (const f of fs.readdirSync(levelDir)) {
        if (/^\d{3}\.js$/.test(f)) files.push(path.join('levels', f));
    }
}

const outDir = path.join(os.tmpdir(), 'pinwan-preview');
fs.mkdirSync(outDir, { recursive: true });

function hexToRgb(hex) {
    const s = hex.replace('#', '');
    return [
        parseInt(s.slice(0, 2), 16),
        parseInt(s.slice(2, 4), 16),
        parseInt(s.slice(4, 6), 16)
    ];
}

const BG = [233, 231, 239, 255];

for (const rel of files) {
    const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
    const level = require(abs);
    const n = level.size;

    const px = n * scale;
    const rgba = Buffer.alloc(px * px * 4);

    // 底板
    for (let i = 0; i < px * px; i++) {
        rgba[i * 4] = BG[0];
        rgba[i * 4 + 1] = BG[1];
        rgba[i * 4 + 2] = BG[2];
        rgba[i * 4 + 3] = 255;
    }

    const colors = level.palette.map(hexToRgb);

    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            const ch = level.grid[y * n + x];
            const idx = ch === '.' ? -1 : '0123456789abcdefghijklmnopqrstuvwxyz'.indexOf(ch);
            const color = idx >= 0 ? colors[idx] : null;

            for (let sy = 0; sy < scale; sy++) {
                for (let sx = 0; sx < scale; sx++) {
                    const gx = x * scale + sx;
                    const gy = y * scale + sy;
                    const o = (gy * px + gx) * 4;
                    if (color) {
                        // 留缝，视觉上更像拼豆
                        const edge = sx === 0 || sy === 0;
                        rgba[o] = edge ? color[0] * 0.88 : color[0];
                        rgba[o + 1] = edge ? color[1] * 0.88 : color[1];
                        rgba[o + 2] = edge ? color[2] * 0.88 : color[2];
                    } else {
                        rgba[o] = BG[0];
                        rgba[o + 1] = BG[1];
                        rgba[o + 2] = BG[2];
                    }
                    rgba[o + 3] = 255;
                }
            }
        }
    }

    const file = path.join(outDir, `${level.id}_${n}x${n}.png`);
    fs.writeFileSync(file, encodePNG(px, px, rgba, 1));
    console.log(`${level.id} ${level.name} ${n}x${n} → ${file}`);
}
