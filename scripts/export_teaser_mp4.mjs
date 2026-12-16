import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function parseArgs(argv) {
    const opts = {
        clean: false,
        fps: 60,
        width: 1920,
        height: 1080,
        start: 0,
        end: 24.8,
        port: Number(process.env.PORT || 8767),
        format: 'jpeg',
        out: ''
    };
    for (const arg of argv) {
        if (arg === '--clean') opts.clean = true;
        else if (arg.startsWith('--fps=')) opts.fps = Math.max(1, Number(arg.slice(6)) || 60);
        else if (arg.startsWith('--width=')) opts.width = Math.max(320, Number(arg.slice(8)) || 1920);
        else if (arg.startsWith('--height=')) opts.height = Math.max(180, Number(arg.slice(9)) || 1080);
        else if (arg.startsWith('--start=')) opts.start = Math.max(0, Number(arg.slice(8)) || 0);
        else if (arg.startsWith('--end=')) opts.end = Math.min(24.8, Math.max(0.05, Number(arg.slice(6)) || 24.8));
        else if (arg.startsWith('--port=')) opts.port = Number(arg.slice(7)) || opts.port;
        else if (arg.startsWith('--format=')) opts.format = arg.slice(9) === 'png' ? 'png' : 'jpeg';
        else if (arg.startsWith('--out=')) opts.out = arg.slice(6);
    }
    if (opts.end <= opts.start) opts.end = Math.min(24.8, opts.start + 0.5);
    if (!opts.out) {
        opts.out = opts.clean
            ? 'exports/bounce_it_teaser_1080p60_clean.mp4'
            : 'exports/bounce_it_teaser_1080p60.mp4';
    }
    return opts;
}

function findBinary(candidates) {
    for (const c of candidates) {
        if (!c) continue;
        if (path.isAbsolute(c)) {
            if (fs.existsSync(c)) return c;
        } else {
            const res = spawnSync('which', [c], { encoding: 'utf8' });
            if (res.status === 0 && res.stdout.trim()) return res.stdout.trim().split('\n')[0];
        }
    }
    return null;
}

function resolveFfmpeg() {
    return findBinary(['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']);
}

function resolveBrowser() {
    return findBinary([
        process.env.CHROME_BIN,
        '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        'google-chrome',
        'chromium',
        'chromium-browser'
    ]);
}

function ensureGitignoreExports() {
    const giPath = path.join(ROOT_DIR, '.gitignore');
    if (!fs.existsSync(giPath)) return;
    const raw = fs.readFileSync(giPath, 'utf8');
    const lines = raw.split(/\r?\n/).map(l => l.trim());
    if (!lines.includes('exports/') && !lines.includes('exports')) {
        const prefix = raw.endsWith('\n') || raw.length === 0 ? '' : '\n';
        fs.appendFileSync(giPath, `${prefix}exports/\n`);
    }
}

async function getWsTarget(cdpPort) {
    for (let i = 0; i < 50; i++) {
        try {
            const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
            const list = await res.json();
            const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
            if (page) return page.webSocketDebuggerUrl;
        } catch {}
        await new Promise(r => setTimeout(r, 200));
    }
    throw new Error('Délai dépassé en attente de Brave/Chromium CDP.');
}

function createCdpClient(wsUrl) {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();

    ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data.toString());
        if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else resolve(msg.result);
        }
    };

    const ready = new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
    });

    const call = (method, params = {}) => new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
    });

    return { ws, ready, call };
}

