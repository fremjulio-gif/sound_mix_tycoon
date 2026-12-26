#!/usr/bin/env node
/**
 * Rives nettes : champ de distance signé au bord de l'eau (assets/nantes/water.png) et tracé des quais (quays.json).
 * Remplace la pente de 50 m qui faisait marcher le joueur au-dessus du sol visible.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { HALF_EXTENT, cleanRing, l93ToLocal, polygonParts } from './build_nantes_tiles.mjs';
const ROOT = path.resolve(import.meta.dirname, '..'), OUT = path.join(ROOT, 'assets', 'nantes');
const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'raw_data', 'nantes', 'ign_water.json'), 'utf8')), feats = Array.isArray(raw) ? raw : raw.features;
const N = 1400, PX = (2 * HALF_EXTENT) / N, R = 12, rings = [];
for (const f of feats) for (const poly of polygonParts(f.geometry)) poly.forEach((r, i) => { const ring = cleanRing(r); if (ring && ring.length > 2) rings.push({ ring, hole: i > 0 }); });
const inside = new Uint8Array(N * N), dist = new Float32Array(N * N).fill(R);
for (let j = 0; j < N; j++) { // remplissage pair-impair, trous compris
    const z = -HALF_EXTENT + (j + 0.5) * PX, xs = [];
    for (const { ring } of rings) for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[k]; if ((zi > z) !== (zj > z)) xs.push(((xj - xi) * (z - zi)) / (zj - zi) + xi); }
    xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let q = Math.max(0, Math.ceil((xs[i] + HALF_EXTENT) / PX - 0.5)); q < N && -HALF_EXTENT + (q + 0.5) * PX < xs[i + 1]; q++) inside[j * N + q] = 1;
}
const quays = [];
for (const { ring } of rings) {
    let run = [];
    const flush = () => { if (run.length > 1) quays.push(run.flatMap(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10])); run = []; };
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
        for (let j = Math.max(0, Math.floor((Math.min(a[1], b[1]) - R + HALF_EXTENT) / PX)); j <= Math.min(N - 1, Math.ceil((Math.max(a[1], b[1]) + R + HALF_EXTENT) / PX)); j++) for (let q = Math.max(0, Math.floor((Math.min(a[0], b[0]) - R + HALF_EXTENT) / PX)); q <= Math.min(N - 1, Math.ceil((Math.max(a[0], b[0]) + R + HALF_EXTENT) / PX)); q++) {
            const x = -HALF_EXTENT + (q + 0.5) * PX, z = -HALF_EXTENT + (j + 0.5) * PX, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t), k = j * N + q; if (d < dist[k]) dist[k] = d;
        }
        // une rive partagée par deux plans d'eau (écluse, limite administrative) n'est pas un quai
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], l = Math.sqrt(L2), nx = -dz / l * 2.5, nz = dx / l * 2.5, wet = (x, z) => { const q = Math.floor((x + HALF_EXTENT) / PX), j = Math.floor((z + HALF_EXTENT) / PX); return q < 0 || j < 0 || q >= N || j >= N ? 2 : inside[j * N + q]; }, s1 = wet(m[0] + nx, m[1] + nz), s2 = wet(m[0] - nx, m[1] - nz);
        const ok = l > 0.2 && s1 + s2 === 1 && Math.abs(m[0]) < HALF_EXTENT && Math.abs(m[1]) < HALF_EXTENT;
        if (ok) { if (!run.length) run.push(a); run.push(b); } else flush();
    }
    flush();
}
const rows = Buffer.alloc(N * (N + 1)); for (let j = 0; j < N; j++) for (let q = 0; q < N; q++) { const k = j * N + q; rows[j * (N + 1) + 1 + q] = Math.round(127.5 + (inside[k] ? 1 : -1) * Math.min(1, dist[k] / R) * 127.5); }
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }), crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const h = Buffer.alloc(8); h.writeUInt32BE(d.length); h.write(t, 4); const e = Buffer.alloc(4); e.writeUInt32BE(crc(Buffer.concat([h.subarray(4), d]))); return Buffer.concat([h, d, e]); }, ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 0;
fs.writeFileSync(path.join(OUT, 'water.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
fs.writeFileSync(path.join(OUT, 'quays.json'), JSON.stringify(quays)); let km = 0; quays.forEach((q) => { for (let i = 2; i < q.length; i += 2) km += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]) / 1000; });
console.log({ quais: quays.length, km: +km.toFixed(1), eau: +(inside.reduce((a, b) => a + b, 0) / N / N).toFixed(3), ko: Math.round(fs.statSync(path.join(OUT, 'water.png')).size / 1024) });
