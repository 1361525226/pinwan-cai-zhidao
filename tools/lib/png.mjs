/**
 * 零依赖 PNG 编解码（只支持 8bit、非交错，覆盖 AI 生图的绝大多数情况）。
 * 解码用于 image2level，编码用于把关卡渲染成 PNG 做人工质检。
 */
import zlib from 'node:zlib';

// ———————————————————— 编码 ————————————————————

const CRC_TABLE = (() => {
    const table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[n] = c;
    }
    return table;
})();

function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const body = Buffer.concat([typeBuf, data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
}

/**
 * @param {number} width
 * @param {number} height
 * @param {Buffer} rgba  长度 width*height*4
 * @param {number} [scale] 最近邻放大倍数，方便肉眼看
 * @returns {Buffer}
 */
export function encodePNG(width, height, rgba, scale = 1) {
    const s = Math.max(1, Math.round(scale));
    const w = width * s;
    const h = height * s;

    const stride = w * 4;
    const raw = Buffer.alloc(h * (stride + 1));
    for (let y = 0; y < h; y++) {
        const rowOffset = y * (stride + 1);
        raw[rowOffset] = 0; // filter: none
        const sy = (y / s) | 0;
        for (let x = 0; x < w; x++) {
            const sx = (x / s) | 0;
            const src = (sy * width + sx) * 4;
            const dst = rowOffset + 1 + x * 4;
            raw[dst] = rgba[src];
            raw[dst + 1] = rgba[src + 1];
            raw[dst + 2] = rgba[src + 2];
            raw[dst + 3] = rgba[src + 3];
        }
    }

    const idat = zlib.deflateSync(raw, { level: 9 });

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;   // bit depth
    ihdr[9] = 6;   // color type: RGBA
    ihdr[10] = 0;  // compression
    ihdr[11] = 0;  // filter
    ihdr[12] = 0;  // interlace

    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', idat),
        chunk('IEND', Buffer.alloc(0))
    ]);
}

// ———————————————————— 解码 ————————————————————

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/**
 * @param {Buffer} buf
 * @returns {{width:number, height:number, data:Buffer}} data 为 RGBA
 */
export function decodePNG(buf) {
    if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) {
        throw new Error('不是有效的 PNG 文件');
    }

    let pos = 8;
    let width = 0, height = 0, bitDepth = 8, colorType = 6, interlace = 0;
    let plte = null, trns = null;
    const idat = [];

    while (pos + 8 <= buf.length) {
        const len = buf.readUInt32BE(pos);
        const type = buf.toString('ascii', pos + 4, pos + 8);
        const data = buf.subarray(pos + 8, pos + 8 + len);
        pos += 12 + len;

        if (type === 'IHDR') {
            width = data.readUInt32BE(0);
            height = data.readUInt32BE(4);
            bitDepth = data[8];
            colorType = data[9];
            interlace = data[12];
        } else if (type === 'PLTE') {
            plte = data;
        } else if (type === 'tRNS') {
            trns = data;
        } else if (type === 'IDAT') {
            idat.push(data);
        } else if (type === 'IEND') {
            break;
        }
    }

    if (!width || !height) throw new Error('PNG 缺少 IHDR');
    if (bitDepth !== 8) throw new Error(`仅支持 8bit PNG，当前为 ${bitDepth}bit，请先转换`);
    if (interlace) throw new Error('不支持交错（interlaced）PNG，请先转换');

    const channels = CHANNELS[colorType];
    if (!channels) throw new Error('不支持的 PNG 颜色类型: ' + colorType);

    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = width * channels;
    const out = Buffer.alloc(height * stride);

    let p = 0;
    for (let y = 0; y < height; y++) {
        const filter = raw[p++];
        const rowStart = y * stride;
        const prevStart = (y - 1) * stride;

        for (let x = 0; x < stride; x++) {
            const rawByte = raw[p++];
            let a = 0, b = 0, c = 0;
            if (x >= channels) a = out[rowStart + x - channels];
            if (y > 0) b = out[prevStart + x];
            if (x >= channels && y > 0) c = out[prevStart + x - channels];

            let v;
            switch (filter) {
                case 0: v = rawByte; break;
                case 1: v = rawByte + a; break;
                case 2: v = rawByte + b; break;
                case 3: v = rawByte + ((a + b) >> 1); break;
                case 4: {
                    const pa = Math.abs(b - c);
                    const pb = Math.abs(a - c);
                    const pc = Math.abs(a + b - 2 * c);
                    const pr = pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
                    v = rawByte + pr;
                    break;
                }
                default: throw new Error('未知滤波类型: ' + filter);
            }
            out[rowStart + x] = v & 0xff;
        }
    }

    const rgba = Buffer.alloc(width * height * 4);

    for (let i = 0, n = width * height; i < n; i++) {
        const dst = i * 4;
        if (colorType === 6) {
            const src = i * 4;
            rgba[dst] = out[src];
            rgba[dst + 1] = out[src + 1];
            rgba[dst + 2] = out[src + 2];
            rgba[dst + 3] = out[src + 3];
        } else if (colorType === 2) {
            const src = i * 3;
            rgba[dst] = out[src];
            rgba[dst + 1] = out[src + 1];
            rgba[dst + 2] = out[src + 2];
            rgba[dst + 3] = 255;
        } else if (colorType === 0) {
            const g = out[i];
            rgba[dst] = g;
            rgba[dst + 1] = g;
            rgba[dst + 2] = g;
            rgba[dst + 3] = 255;
        } else if (colorType === 4) {
            const src = i * 2;
            rgba[dst] = out[src];
            rgba[dst + 1] = out[src];
            rgba[dst + 2] = out[src];
            rgba[dst + 3] = out[src + 1];
        } else if (colorType === 3) {
            const idx = out[i];
            const pi = idx * 3;
            rgba[dst] = plte[pi];
            rgba[dst + 1] = plte[pi + 1];
            rgba[dst + 2] = plte[pi + 2];
            rgba[dst + 3] = trns && idx < trns.length ? trns[idx] : 255;
        }
    }

    return { width, height, data: rgba };
}
