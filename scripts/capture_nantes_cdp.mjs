import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TAG = process.argv[2] || 'before';
const PORT = Number(process.env.PORT || 8767);
const CDP_PORT = Number(process.env.CDP_PORT || 9233);
const BRAVE_BIN = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const USER_DATA = `/tmp/brave_nantes_cap_${Date.now()}`;

async function getWsTarget() {
    for (let i = 0; i < 40; i++) {
        try {
            const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
            const list = await res.json();
            const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
            if (page) return page.webSocketDebuggerUrl;
        } catch {}
        await new Promise(r => setTimeout(r, 200));
    }
    throw new Error('Timed out waiting for Brave CDP target');
}

function createCdpClient(wsUrl) {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const events = [];

    ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data.toString());
        if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else resolve(msg.result);
        } else if (msg.method) {
            events.push(msg);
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

    return { ws, ready, call, events };
}

async function main() {
    fs.mkdirSync(USER_DATA, { recursive: true });
    const url = `http://localhost:${PORT}/index.html?nantesCapture=${encodeURIComponent(TAG)}`;
    const proc = spawn(BRAVE_BIN, [
        '--headless=new',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${USER_DATA}`,
        '--window-size=1280,800',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--use-gl=angle',
        '--use-angle=metal',
        '--no-first-run',
        '--no-default-browser-check',
        '--disk-cache-size=1',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        url
    ], { stdio: 'ignore' });

    const cleanup = () => {
        try { proc.kill('SIGKILL'); } catch {}
        try { fs.rmSync(USER_DATA, { recursive: true, force: true }); } catch {}
    };

    try {
        const wsUrl = await getWsTarget();
        const cdp = createCdpClient(wsUrl);
        await cdp.ready;

        await cdp.call('Runtime.enable');
        await cdp.call('Log.enable');
        await cdp.call('Network.enable');
        await cdp.call('Emulation.setDeviceMetricsOverride', {
            width: 1280,
            height: 800,
            deviceScaleFactor: 1,
            mobile: false
        });

        const errors = [];
        const failedRequests = [];
        const reqUrls = new Map();
        cdp.ws.addEventListener('message', (ev) => {
            const msg = JSON.parse(ev.data.toString());
            if (msg.method === 'Runtime.exceptionThrown') {
                errors.push(`PAGE_ERROR: ${msg.params?.exceptionDetails?.text || 'exception'}`);
            } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
                const txt = (msg.params.args || []).map(a => a.value || a.description || '').join(' ');
                if (!txt.includes('computeBoundingSphere')) errors.push(`CONSOLE_ERROR: ${txt}`);
            } else if (msg.method === 'Network.requestWillBeSent') {
                reqUrls.set(msg.params.requestId, msg.params.request?.url || '');
            } else if (msg.method === 'Network.responseReceived') {
                const st = msg.params.response?.status;
                const u = msg.params.response?.url || '';
                if (st >= 400 && !u.includes('mus_') && !u.includes('favicon') && !u.includes('logo.jpeg')) {
                    failedRequests.push(`${st} ${u}`);
                }
            } else if (msg.method === 'Network.loadingFailed') {
                const u = reqUrls.get(msg.params.requestId) || msg.params.requestId;
                failedRequests.push(`FAILED ${msg.params.errorText} ${u}`);
            }
        });

        const start = Date.now();
        let doneJson = null;
        while (Date.now() - start < 150000) {
            const res = await cdp.call('Runtime.evaluate', {
                expression: 'document.body ? document.body.getAttribute("data-nantes-capture-done") : null',
                returnByValue: true
            });
            if (res?.result?.value) {
                doneJson = JSON.parse(res.result.value);
                break;
            }
            await new Promise(r => setTimeout(r, 400));
        }

        if (!doneJson) {
            const diag = await cdp.call('Runtime.evaluate', {
                expression: 'JSON.stringify({ loc: window.activeStudioLocation, login: document.getElementById("login-screen")?.style.display, scene: Boolean(window.scene), hasCap: Boolean(window._nantesPovCheckpoints) })',
                returnByValue: true
            });
            throw new Error(`Timed out waiting for capture completion. Diag=${diag?.result?.value} Errors=${JSON.stringify(errors)} Reqs=${JSON.stringify(failedRequests)}`);
        }

        const fpsRes = await cdp.call('Runtime.evaluate', {
            expression: 'JSON.stringify({ glbInfo: window.__THREE_RENDERER__?.info?.memory || null, triangles: window.__THREE_RENDERER__?.info?.render?.triangles || 0 })',
            returnByValue: true
        });

        console.log(JSON.stringify({
            tag: TAG,
            capturedCount: doneJson.count,
            rendererInfo: JSON.parse(fpsRes?.result?.value || '{}'),
            jsErrors: errors,
            failedNonOptionalRequests: failedRequests
        }, null, 2));

        cdp.ws.close();
        if (errors.length > 0 || failedRequests.length > 0) process.exitCode = 1;
    } finally {
        cleanup();
    }
}

main().catch(err => {
    console.error('CAPTURE CDP ERROR:', err);
    process.exit(1);
});
