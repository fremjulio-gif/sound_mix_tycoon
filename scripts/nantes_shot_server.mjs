import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn, spawnSync } from 'child_process';

const ROOT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SHOTS_DIR = path.join(ROOT_DIR, 'nantes_shots');
const EXPORTS_DIR = path.join(ROOT_DIR, 'exports');
const EXPORT_SCRIPT = path.join(ROOT_DIR, 'scripts', 'export_teaser_mp4.mjs');
const PORT = Number(process.env.PORT || 8767);

fs.mkdirSync(SHOTS_DIR, { recursive: true });
fs.mkdirSync(EXPORTS_DIR, { recursive: true });

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.wasm': 'application/wasm',
    '.ico': 'image/x-icon',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm'
};

const exportJobs = new Map();
let activeExportJobId = null;

function hasFfmpeg() {
    for (const bin of ['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']) {
        try {
            const res = spawnSync(bin, ['-version'], { stdio: 'ignore' });
            if (res.status === 0) return true;
        } catch {}
    }
    return false;
}

function sendJson(res, status, obj) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify(obj));
}

function safeResolve(baseDir, relPath) {
    const clean = decodeURIComponent(relPath.split('?')[0]).replace(/^\/+/, '');
    const full = path.resolve(baseDir, clean || 'index.html');
    if (full !== baseDir && !full.startsWith(baseDir + path.sep)) return null;
    return full;
}

const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);

    if (req.method === 'GET' && urlObj.pathname === '/__export_teaser_capabilities') {
        sendJson(res, 200, {
            ok: true,
            localExport: true,
            ffmpeg: hasFfmpeg(),
            busy: Boolean(activeExportJobId)
        });
        return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/__export_teaser_status') {
        const id = String(urlObj.searchParams.get('id') || '');
        const job = exportJobs.get(id);
        if (!job) {
            sendJson(res, 404, { ok: false, error: 'Job introuvable' });
            return;
        }
        sendJson(res, 200, {
            status: job.status,
            frame: job.frame,
            total: job.total,
            pct: job.pct,
            downloadUrl: job.downloadUrl,
            error: job.error
        });
        return;
    }

    if (req.method === 'POST' && urlObj.pathname === '/__export_teaser_mp4') {
        if (activeExportJobId) {
            sendJson(res, 409, { ok: false, error: 'Un export MP4 est déjà en cours.' });
            return;
        }
        if (!hasFfmpeg()) {
            sendJson(res, 400, { ok: false, error: 'ffmpeg introuvable. Installez-le : brew install ffmpeg' });
            return;
        }
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let body = {};
            try {
                body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
            } catch {}

            const cleanFeed = Boolean(body.cleanFeed);
            const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const filename = cleanFeed
                ? `bounce_it_teaser_1080p60_clean_${Date.now()}.mp4`
                : `bounce_it_teaser_1080p60_${Date.now()}.mp4`;
            const outRel = `exports/${filename}`;

            const args = [EXPORT_SCRIPT, `--port=${PORT}`, `--out=${outRel}`];
            if (cleanFeed) args.push('--clean');
            if (body.start !== undefined) args.push(`--start=${Number(body.start)}`);
            if (body.end !== undefined) args.push(`--end=${Number(body.end)}`);
            if (body.fps !== undefined) args.push(`--fps=${Number(body.fps)}`);

            const job = {
                id: jobId,
                status: 'running',
                frame: 0,
                total: 0,
                pct: 0,
                downloadUrl: null,
                error: null
            };
            exportJobs.set(jobId, job);
            activeExportJobId = jobId;

            const child = spawn(process.execPath, args, {
                cwd: ROOT_DIR,
                stdio: ['ignore', 'pipe', 'pipe']
            });

            let stdoutBuf = '';
            let stderrBuf = '';
            child.stdout.on('data', (chunk) => {
                stdoutBuf += chunk.toString();
                const lines = stdoutBuf.split('\n');
                stdoutBuf = lines.pop() || '';
                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed.startsWith('{')) continue;
                    try {
                        const msg = JSON.parse(trimmed);
                        if (typeof msg.frame === 'number') job.frame = msg.frame;
                        if (typeof msg.total === 'number') job.total = msg.total;
                        if (typeof msg.pct === 'number') job.pct = msg.pct;
                        if (msg.done) {
                            job.downloadUrl = `/${outRel}`;
                        }
                    } catch {}
                }
            });
            child.stderr.on('data', (chunk) => {
                stderrBuf = (stderrBuf + chunk.toString()).slice(-1000);
            });
            child.on('error', (err) => {
                job.status = 'error';
                job.error = err.message;
                if (activeExportJobId === jobId) activeExportJobId = null;
            });
            child.on('close', (code) => {
                if (activeExportJobId === jobId) activeExportJobId = null;
                if (code === 0 && job.downloadUrl) {
                    job.status = 'done';
                    job.pct = 100;
                } else {
                    job.status = 'error';
                    job.error = stderrBuf || `Export terminé avec le code ${code}`;
                }
            });

            sendJson(res, 200, { ok: true, jobId });
        });
        return;
    }

    if (req.method === 'POST' && urlObj.pathname === '/__save_shot') {
        const rawName = String(urlObj.searchParams.get('name') || 'shot.png').replace(/[^a-zA-Z0-9._/-]/g, '_');
        const dest = safeResolve(SHOTS_DIR, rawName);
        if (!dest) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Invalid shot path' }));
            return;
        }
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            try {
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                const buf = Buffer.concat(chunks);
                fs.writeFileSync(dest, buf);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: true, bytes: buf.length, file: path.relative(ROOT_DIR, dest) }));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: e.message }));
            }
        });
        return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
    }

    const filePath = safeResolve(ROOT_DIR, urlObj.pathname === '/' ? 'index.html' : urlObj.pathname);
    if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const headers = {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
    };
    if (urlObj.pathname.startsWith('/exports/') && ext === '.mp4') {
        headers['Content-Disposition'] = `attachment; filename="${path.basename(filePath)}"`;
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
        res.end();
        return;
    }
    fs.createReadStream(filePath).pipe(res);
});

server.maxConnections = 256;
server.keepAliveTimeout = 10000;
server.listen(PORT, () => {
    console.log(`[nantes_shot_server] Listening on http://localhost:${PORT} (ROOT=${ROOT_DIR})`);
});