async function writeFrameToStdin(stdin, buf) {
    if (stdin.write(buf)) return;
    await new Promise((resolve, reject) => {
        const onDrain = () => {
            cleanup();
            resolve();
        };
        const onErr = (err) => {
            cleanup();
            reject(err);
        };
        const cleanup = () => {
            stdin.off('drain', onDrain);
            stdin.off('error', onErr);
        };
        stdin.once('drain', onDrain);
        stdin.once('error', onErr);
    });
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const ffmpegBin = resolveFfmpeg();
    if (!ffmpegBin) {
        console.error('Erreur : ffmpeg introuvable. Installez-le avec : brew install ffmpeg');
        process.exit(1);
    }

    const browserBin = resolveBrowser();
    if (!browserBin) {
        console.error('Erreur : Brave/Chromium introuvable (définissez CHROME_BIN si besoin).');
        process.exit(1);
    }

    const outPath = path.isAbsolute(opts.out) ? opts.out : path.resolve(ROOT_DIR, opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    ensureGitignoreExports();

    const cdpPort = 9240 + Math.floor(Math.random() * 500);
    const userDataDir = `/tmp/bounce_teaser_export_${Date.now()}_${process.pid}`;
    fs.mkdirSync(userDataDir, { recursive: true });

    const appUrl = `http://localhost:${opts.port}/index.html`;
    const browserProc = spawn(browserBin, [
        '--headless=new',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        `--window-size=${opts.width},${opts.height}`,
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--use-gl=angle',
        '--use-angle=metal',
        '--no-first-run',
        '--no-default-browser-check',
        '--disk-cache-size=1',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        appUrl
    ], { stdio: 'ignore' });

    let ffmpegProc = null;

    const cleanup = () => {
        try { browserProc.kill('SIGKILL'); } catch {}
        try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    };

    try {
        const wsUrl = await getWsTarget(cdpPort);
        const cdp = createCdpClient(wsUrl);
        await cdp.ready;

        await cdp.call('Runtime.enable');
        await cdp.call('Page.enable');
        await cdp.call('Emulation.setDeviceMetricsOverride', {
            width: opts.width,
            height: opts.height,
            deviceScaleFactor: 1,
            mobile: false
        });

        // Attend que window.startCityTeaser soit prêt
        const bootStart = Date.now();
        while (Date.now() - bootStart < 30000) {
            const check = await cdp.call('Runtime.evaluate', {
                expression: 'typeof window.startCityTeaser === "function" && typeof window._teaserSeek === "function"',
                returnByValue: true
            });
            if (check?.result?.value === true) break;
            await new Promise(r => setTimeout(r, 150));
        }

        // Lance le teaser et applique Clean Feed si demandé
        await cdp.call('Runtime.evaluate', {
            expression: `(() => {
                if (typeof window._teaserSetCleanFeed === 'function') window._teaserSetCleanFeed(${opts.clean ? 'true' : 'false'});
                window.startCityTeaser();
            })()`,
            returnByValue: true
        });

        // Attend la fin du préchargement (phase === 'playing')
        const preloadStart = Date.now();
        let readyState = null;
        while (Date.now() - preloadStart < 60000) {
            const stRes = await cdp.call('Runtime.evaluate', {
                expression: 'window._teaserState ? window._teaserState() : null',
                returnByValue: true
            });
            readyState = stRes?.result?.value;
            if (readyState && readyState.phase === 'playing') break;
            await new Promise(r => setTimeout(r, 150));
        }
        if (!readyState || readyState.phase !== 'playing') {
            throw new Error(`Le teaser n'est pas passé en lecture (phase=${readyState?.phase || 'unknown'}).`);
        }

        // Ré-applique le flag Clean Feed & lit le rectangle exact du cadre 16:9
        const rectRes = await cdp.call('Runtime.evaluate', {
            expression: `(() => {
                if (typeof window._teaserSetCleanFeed === 'function') window._teaserSetCleanFeed(${opts.clean ? 'true' : 'false'});
                const el = document.getElementById('teaser-frame-169');
                if (!el) return { x: 0, y: 0, width: ${opts.width}, height: ${opts.height} };
                const r = el.getBoundingClientRect();
                return {
                    x: Math.max(0, Math.round(r.left)),
                    y: Math.max(0, Math.round(r.top)),
                    width: Math.max(2, Math.round(r.width)),
                    height: Math.max(2, Math.round(r.height))
                };
            })()`,
            returnByValue: true
        });
        const clip = rectRes?.result?.value || { x: 0, y: 0, width: opts.width, height: opts.height };

        const ffmpegArgs = [
            '-y',
            '-f', 'image2pipe',
            '-vcodec', opts.format === 'png' ? 'png' : 'mjpeg',
            '-framerate', String(opts.fps),
            '-i', '-',
            '-vf', 'format=yuv420p',
            '-c:v', 'libx264',
            '-preset', 'slow',
            '-crf', '15',
            '-pix_fmt', 'yuv420p',
            '-color_range', 'tv',
            '-movflags', '+faststart',
            '-an',
            outPath
        ];

        const ffmpegStderr = [];
        ffmpegProc = spawn(ffmpegBin, ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
        ffmpegProc.stderr.on('data', chunk => {
            ffmpegStderr.push(chunk.toString());
            if (ffmpegStderr.length > 40) ffmpegStderr.shift();
        });

        const ffmpegDone = new Promise((resolve, reject) => {
            ffmpegProc.on('error', reject);
            ffmpegProc.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`ffmpeg exit ${code}: ${ffmpegStderr.join('').slice(-600)}`));
            });
        });

        const totalFrames = Math.max(1, Math.round((opts.end - opts.start) * opts.fps));

        for (let i = 0; i < totalFrames; i++) {
            const t = Math.min(24.8, opts.start + i / opts.fps);
            await cdp.call('Runtime.evaluate', {
                expression: `new Promise(r => {
                    window._teaserSeek(${t.toFixed(6)});
                    requestAnimationFrame(() => requestAnimationFrame(() => r(true)));
                })`,
                awaitPromise: true,
                returnByValue: true
            });

            const shotParams = {
                format: opts.format,
                clip: {
                    x: clip.x,
                    y: clip.y,
                    width: clip.width,
                    height: clip.height,
                    scale: 1
                }
            };
            if (opts.format === 'jpeg') shotParams.quality = 98;

            const shot = await cdp.call('Page.captureScreenshot', shotParams);
            const buf = Buffer.from(shot.data, 'base64');
            await writeFrameToStdin(ffmpegProc.stdin, buf);

            const frame = i + 1;
            const pct = Number(((frame / totalFrames) * 100).toFixed(1));
            console.log(JSON.stringify({ frame, total: totalFrames, pct }));
        }

        ffmpegProc.stdin.end();
        await ffmpegDone;

        const stat = fs.statSync(outPath);
        console.log(JSON.stringify({
            done: true,
            file: path.relative(ROOT_DIR, outPath),
            bytes: stat.size,
            frames: totalFrames,
            fps: opts.fps,
            width: opts.width,
            height: opts.height,
            clean: opts.clean
        }));

        try { cdp.ws.close(); } catch {}
    } finally {
        cleanup();
    }
}

main().catch((err) => {
    console.error(JSON.stringify({ error: err?.message || String(err) }));
    process.exit(1);
});
