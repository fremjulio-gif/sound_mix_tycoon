import { THREE } from '../core/libs.js';
import { tickJuice } from '../core/juice.js';
import { makeBeamMaterial } from '../core/cine-pipeline.js';
import { getCanvasDpr } from '../core/quality.js';
import { buildCarBody, buildCarGlass, buildCarRoof, buildWheel } from './car-geometry.js';
import {
    getCityGroundHeight,
    forceStreamTilesAt,
    isCityStreamingIdle,
    setCityWeatherOverride,
    getCityWeatherState,
    updateCityEnvironment
} from './city-world.js';
import {
    setCityPostFxActive,
    resizeCityPostFx,
    updateCityLightingAndPostFx,
    renderCityFrame
} from './city-postfx.js';
import { tickCityNpcs } from './city-npcs.js';
import { tickNantesMonuments } from './nantes-monuments.js';
import { tickNantesPlazas } from './nantes-plazas.js';
import { prepareCityForTeaser, getCityRoot } from './city-bridge.js';
import {
    checkLocalExportCapabilities,
    startLocalProExport,
    startBrowserQuickExport
} from './city-teaser-export.js';

const TEASER_DURATION = 24.8;
const ASPECT_169 = 16 / 9;

const _state = {
    active: false,
    phase: 'idle', // 'idle' | 'preloading' | 'playing' | 'ended'
    loop: false,
    cleanFeed: false,
    exportOverride: null,
    exportBusy: false,
    exportHandle: null,
    onPlaybackEnded: null,
    capabilities: { localExport: false, ffmpeg: false },
    elapsed: 0,
    lastFrameMs: 0,
    lastPlan: -1,
    seeking: false,
    tramTarget: null,
    bounceLive: null,
    heroCar: null,
    snapshot: null,
    dom: null
};

const _vFrom = new THREE.Vector3();
const _vTo = new THREE.Vector3();
const _vLookFrom = new THREE.Vector3();
const _vLookTo = new THREE.Vector3();
const _vPos = new THREE.Vector3();
const _vLook = new THREE.Vector3();
const _dummy = new THREE.Object3D();

function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function easeInOutCubic(t) {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutExpo(t) {
    const x = clamp01(t);
    return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function easeInCubic(t) {
    const x = clamp01(t);
    return x * x * x;
}

function easeOutCubic(t) {
    const x = clamp01(t);
    return 1 - Math.pow(1 - x, 3);
}

function injectTeaserStyles() {
    if (document.getElementById('city-teaser-styles')) return;
    const style = document.createElement('style');
    style.id = 'city-teaser-styles';
    style.textContent = `
        body.teaser-active {
            overflow: hidden !important;
            cursor: none !important;
            user-select: none !important;
        }
        body.teaser-active.teaser-ended {
            cursor: default !important;
        }
        body.teaser-active #toast-container,
        body.teaser-active #city-hud,
        body.teaser-active #cursor,
        body.teaser-active #custom-cursor,
        body.teaser-active .custom-cursor {
            display: none !important;
            opacity: 0 !important;
            pointer-events: none !important;
        }
        body.teaser-clean-feed #teaser-juicy-daw,
        body.teaser-clean-feed #teaser-juicy-platine,
        body.teaser-clean-feed #teaser-juicy-nitro,
        body.teaser-clean-feed #teaser-juicy-live,
        body.teaser-clean-feed #teaser-juicy-charts,
        body.teaser-clean-feed #teaser-juicy-gps,
        body.teaser-clean-feed #teaser-juicy-hype,
        body.teaser-clean-feed #teaser-speedlines,
        body.teaser-clean-feed #teaser-flash-layer,
        body.teaser-clean-feed #teaser-packshot {
            display: none !important;
            opacity: 0 !important;
            visibility: hidden !important;
        }
        #teaser-stage-root {
            position: fixed;
            inset: 0;
            z-index: 999990;
            background: #000000;
            display: none;
            align-items: center;
            justify-content: center;
            overflow: hidden;
        }
        #teaser-frame-169 {
            position: relative;
            aspect-ratio: 16 / 9;
            width: min(100vw, calc(100vh * 16 / 9));
            height: min(100vh, calc(100vw * 9 / 16));
            background: #000000;
            overflow: hidden;
            box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.04);
        }
        #teaser-frame-169 canvas {
            display: block !important;
            width: 100% !important;
            height: 100% !important;
        }
        #teaser-vignette {
            position: absolute;
            inset: 0;
            pointer-events: none;
            background: radial-gradient(circle at 50% 48%, rgba(0, 0, 0, 0) 52%, rgba(0, 0, 0, 0.62) 100%);
            opacity: 0.40;
            z-index: 3;
        }
        #teaser-speedlines {
            position: absolute;
            inset: 0;
            pointer-events: none;
            z-index: 4;
            opacity: 0;
            background: repeating-conic-gradient(
                from 0deg at 50% 52%,
                rgba(56, 189, 248, 0.0) 0deg,
                rgba(56, 189, 248, 0.0) 6.4deg,
                rgba(186, 230, 253, 0.18) 6.8deg,
                rgba(56, 189, 248, 0.0) 7.4deg
            );
            -webkit-mask-image: radial-gradient(ellipse at 50% 52%, transparent 42%, rgba(0, 0, 0, 0.85) 85%, #000 100%);
            mask-image: radial-gradient(ellipse at 50% 52%, transparent 42%, rgba(0, 0, 0, 0.85) 85%, #000 100%);
        }
        #teaser-flash-layer {
            position: absolute;
            inset: 0;
            pointer-events: none;
            background: #ffffff;
            opacity: 0;
            z-index: 5;
        }
        /* Juicy HUD Micro-Overlays (strictement stylisés dans le cadre 16:9) */
        .teaser-juicy-card {
            position: absolute;
            z-index: 6;
            pointer-events: none;
            background: rgba(7, 10, 18, 0.78);
            backdrop-filter: blur(10px);
            -webkit-backdrop-filter: blur(10px);
            border: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: 12px;
            padding: 10px 14px;
            color: #f8fafc;
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
            opacity: 0;
            will-change: transform, opacity;
        }
        #teaser-juicy-daw {
            left: 3.2%;
            bottom: 5.5%;
            width: clamp(210px, 23vw, 290px);
            border-left: 3px solid #f59e0b;
        }
        .tdaw-head {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-family: ui-monospace, Menlo, monospace;
            font-size: 10px;
            letter-spacing: 0.16em;
            color: #fbbf24;
            margin-bottom: 8px;
        }
        .tdaw-pads {
            display: grid;
            grid-template-columns: repeat(8, 1fr);
            gap: 4px;
            margin-bottom: 7px;
        }
        .tdaw-pad {
            height: 16px;
            border-radius: 3px;
            background: rgba(255, 255, 255, 0.10);
            transition: background 0.06s linear;
        }
        .tdaw-pad.active {
            background: #fbbf24;
            box-shadow: 0 0 10px rgba(251, 191, 36, 0.75);
        }
        .tdaw-bars {
            display: flex;
            align-items: flex-end;
            gap: 3px;
            height: 22px;
        }
        .tdaw-bar {
            flex: 1;
            background: linear-gradient(to top, #f59e0b, #38bdf8);
            border-radius: 2px;
            height: 30%;
        }
        #teaser-juicy-platine {
            right: 3.2%;
            top: 6%;
            display: flex;
            align-items: center;
            gap: 11px;
            border-right: 3px solid #e2e8f0;
        }
        .tplat-disc {
            width: 34px;
            height: 34px;
            border-radius: 50%;
            background: radial-gradient(circle, #090b10 18%, #e2e8f0 22%, #94a3b8 58%, #f8fafc 100%);
            border: 1.5px solid #ffffff;
            box-shadow: 0 0 14px rgba(226, 232, 240, 0.45);
            flex-shrink: 0;
        }
        #teaser-juicy-nitro {
            right: 3.2%;
            bottom: 5.5%;
            min-width: 190px;
            border-right: 3px solid #38bdf8;
        }
        .tnitro-speed {
            font-family: 'Outfit', sans-serif;
            font-weight: 800;
            font-size: 24px;
            line-height: 1;
            color: #ffffff;
        }
        .tnitro-track {
            width: 100%;
            height: 5px;
            border-radius: 99px;
            background: rgba(255, 255, 255, 0.12);
            margin-top: 6px;
            overflow: hidden;
        }
        .tnitro-fill {
            height: 100%;
            width: 82%;
            background: linear-gradient(90deg, #0284c7, #38bdf8, #e0f2fe);
            box-shadow: 0 0 12px #38bdf8;
        }
        #teaser-juicy-live {
            left: 3.2%;
            top: 6%;
            display: flex;
            align-items: center;
            gap: 8px;
            border-left: 3px solid #a855f7;
        }
        .tlive-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #ef4444;
            box-shadow: 0 0 10px #ef4444;
        }
        #teaser-juicy-charts {
            left: 3.2%;
            top: 6%;
            min-width: 225px;
            border-left: 3px solid #10b981;
        }
        #teaser-juicy-gps {
            left: 3.2%;
            bottom: 5.5%;
            display: flex;
            align-items: center;
            gap: 10px;
            border-left: 3px solid #38bdf8;
        }
        .tgps-radar {
            position: relative;
            width: 52px;
            height: 52px;
            border-radius: 8px;
            background: radial-gradient(circle, rgba(56, 189, 248, 0.16) 0%, rgba(15, 23, 42, 0.95) 75%);
            border: 1px solid rgba(56, 189, 248, 0.35);
            overflow: hidden;
            flex-shrink: 0;
        }
        .tgps-radar::before {
            content: '';
            position: absolute;
            inset: 8px;
            border-radius: 50%;
            border: 1px dashed rgba(56, 189, 248, 0.35);
        }
        .tgps-dot {
            position: absolute;
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: #fbbf24;
            box-shadow: 0 0 8px #fbbf24;
            transform: translate(-50%, -50%);
            left: 50%;
            top: 50%;
        }
        #teaser-juicy-hype {
            right: 3.2%;
            top: 6%;
            min-width: 220px;
            border-right: 3px solid #f59e0b;
        }
        .thype-bar {
            width: 100%;
            height: 4px;
            border-radius: 99px;
            background: rgba(255, 255, 255, 0.12);
            margin-top: 6px;
            overflow: hidden;
        }
        .thype-fill {
            height: 100%;
            width: 96%;
            background: linear-gradient(90deg, #f59e0b, #fbbf24, #fef08a);
            box-shadow: 0 0 12px #fbbf24;
        }
        #teaser-black-curtain {
            position: absolute;
            inset: 0;
            pointer-events: none;
            background: #000000;
            opacity: 1;
            z-index: 9;
        }
        #teaser-packshot {
            position: absolute;
            inset: 0;
            z-index: 7;
            pointer-events: none;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 0 6%;
            opacity: 0;
        }
        .teaser-title-row {
            display: flex;
            align-items: baseline;
            justify-content: center;
            flex-wrap: nowrap;
            white-space: nowrap;
            max-width: 100%;
            font-family: 'Outfit', sans-serif;
            font-weight: 800;
            font-size: clamp(32px, 5.4vw, 72px);
            line-height: 1.05;
            letter-spacing: 0.20em;
            text-indent: 0.20em;
            text-transform: uppercase;
            position: relative;
        }
        .teaser-letter-mask {
            display: inline-block;
            overflow: hidden;
            vertical-align: bottom;
            padding-bottom: 5px;
        }
        .teaser-letter-mask.space {
            width: 0.36em;
        }
        .teaser-letter-glyph {
            display: inline-block;
            transform: translateY(115%);
            opacity: 0;
            will-change: transform, opacity;
            color: #f8fafc;
            text-shadow: 0 4px 28px rgba(0, 0, 0, 0.72);
        }
        .teaser-letter-glyph.gold {
            color: #fbbf24;
            text-shadow: 0 0 26px rgba(251, 191, 36, 0.50), 0 4px 28px rgba(0, 0, 0, 0.72);
        }
        .teaser-title-row.shimmer .teaser-letter-glyph {
            background: linear-gradient(110deg, #ffffff 18%, #fde68a 46%, #ffffff 68%);
            background-size: 240% 100%;
            background-position: var(--shimmer-pos, 120%) 0;
            -webkit-background-clip: text;
            background-clip: text;
            -webkit-text-fill-color: transparent;
        }
        .teaser-title-row.shimmer .teaser-letter-glyph.gold {
            background: linear-gradient(110deg, #f59e0b 15%, #fffbeb 48%, #fbbf24 72%);
            background-size: 240% 100%;
            background-position: var(--shimmer-pos, 120%) 0;
            -webkit-background-clip: text;
            background-clip: text;
            -webkit-text-fill-color: transparent;
        }
        #teaser-packshot-line {
            width: min(440px, 46%);
            height: 2px;
            margin-top: 14px;
            background: linear-gradient(90deg, transparent 0%, rgba(251, 191, 36, 0.95) 50%, transparent 100%);
            box-shadow: 0 0 16px rgba(251, 191, 36, 0.7);
            transform: scaleX(0);
            transform-origin: center center;
            opacity: 0;
        }
        #teaser-packshot-sub {
            margin-top: 14px;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: clamp(11px, 1.25vw, 15px);
            letter-spacing: 0.36em;
            text-indent: 0.36em;
            text-transform: uppercase;
            color: rgba(226, 232, 240, 0.94);
            text-shadow: 0 2px 14px rgba(0, 0, 0, 0.9);
            transform: translateY(10px);
            opacity: 0;
        }
        #teaser-preload-note {
            position: fixed;
            left: 20px;
            bottom: 18px;
            z-index: 999995;
            font-family: ui-monospace, Menlo, monospace;
            font-size: 11px;
            letter-spacing: 0.16em;
            text-transform: uppercase;
            color: rgba(226, 232, 240, 0.80);
            background: rgba(15, 23, 42, 0.72);
            border: 1px solid rgba(255, 255, 255, 0.14);
            padding: 7px 12px;
            border-radius: 8px;
            display: none;
            pointer-events: none;
        }
        #teaser-out-controls {
            position: fixed;
            right: 20px;
            bottom: 18px;
            z-index: 999996;
            display: none;
            flex-direction: row;
            flex-wrap: wrap;
            align-items: center;
            justify-content: flex-end;
            gap: 8px;
            max-width: calc(100vw - 40px);
        }
        .teaser-out-btn {
            font-family: ui-monospace, Menlo, monospace;
            font-size: 11px;
            letter-spacing: 0.12em;
            text-transform: uppercase;
            color: #e2e8f0;
            background: rgba(15, 23, 42, 0.88);
            border: 1px solid rgba(255, 255, 255, 0.22);
            border-radius: 8px;
            padding: 8px 13px;
            cursor: pointer;
            transition: background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
        }
        .teaser-out-btn:hover:not(:disabled) {
            background: rgba(30, 41, 59, 0.98);
            border-color: rgba(251, 191, 36, 0.65);
        }
        .teaser-out-btn.active {
            background: rgba(14, 116, 144, 0.88);
            border-color: #38bdf8;
            color: #f0f9ff;
        }
        .teaser-out-btn.pro-btn {
            border-color: rgba(251, 191, 36, 0.55);
            color: #fde68a;
        }
        .teaser-out-btn:disabled {
            opacity: 0.45;
            cursor: not-allowed;
        }
        #teaser-export-status {
            display: none;
            align-items: center;
            gap: 10px;
            font-family: ui-monospace, Menlo, monospace;
            font-size: 11px;
            letter-spacing: 0.08em;
            color: #f8fafc;
            background: rgba(7, 10, 18, 0.92);
            border: 1px solid rgba(251, 191, 36, 0.45);
            border-radius: 8px;
            padding: 7px 12px;
        }
        .teaser-export-bar {
            width: 110px;
            height: 5px;
            border-radius: 99px;
            background: rgba(255, 255, 255, 0.14);
            overflow: hidden;
        }
        .teaser-export-bar-fill {
            height: 100%;
            width: 0%;
            background: linear-gradient(90deg, #f59e0b, #fbbf24, #38bdf8);
            transition: width 0.18s linear;
        }
    `;
    document.head.appendChild(style);
}

function ensureTeaserDom() {
    if (_state.dom) return _state.dom;
    injectTeaserStyles();

    const root = document.createElement('div');
    root.id = 'teaser-stage-root';

    const frame = document.createElement('div');
    frame.id = 'teaser-frame-169';
    frame.dataset.aspect = '16:9';

    const vignette = document.createElement('div');
    vignette.id = 'teaser-vignette';

    const speedlines = document.createElement('div');
    speedlines.id = 'teaser-speedlines';

    const flash = document.createElement('div');
    flash.id = 'teaser-flash-layer';

    // Juicy Overlay 1: Mini-DAW live
    const dawCard = document.createElement('div');
    dawCard.id = 'teaser-juicy-daw';
    dawCard.className = 'teaser-juicy-card';
    dawCard.innerHTML = `
        <div class="tdaw-head"><span>ABLE_OS // MASTER</span><span>140 BPM</span></div>
        <div class="tdaw-pads">${'<div class="tdaw-pad"></div>'.repeat(8)}</div>
        <div class="tdaw-bars">${'<div class="tdaw-bar"></div>'.repeat(12)}</div>
    `;
    const dawPads = [...dawCard.querySelectorAll('.tdaw-pad')];
    const dawBars = [...dawCard.querySelectorAll('.tdaw-bar')];

    // Juicy Overlay 2: Review + Disque de Platine
    const platineCard = document.createElement('div');
    platineCard.id = 'teaser-juicy-platine';
    platineCard.className = 'teaser-juicy-card';
    platineCard.innerHTML = `
        <div class="tplat-disc"></div>
        <div>
            <div style="font-family:ui-monospace,Menlo,monospace;font-size:9.5px;letter-spacing:0.18em;color:#fbbf24;">★ 9.8 / 10 · REVIEW</div>
            <div style="font-family:'Outfit',sans-serif;font-weight:800;font-size:14px;letter-spacing:0.06em;">DISQUE DE PLATINE</div>
        </div>
    `;
    const platDisc = platineCard.querySelector('.tplat-disc');

    // Juicy Overlay 3: Nitro Speedometer
    const nitroCard = document.createElement('div');
    nitroCard.id = 'teaser-juicy-nitro';
    nitroCard.className = 'teaser-juicy-card';
    nitroCard.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:baseline;">
            <span style="font-family:ui-monospace,Menlo,monospace;font-size:9.5px;letter-spacing:0.18em;color:#38bdf8;">NITRO BOOST</span>
            <span class="tnitro-speed" id="tnitro-val">142 KM/H</span>
        </div>
        <div class="tnitro-track"><div class="tnitro-fill" id="tnitro-bar"></div></div>
    `;
    const nitroVal = nitroCard.querySelector('#tnitro-val');
    const nitroBar = nitroCard.querySelector('#tnitro-bar');

    // Juicy Overlay 4: Concert Live Badge
    const liveCard = document.createElement('div');
    liveCard.id = 'teaser-juicy-live';
    liveCard.className = 'teaser-juicy-card';
    liveCard.innerHTML = `
        <span class="tlive-dot"></span>
        <div>
            <div style="font-family:ui-monospace,Menlo,monospace;font-size:9.5px;letter-spacing:0.18em;color:#c084fc;">BOUNCE LIVE · STÉRÉONOX</div>
            <div style="font-family:'Outfit',sans-serif;font-weight:800;font-size:13px;">12 400 FANS · SOLD OUT</div>
        </div>
    `;
    const liveDot = liveCard.querySelector('.tlive-dot');

    // Juicy Overlay 5: Pop-up Streams Viraux & Top 1 Charts
    const chartsCard = document.createElement('div');
    chartsCard.id = 'teaser-juicy-charts';
    chartsCard.className = 'teaser-juicy-card';
    chartsCard.innerHTML = `
        <div style="font-family:ui-monospace,Menlo,monospace;font-size:9.5px;letter-spacing:0.16em;color:#34d399;">TOP 1 CHARTS · BOUNCE CITY</div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-top:3px;">
            <span id="tcharts-cash" style="font-family:'Outfit',sans-serif;font-weight:800;font-size:20px;color:#ffffff;">+45 800 $</span>
            <span id="tcharts-streams" style="font-family:ui-monospace,Menlo,monospace;font-size:10px;color:#a7f3d0;">2.4M STREAMS</span>
        </div>
    `;
    const chartsCash = chartsCard.querySelector('#tcharts-cash');
    const chartsStreams = chartsCard.querySelector('#tcharts-streams');

    // Juicy Overlay 6: Mini-GPS Bounce City & Bandeau Quartier
    const gpsCard = document.createElement('div');
    gpsCard.id = 'teaser-juicy-gps';
    gpsCard.className = 'teaser-juicy-card';
    gpsCard.innerHTML = `
        <div class="tgps-radar"><span class="tgps-dot" id="tgps-dot"></span></div>
        <div>
            <div style="font-family:ui-monospace,Menlo,monospace;font-size:9px;letter-spacing:0.18em;color:#38bdf8;">GPS · BOUNCE CITY</div>
            <div id="tgps-district" style="font-family:'Outfit',sans-serif;font-weight:800;font-size:13px;letter-spacing:0.06em;">COURS DES 50-BPM</div>
        </div>
    `;
    const gpsDot = gpsCard.querySelector('#tgps-dot');
    const gpsDistrict = gpsCard.querySelector('#tgps-district');

    // Juicy Overlay 7: Succès Débloqué / Hype Max
    const hypeCard = document.createElement('div');
    hypeCard.id = 'teaser-juicy-hype';
    hypeCard.className = 'teaser-juicy-card';
    hypeCard.innerHTML = `
        <div style="font-family:ui-monospace,Menlo,monospace;font-size:9.5px;letter-spacing:0.16em;color:#fbbf24;">🏆 PALIER 42e DÉBLOQUÉ</div>
        <div style="font-family:'Outfit',sans-serif;font-weight:800;font-size:14px;margin-top:2px;">HYPE MAX · COMBO x8</div>
        <div class="thype-bar"><div class="thype-fill"></div></div>
    `;

    const packshot = document.createElement('div');
    packshot.id = 'teaser-packshot';

    const titleRow = document.createElement('div');
    titleRow.className = 'teaser-title-row';
    const word = 'BOUNCE IT';
    const letterEls = [];
    for (let i = 0; i < word.length; i++) {
        const ch = word[i];
        const mask = document.createElement('span');
        mask.className = ch === ' ' ? 'teaser-letter-mask space' : 'teaser-letter-mask';
        if (ch !== ' ') {
            const glyph = document.createElement('span');
            glyph.className = i >= 7 ? 'teaser-letter-glyph gold' : 'teaser-letter-glyph';
            glyph.textContent = ch;
            mask.appendChild(glyph);
            letterEls.push(glyph);
        }
        titleRow.appendChild(mask);
    }

    const line = document.createElement('div');
    line.id = 'teaser-packshot-line';

    const sub = document.createElement('div');
    sub.id = 'teaser-packshot-sub';
    sub.textContent = 'BOUNCE CITY · OPEN WORLD';

    packshot.append(titleRow, line, sub);

    const curtain = document.createElement('div');
    curtain.id = 'teaser-black-curtain';

    frame.append(vignette, speedlines, flash, dawCard, platineCard, nitroCard, liveCard, chartsCard, gpsCard, hypeCard, packshot, curtain);
    root.appendChild(frame);

    const preloadNote = document.createElement('div');
    preloadNote.id = 'teaser-preload-note';
    preloadNote.textContent = 'Chargement de Bounce City…';

    const outControls = document.createElement('div');
    outControls.id = 'teaser-out-controls';
    outControls.innerHTML = `
        <div id="teaser-export-status">
            <span id="teaser-export-status-text">Prêt</span>
            <div class="teaser-export-bar"><div class="teaser-export-bar-fill" id="teaser-export-bar-fill"></div></div>
        </div>
        <button type="button" id="teaser-btn-clean" class="teaser-out-btn">🧼 Clean Feed : OFF</button>
        <button type="button" id="teaser-btn-export-pro" class="teaser-out-btn pro-btn" disabled title="Serveur local + ffmpeg requis">⬇ Export MP4 60 FPS (Pro)</button>
        <button type="button" id="teaser-btn-export-browser" class="teaser-out-btn">⚡ Export Rapide (Navigateur)</button>
        <button type="button" id="teaser-btn-replay" class="teaser-out-btn">↻ Rejouer</button>
        <button type="button" id="teaser-btn-loop" class="teaser-out-btn">🔁 Boucle : OFF</button>
        <button type="button" id="teaser-btn-exit" class="teaser-out-btn">✕ Quitter (Échap)</button>
    `;

    root.append(preloadNote, outControls);
    document.body.appendChild(root);

    const exportStatusBox = outControls.querySelector('#teaser-export-status');
    const exportStatusText = outControls.querySelector('#teaser-export-status-text');
    const exportBarFill = outControls.querySelector('#teaser-export-bar-fill');
    const cleanBtn = outControls.querySelector('#teaser-btn-clean');
    const exportProBtn = outControls.querySelector('#teaser-btn-export-pro');
    const exportBrowserBtn = outControls.querySelector('#teaser-btn-export-browser');

    cleanBtn.addEventListener('click', () => {
        setTeaserCleanFeed(!_state.cleanFeed);
    });

    exportProBtn.addEventListener('click', () => {
        triggerProExport();
    });

    exportBrowserBtn.addEventListener('click', () => {
        triggerBrowserExport();
    });

    outControls.querySelector('#teaser-btn-replay').addEventListener('click', () => {
        if (!_state.active || _state.exportBusy) return;
        _state.elapsed = 0;
        _state.phase = 'playing';
        _state.lastPlan = -1;
        _state.lastFrameMs = performance.now();
        document.body.classList.remove('teaser-ended');
        outControls.style.display = 'none';
    });

    const loopBtn = outControls.querySelector('#teaser-btn-loop');
    loopBtn.addEventListener('click', () => {
        _state.loop = !_state.loop;
        loopBtn.textContent = _state.loop ? '🔁 Boucle : ON' : '🔁 Boucle : OFF';
    });

    outControls.querySelector('#teaser-btn-exit').addEventListener('click', () => {
        stopCityTeaser();
    });

    _state.dom = {
        root,
        frame,
        vignette,
        speedlines,
        flash,
        dawCard,
        dawPads,
        dawBars,
        platineCard,
        platDisc,
        nitroCard,
        nitroVal,
        nitroBar,
        liveCard,
        liveDot,
        chartsCard,
        chartsCash,
        chartsStreams,
        gpsCard,
        gpsDot,
        gpsDistrict,
        hypeCard,
        packshot,
        titleRow,
        letterEls,
        line,
        sub,
        curtain,
        preloadNote,
        outControls,
        loopBtn,
        cleanBtn,
        exportProBtn,
        exportBrowserBtn,
        exportStatusBox,
        exportStatusText,
        exportBarFill
    };
    return _state.dom;
}

function buildTeaserHeroCar(scene) {
    if (_state.heroCar) return _state.heroCar;
    const car = new THREE.Group();
    car.name = 'TeaserHeroCar';
    car.visible = false;

    const bodyMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.22, metalness: 0.78 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.08, metalness: 0.90 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.85 });
    const headMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
    const tailMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const flameMat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false
    });

    const chassis = new THREE.Mesh(buildCarBody('coupe'), bodyMat);
    const cabin = new THREE.Mesh(buildCarGlass('coupe'), glassMat);
    const roof = new THREE.Mesh(buildCarRoof('coupe'), bodyMat);
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.06, 0.34), bodyMat);
    spoiler.position.set(0, 1.02, -1.98);
    [-0.62, 0.62].forEach((x) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.16), bodyMat);
        leg.position.set(x, 0.92, -1.95);
        car.add(leg);
    });
    wheelMat.vertexColors = true;
    wheelMat.color.set('#ffffff');
    const wGeo = buildWheel(0.34, 0.26, 7);
    [[-0.84, 1.34], [0.84, 1.34], [-0.86, -1.34], [0.86, -1.34]].forEach(([wx, wz]) => {
        const w = new THREE.Mesh(wGeo, wheelMat); w.position.set(wx, 0.34, wz);
        car.add(w);
    });

    [-0.64, 0.64].forEach((lx) => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.08), headMat);
        hl.position.set(lx * 0.94, 0.52, 1.99);
        hl.rotation.y = Math.sign(lx) * 0.35;
        car.add(hl);
    });
    const tailStrip = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.07, 0.08), tailMat);
    tailStrip.position.set(0, 0.68, -2.12);

    const flameGeo = new THREE.ConeGeometry(0.16, 1.35, 10);
    flameGeo.rotateX(-Math.PI * 0.5);
    const flames = [-0.46, 0.46].map((fx) => {
        const fl = new THREE.Mesh(flameGeo, flameMat);
        fl.position.set(fx, 0.34, -2.88);
        car.add(fl);
        return fl;
    });

    car.add(chassis, cabin, roof, spoiler, tailStrip);
    scene.add(car);
    _state.heroCar = { grp: car, flames };
    return _state.heroCar;
}

function buildBounceLiveStage(scene) {
    if (_state.bounceLive) return _state.bounceLive;

    const grp = new THREE.Group();
    grp.name = 'TeaserBounceLiveStage';
    grp.visible = false;

    const floorMat = new THREE.MeshStandardMaterial({ color: '#090b12', roughness: 0.16, metalness: 0.72 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 42), floorMat);
    floor.rotation.x = -Math.PI * 0.5;
    grp.add(floor);

    const stageMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.45, metalness: 0.4 });
    const stageDeck = new THREE.Mesh(new THREE.BoxGeometry(12.4, 1.35, 6.4), stageMat);
    stageDeck.position.set(0, 0.675, -7.2);
    grp.add(stageDeck);

    const trimFront = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.12, 0.14), new THREE.MeshBasicMaterial({ color: '#a855f7' }));
    trimFront.position.set(0, 1.33, -4.02);
    const trimCyan = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.08, 0.14), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
    trimCyan.position.set(0, 0.12, -4.02);
    grp.add(trimFront, trimCyan);

    const ledCanvas = document.createElement('canvas');
    ledCanvas.width = 512;
    ledCanvas.height = 256;
    const ledCtx = ledCanvas.getContext('2d');
    const ledTex = new THREE.CanvasTexture(ledCanvas);
    if ('colorSpace' in ledTex && THREE.SRGBColorSpace) ledTex.colorSpace = THREE.SRGBColorSpace;
    const ledWall = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 5.2), new THREE.MeshBasicMaterial({ map: ledTex }));
    ledWall.position.set(0, 4.15, -9.8);
    grp.add(ledWall);

    const spkMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.65, metalness: 0.25 });
    const coneMat = new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.35, metalness: 0.4 });
    const speakerStacks = [];
    [-5.1, 5.1].forEach((sx) => {
        const stack = new THREE.Group();
        stack.position.set(sx, 1.35, -5.8);
        const cab = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.7, 1.2), spkMat);
        cab.position.y = 1.35;
        stack.add(cab);
        [0.68, 1.75].forEach((cy) => {
            const drv = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 16), coneMat);
            drv.rotation.x = Math.PI * 0.5;
            drv.position.set(0, cy, 0.58);
            stack.add(drv);
        });
        grp.add(stack);
        speakerStacks.push(stack);
    });

    const djBooth = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.05, 0.9), spkMat);
    djBooth.position.set(0, 1.88, -6.4);
    const djGlow = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.92), new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
    djGlow.position.set(0, 2.41, -6.4);
    const artistMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.5 });
    const artistTorso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.68, 0.26), artistMat);
    artistTorso.position.set(0, 2.55, -5.3);
    const artistHead = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 10), artistMat);
    artistHead.position.set(0, 3.04, -5.3);
    const micStand = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 1.45, 6), new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85 }));
    micStand.position.set(0.14, 2.08, -4.92);
    grp.add(djBooth, djGlow, artistTorso, artistHead, micStand);

    const beamCols = ['#38bdf8', '#a855f7', '#fbbf24', '#ec4899'];
    const spotBeams = [];
    const beamGeo = new THREE.ConeGeometry(2.6, 11.5, 16, 1, true);
    beamGeo.translate(0, -5.75, 0);
    beamCols.forEach((col, bi) => {
        const bMat = makeBeamMaterial(col, 0.22);
        const beam = new THREE.Mesh(beamGeo, bMat);
        beam.position.set(-4.2 + bi * 2.8, 7.2, -5.6);
        grp.add(beam);
        spotBeams.push(beam);
    });

    const lightA = new THREE.PointLight('#a855f7', 16, 28, 1.3);
    lightA.position.set(-4.5, 5.2, -3.5);
    const lightB = new THREE.PointLight('#38bdf8', 16, 28, 1.3);
    lightB.position.set(4.5, 5.2, -3.5);
    const lightStage = new THREE.PointLight('#fbbf24', 12, 18, 1.4);
    lightStage.position.set(0, 4.4, -5.4);
    grp.add(lightA, lightB, lightStage);

    const CROWD_N = 126;
    const cBodyGeo = new THREE.BoxGeometry(0.40, 0.85, 0.24);
    cBodyGeo.translate(0, 0.425, 0);
    const cHeadGeo = new THREE.SphereGeometry(0.14, 8, 6);
    const cArmGeo = new THREE.BoxGeometry(0.10, 0.52, 0.10);
    cArmGeo.translate(0, 0.26, 0);
    const phoneGeo = new THREE.BoxGeometry(0.10, 0.16, 0.03);

    const cBodyMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.8 });
    const cHeadMat = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.7 });
    const phoneMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe' });

    const crowdBody = new THREE.InstancedMesh(cBodyGeo, cBodyMat, CROWD_N);
    const crowdHead = new THREE.InstancedMesh(cHeadGeo, cHeadMat, CROWD_N);
    const crowdArmL = new THREE.InstancedMesh(cArmGeo, cBodyMat, CROWD_N);
    const crowdArmR = new THREE.InstancedMesh(cArmGeo, cBodyMat, CROWD_N);
    const crowdPhones = new THREE.InstancedMesh(phoneGeo, phoneMat, 32);

    const crowdSpecs = [];
    for (let i = 0; i < CROWD_N; i++) {
        const row = Math.floor(i / 18);
        const col = i % 18;
        crowdSpecs.push({
            x: (col - 8.5) * 0.98 + Math.sin(i * 19.7) * 0.28,
            z: -2.2 + row * 1.10 + Math.cos(i * 31.3) * 0.28,
            phase: i * 0.73,
            hasPhone: i % 4 === 0
        });
    }
    grp.add(crowdBody, crowdHead, crowdArmL, crowdArmR, crowdPhones);
    scene.add(grp);

    _state.bounceLive = {
        grp,
        ledCanvas,
        ledCtx,
        ledTex,
        speakerStacks,
        artistTorso,
        artistHead,
        spotBeams,
        lightA,
        lightB,
        lightStage,
        crowdBody,
        crowdHead,
        crowdArmL,
        crowdArmR,
        crowdPhones,
        crowdSpecs
    };
    return _state.bounceLive;
}

function tickBounceLive(tSec) {
    const bl = _state.bounceLive;
    if (!bl) return;

    const beat = (tSec * 130) / 60;
    const pulse = Math.pow(Math.max(0, Math.sin(beat * Math.PI * 2)), 2);

    const ctx = bl.ledCtx;
    ctx.fillStyle = '#070510';
    ctx.fillRect(0, 0, 512, 256);
    const grad = ctx.createLinearGradient(0, 0, 512, 256);
    grad.addColorStop(0, 'rgba(168, 85, 247, 0.35)');
    grad.addColorStop(0.5, 'rgba(15, 23, 42, 0.15)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    for (let b = 0; b < 32; b++) {
        const amp = 24 + Math.abs(Math.sin(tSec * 8.5 + b * 0.65)) * (88 + pulse * 64);
        ctx.fillStyle = b % 2 === 0 ? 'rgba(56, 189, 248, 0.72)' : 'rgba(168, 85, 247, 0.72)';
        ctx.fillRect(b * 16 + 2, 252 - amp, 12, amp);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px Outfit, sans-serif';
    ctx.fillText('BOUNCE LIVE', 256, 108);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 18px ui-monospace, Menlo, monospace';
    ctx.fillText('STÉRÉONOX · BOUNCE CITY · SOLD OUT', 256, 146);
    bl.ledTex.needsUpdate = true;

    bl.speakerStacks.forEach((st) => st.scale.setScalar(1.0 + pulse * 0.045));
    bl.artistTorso.position.y = 2.55 + Math.abs(Math.sin(tSec * 7.2)) * 0.12;
    bl.artistHead.position.y = 3.04 + Math.abs(Math.sin(tSec * 7.2)) * 0.12;

    bl.spotBeams.forEach((beam, bi) => {
        beam.rotation.z = Math.sin(tSec * 2.1 + bi * 1.4) * 0.42;
        beam.rotation.x = 0.38 + Math.cos(tSec * 1.7 + bi * 0.9) * 0.18;
    });
    bl.lightA.intensity = 13 + pulse * 10;
    bl.lightB.intensity = 13 + (1 - pulse) * 10;

    let phoneIdx = 0;
    for (let i = 0; i < bl.crowdSpecs.length; i++) {
        const c = bl.crowdSpecs[i];
        const jump = Math.abs(Math.sin(tSec * 7.5 + c.phase)) * (0.14 + pulse * 0.12);
        _dummy.position.set(c.x, jump, c.z);
        _dummy.rotation.set(0, Math.PI, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        bl.crowdBody.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(c.x, 0.98 + jump, c.z);
        _dummy.updateMatrix();
        bl.crowdHead.setMatrixAt(i, _dummy.matrix);

        const wave = Math.sin(tSec * 9.0 + c.phase) * 0.25;
        _dummy.position.set(c.x - 0.24, 0.78 + jump, c.z);
        _dummy.rotation.set(0.25, 0, 0.25 + wave);
        _dummy.updateMatrix();
        bl.crowdArmL.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(c.x + 0.24, 0.78 + jump, c.z);
        _dummy.rotation.set(0.25, 0, -0.25 - wave);
        _dummy.updateMatrix();
        bl.crowdArmR.setMatrixAt(i, _dummy.matrix);

        if (c.hasPhone && phoneIdx < 32) {
            _dummy.position.set(c.x + 0.26, 1.30 + jump, c.z - 0.08);
            _dummy.rotation.set(0, 0, 0);
            _dummy.updateMatrix();
            bl.crowdPhones.setMatrixAt(phoneIdx++, _dummy.matrix);
        }
    }
    bl.crowdBody.instanceMatrix.needsUpdate = true;
    bl.crowdHead.instanceMatrix.needsUpdate = true;
    bl.crowdArmL.instanceMatrix.needsUpdate = true;
    bl.crowdArmR.instanceMatrix.needsUpdate = true;
    bl.crowdPhones.instanceMatrix.needsUpdate = true;
}

function captureSnapshot() {
    const renderer = globalThis.renderer;
    const scene = globalThis.scene;
    const camera = globalThis.camera;
    const loginScreen = document.getElementById('login-screen');
    const canvasParent = renderer?.domElement?.parentElement || document.getElementById('three-canvas-container');

    const hiddenSprites = [];
    if (scene) {
        scene.traverse((obj) => {
            if (obj.isSprite && obj.visible) {
                obj.visible = false;
                hiddenSprites.push(obj);
            }
        });
    }
    const rig = scene ? scene.getObjectByName('CityPlayerRig') : null;
    const rigWasVisible = rig ? rig.visible : true;
    if (rig) rig.visible = false;

    const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : null;
    return {
        canvasParent,
        loginDisplay: loginScreen ? loginScreen.style.display : 'flex',
        activeStudioLocation: window.activeStudioLocation || 'bedroom',
        stateActiveLocation: st ? st.activeLocation : undefined,
        stateRoomTier: st ? st.roomTier : undefined,
        roomTierLightMult: window.roomTierLightMult,
        currentRoomVisualTier: window.currentRoomVisualTier,
        fov: camera ? camera.fov : 68,
        near: camera ? camera.near : 0.08,
        far: camera ? camera.far : 280,
        aspect: camera ? camera.aspect : window.innerWidth / Math.max(1, window.innerHeight),
        camPos: camera ? camera.position.clone() : null,
        camRot: camera ? camera.rotation.clone() : null,
        fogColor: scene && scene.fog ? scene.fog.color.clone() : new THREE.Color('#162033'),
        fogDensity: scene && scene.fog ? scene.fog.density : 0.008,
        sceneBg: scene && scene.background ? scene.background.clone() : new THREE.Color('#101726'),
        skyScale: window.skyDomeMesh ? window.skyDomeMesh.scale.x : 1,
        skyPos: window.skyDomeMesh ? window.skyDomeMesh.position.clone() : new THREE.Vector3(),
        skyVisible: window.skyDomeMesh ? window.skyDomeMesh.visible : true,
        dirVisible: globalThis.dirLight ? globalThis.dirLight.visible : true,
        dirIntensity: globalThis.dirLight ? globalThis.dirLight.intensity : 1.5,
        hemiIntensity: globalThis.hemiLight ? globalThis.hemiLight.intensity : 1.0,
        exposure: renderer ? renderer.toneMappingExposure : 1.18,
        hiddenSprites,
        rig,
        rigWasVisible
    };
}

function setExportStatus(visible, text = '', pct = null) {
    const d = _state.dom;
    if (!d || !d.exportStatusBox) return;
    d.exportStatusBox.style.display = visible ? 'flex' : 'none';
    if (d.exportStatusText && text) d.exportStatusText.textContent = text;
    if (d.exportBarFill && pct !== null) {
        d.exportBarFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    }
}

function setExportBusy(busy) {
    _state.exportBusy = Boolean(busy);
    const d = _state.dom;
    if (!d) return;
    if (d.cleanBtn) d.cleanBtn.disabled = _state.exportBusy;
    if (d.exportBrowserBtn) d.exportBrowserBtn.disabled = _state.exportBusy;
    if (d.exportProBtn) {
        d.exportProBtn.disabled = _state.exportBusy || !_state.capabilities.ffmpeg;
    }
}

async function refreshExportCapabilities() {
    const caps = await checkLocalExportCapabilities();
    _state.capabilities = caps;
    const d = _state.dom;
    if (d && d.exportProBtn) {
        d.exportProBtn.disabled = _state.exportBusy || !caps.ffmpeg;
        d.exportProBtn.title = caps.ffmpeg
            ? 'Export local 1080p 60 FPS H.264 via FFmpeg'
            : (caps.localExport ? 'Installez ffmpeg (brew install ffmpeg) pour l\'export Pro' : 'Serveur local + ffmpeg requis');
    }
    return caps;
}

export function setTeaserCleanFeed(enabled) {
    _state.cleanFeed = Boolean(enabled);
    document.body.classList.toggle('teaser-clean-feed', _state.cleanFeed);
    const d = _state.dom;
    if (d && d.cleanBtn) {
        d.cleanBtn.textContent = _state.cleanFeed ? '🧼 Clean Feed : ON' : '🧼 Clean Feed : OFF';
        d.cleanBtn.classList.toggle('active', _state.cleanFeed);
    }
    return _state.cleanFeed;
}

function triggerProExport() {
    if (!_state.active || _state.exportBusy || !_state.capabilities.ffmpeg) return;
    setExportBusy(true);
    setExportStatus(true, 'Export 1080p60 : démarrage…', 0);

    _state.exportHandle = startLocalProExport({
        cleanFeed: _state.cleanFeed,
        onProgress: ({ frame, total, pct }) => {
            const label = total > 0
                ? `Export 1080p60 : ${Math.round(pct)} % (frame ${frame}/${total})`
                : `Export 1080p60 : ${Math.round(pct)} %`;
            setExportStatus(true, label, pct);
        },
        onDone: () => {
            _state.exportHandle = null;
            setExportBusy(false);
            setExportStatus(true, 'Export MP4 1080p60 terminé ✓', 100);
        },
        onError: (msg) => {
            _state.exportHandle = null;
            setExportBusy(false);
            setExportStatus(true, `Erreur : ${msg}`, 0);
        }
    });
}

async function triggerBrowserExport() {
    if (!_state.active || _state.exportBusy) return;
    const d = _state.dom;
    setExportBusy(true);
    setExportStatus(true, 'Préparation capture navigateur…', 0);

    _state.exportHandle = await startBrowserQuickExport({
        cleanFeed: _state.cleanFeed,
        frameEl: d?.frame || null,
        getRenderer: () => globalThis.renderer,
        setResolutionOverride: (w, h, dpr) => {
            _state.exportOverride = (w && h) ? { w, h, dpr: dpr || 1 } : null;
            resizeTeaserViewport();
        },
        restartTeaserForExport: ({ onEnded }) => {
            if (!_state.active) return;
            const wasLoop = _state.loop;
            _state.loop = false;
            if (d?.loopBtn) d.loopBtn.textContent = '🔁 Boucle : OFF';
            if (d?.outControls) d.outControls.style.display = 'none';
            document.body.classList.remove('teaser-ended');
            _state.elapsed = 0;
            _state.lastPlan = -1;
            _state.seeking = false;
            _state.phase = 'playing';
            _state.lastFrameMs = performance.now();
            _state.onPlaybackEnded = () => {
                if (typeof onEnded === 'function') onEnded();
                _state.loop = wasLoop;
            };
        },
        onStatus: (msg) => {
            setExportStatus(true, msg, 15);
        },
        onDone: ({ filename }) => {
            _state.exportHandle = null;
            setExportBusy(false);
            setExportStatus(true, `Téléchargé : ${filename} ✓`, 100);
        },
        onError: (msg) => {
            _state.exportHandle = null;
            _state.onPlaybackEnded = null;
            setExportBusy(false);
            if (_state.active && d?.outControls) {
                _state.phase = 'ended';
                document.body.classList.add('teaser-ended');
                d.outControls.style.display = 'flex';
            }
            setExportStatus(true, msg, 0);
        }
    });
}

function resizeTeaserViewport() {
    if (!_state.active || !_state.dom) return;
    const renderer = globalThis.renderer;
    const camera = globalThis.camera;
    if (!renderer || !camera) return;

    let targetW;
    let targetH;
    let dpr;

    if (_state.exportOverride) {
        targetW = _state.exportOverride.w;
        targetH = _state.exportOverride.h;
        dpr = _state.exportOverride.dpr || 1;
    } else {
        const vw = Math.max(320, window.innerWidth);
        const vh = Math.max(180, window.innerHeight);
        targetW = vw;
        targetH = Math.round(vw / ASPECT_169);
        if (targetH > vh) {
            targetH = vh;
            targetW = Math.round(vh * ASPECT_169);
        }
        dpr = Math.min(window.devicePixelRatio || 1, 2);
    }

    renderer.setPixelRatio(dpr);
    renderer.setSize(targetW, targetH, false);
    camera.aspect = ASPECT_169;
    camera.updateProjectionMatrix();
    resizeCityPostFx(targetW, targetH, dpr);
}

function setInteriorStage(kind) {
    const scene = globalThis.scene;
    const camera = globalThis.camera;
    const cityRoot = getCityRoot();
    setCityWeatherOverride(null);
    setCityPostFxActive(false);

    if (cityRoot) cityRoot.visible = false;
    if (_state.bounceLive) _state.bounceLive.grp.visible = (kind === 'bounce_live');
    if (_state.heroCar) _state.heroCar.grp.visible = false;

    if (kind === 'bedroom' || kind === 'pro_studio') {
        if (typeof window.applyStudioLocation === 'function') {
            window.applyStudioLocation(kind);
        }
        if (window.skyDomeMesh) {
            window.skyDomeMesh.scale.setScalar(1);
            window.skyDomeMesh.position.set(0, 0, 0);
            window.skyDomeMesh.visible = true;
        }
        if (scene) {
            scene.background = new THREE.Color('#101726');
            scene.fog = new THREE.FogExp2('#162033', 0.008);
        }
        if (kind === 'bedroom') {
            window.roomTierLightMult = 0.72;
            window.currentRoomVisualTier = 1;
            if (globalThis.dirLight) { globalThis.dirLight.visible = true; globalThis.dirLight.intensity = 0.45; globalThis.dirLight.color.set('#ffe7c2'); }
            if (globalThis.hemiLight) { globalThis.hemiLight.intensity = 0.62; globalThis.hemiLight.color.set('#9ab8f5'); globalThis.hemiLight.groundColor.set('#3d2c20'); }
            if (globalThis.bedsideLight) globalThis.bedsideLight.intensity = 2.6;
            if (globalThis.deskHaloLight) globalThis.deskHaloLight.intensity = 3.2;
            if (globalThis.ceilingLight) globalThis.ceilingLight.intensity = 0.2;
            if (globalThis.windowBounceLight) globalThis.windowBounceLight.intensity = 1.6;
        } else {
            window.roomTierLightMult = 0.48;
            window.currentRoomVisualTier = 3;
            if (globalThis.dirLight) { globalThis.dirLight.visible = true; globalThis.dirLight.intensity = 1.45; globalThis.dirLight.color.set('#ffcf96'); globalThis.dirLight.position.set(7.8, 10.5, 1.2); }
            if (globalThis.hemiLight) { globalThis.hemiLight.intensity = 0.72; globalThis.hemiLight.color.set('#b7ccff'); globalThis.hemiLight.groundColor.set('#4c382a'); }
            if (globalThis.ceilingLight) globalThis.ceilingLight.intensity = 0.1;
            if (globalThis.windowBounceLight) globalThis.windowBounceLight.intensity = 3.2;
            if (typeof window.syncProStudioGuests3D === 'function') { try { window.syncProStudioGuests3D(); } catch {} }
        }
        if (typeof window.updateLivePcScreen === 'function') { try { window.updateLivePcScreen(performance.now() * 0.001); } catch {} }
    } else if (kind === 'bounce_live') {
        if (window.proStudioGroup) window.proStudioGroup.visible = false;
        if (window.bedroomWorldGroups) {
            window.bedroomWorldGroups.forEach(g => { if (g) g.visible = false; });
        }
        if (window.skyDomeMesh) window.skyDomeMesh.visible = false;
        if (scene) {
            scene.background = new THREE.Color('#070410');
            scene.fog = new THREE.FogExp2('#090514', 0.018);
        }
        if (globalThis.dirLight) { globalThis.dirLight.visible = true; globalThis.dirLight.intensity = 0.30; globalThis.dirLight.color.set('#c4b5fd'); }
        if (globalThis.hemiLight) { globalThis.hemiLight.intensity = 0.55; globalThis.hemiLight.color.set('#a855f7'); globalThis.hemiLight.groundColor.set('#1e1b4b'); }
        if (globalThis.ceilingLight) globalThis.ceilingLight.intensity = 0;
        if (globalThis.windowBounceLight) globalThis.windowBounceLight.intensity = 0;
    }

    if (camera) {
        camera.near = 0.08;
        camera.far = 280;
        camera.aspect = ASPECT_169;
        camera.updateProjectionMatrix();
    }
}

function setCityStage(hour, rain, camX, camZ, showCar = false) {
    const cityRoot = getCityRoot();
    if (window.proStudioGroup) window.proStudioGroup.visible = false;
    if (window.bedroomWorldGroups) {
        window.bedroomWorldGroups.forEach(g => { if (g) g.visible = false; });
    }
    if (_state.bounceLive) _state.bounceLive.grp.visible = false;
    if (_state.heroCar) _state.heroCar.grp.visible = showCar;
    if (cityRoot) cityRoot.visible = true;
    if (window.skyDomeMesh) {
        window.skyDomeMesh.visible = true;
        window.skyDomeMesh.scale.setScalar(9.5);
        window.skyDomeMesh.position.set(camX, 0, camZ);
    }

    if (globalThis.camera) {
        globalThis.camera.near = 0.25;
        globalThis.camera.far = 1600;
        globalThis.camera.aspect = ASPECT_169;
        globalThis.camera.updateProjectionMatrix();
    }

    forceStreamTilesAt(camX, camZ);
    setCityPostFxActive(true);
    setCityWeatherOverride({ hour, rain });
}

function updateJuicyOverlays(t, camX = 0, camZ = 0) {
    const d = _state.dom;
    if (!d) return;

    // 1. Mini-DAW live (0.25s - 2.05s)
    const dawShow = (t >= 0.25 && t <= 2.05);
    if (dawShow) {
        const p = Math.min(clamp01((t - 0.25) / 0.22), clamp01((2.05 - t) / 0.20));
        d.dawCard.style.opacity = String(p);
        d.dawCard.style.transform = `translateY(${((1 - easeOutCubic(p)) * 14).toFixed(1)}px)`;
        const activeStep = Math.floor((t * 140 / 60) * 2) % 8;
        d.dawPads.forEach((pad, idx) => pad.classList.toggle('active', idx === activeStep));
        d.dawBars.forEach((bar, idx) => {
            const h = 24 + Math.abs(Math.sin(t * 9.5 + idx * 0.7)) * 72;
            bar.style.height = `${Math.round(h)}%`;
        });
    } else {
        d.dawCard.style.opacity = '0';
    }

    // 2. Review + Disque de Platine (2.55s - 4.35s)
    const platShow = (t >= 2.55 && t <= 4.35);
    if (platShow) {
        const p = Math.min(clamp01((t - 2.55) / 0.22), clamp01((4.35 - t) / 0.20));
        d.platineCard.style.opacity = String(p);
        d.platineCard.style.transform = `translateX(${((1 - easeOutCubic(p)) * 18).toFixed(1)}px)`;
        d.platDisc.style.transform = `rotate(${(t * 240).toFixed(1)}deg)`;
    } else {
        d.platineCard.style.opacity = '0';
    }

    // 3. Nitro Speedometer + Speed-Lines (6.95s - 11.65s)
    const nitroShow = (t >= 6.95 && t <= 11.65);
    if (nitroShow) {
        const p = Math.min(clamp01((t - 6.95) / 0.20), clamp01((11.65 - t) / 0.20));
        const ramp = clamp01((t - 6.95) / 4.2);
        const kmh = Math.round(78 + easeOutCubic(ramp) * 94 + Math.sin(t * 19) * 2);
        d.nitroCard.style.opacity = String(p);
        d.nitroCard.style.transform = `translateY(${((1 - easeOutCubic(p)) * 14).toFixed(1)}px)`;
        d.nitroVal.textContent = `${kmh} KM/H`;
        d.nitroBar.style.width = `${Math.round(55 + ramp * 44)}%`;
        d.speedlines.style.opacity = String((0.35 + ramp * 0.45) * p);
    } else {
        d.nitroCard.style.opacity = '0';
        d.speedlines.style.opacity = '0';
    }

    // 4. Concert Live Badge (11.95s - 14.25s)
    const liveShow = (t >= 11.95 && t <= 14.25);
    if (liveShow) {
        const p = Math.min(clamp01((t - 11.95) / 0.20), clamp01((14.25 - t) / 0.20));
        d.liveCard.style.opacity = String(p);
        d.liveDot.style.opacity = Math.sin(t * 8.0) > 0 ? '1' : '0.35';
    } else {
        d.liveCard.style.opacity = '0';
    }

    // 5. Pop-up Top 1 Charts & Revenus Viraux (4.65s - 6.65s)
    const chartsShow = (t >= 4.65 && t <= 6.65);
    if (chartsShow) {
        const p = Math.min(clamp01((t - 4.65) / 0.22), clamp01((6.65 - t) / 0.20));
        const prog = easeOutCubic(clamp01((t - 4.65) / 1.7));
        const cash = Math.round(12400 + prog * 33400);
        const streams = (0.8 + prog * 1.6).toFixed(1);
        d.chartsCard.style.opacity = String(p);
        d.chartsCard.style.transform = `translateX(${((easeOutCubic(p) - 1) * 18).toFixed(1)}px)`;
        d.chartsCash.textContent = `+${cash.toLocaleString('fr-FR')} $`;
        d.chartsStreams.textContent = `${streams}M STREAMS`;
    } else {
        d.chartsCard.style.opacity = '0';
    }

    // 6. Mini-GPS Bounce City & Quartiers Dynamiques (6.95s - 11.65s & 14.55s - 19.45s)
    const gpsSegA = (t >= 6.95 && t <= 11.65);
    const gpsSegB = (t >= 14.55 && t <= 19.45);
    if (gpsSegA || gpsSegB) {
        const p = gpsSegA
            ? Math.min(clamp01((t - 6.95) / 0.20), clamp01((11.65 - t) / 0.20))
            : Math.min(clamp01((t - 14.55) / 0.20), clamp01((19.45 - t) / 0.20));
        d.gpsCard.style.opacity = String(p);
        d.gpsCard.style.transform = `translateY(${((1 - easeOutCubic(p)) * 14).toFixed(1)}px)`;
        const gx = 50 + clamp01((camX + 900) / 1800 - 0.5) * 64;
        const gz = 50 + clamp01((camZ + 900) / 1800 - 0.5) * 64;
        d.gpsDot.style.left = `${Math.max(14, Math.min(86, gx)).toFixed(1)}%`;
        d.gpsDot.style.top = `${Math.max(14, Math.min(86, gz)).toFixed(1)}%`;
        if (t < 9.6) d.gpsDistrict.textContent = 'COURS DES 50-BPM';
        else if (t < 11.8) d.gpsDistrict.textContent = 'QUAI DE LA BASSE';
        else if (t < 16.8) d.gpsDistrict.textContent = 'LES GRANDES NEFS';
        else d.gpsDistrict.textContent = 'TOUR 44 · NUIT & PLUIE';
    } else {
        d.gpsCard.style.opacity = '0';
    }

    // 7. Succès Débloqué / Hype Max (19.65s - 21.25s)
    const hypeShow = (t >= 19.65 && t <= 21.25);
    if (hypeShow) {
        const p = Math.min(clamp01((t - 19.65) / 0.16), clamp01((21.25 - t) / 0.18));
        d.hypeCard.style.opacity = String(p);
        d.hypeCard.style.transform = `translateX(${((1 - easeOutCubic(p)) * 16).toFixed(1)}px)`;
    } else {
        d.hypeCard.style.opacity = '0';
    }
}

function updatePackshotOverlay(t) {
    const d = _state.dom;
    if (!d) return;

    if (t < 21.6) {
        d.packshot.style.opacity = '0';
        d.vignette.style.opacity = '0.38';
        return;
    }

    const pIn = clamp01((t - 21.6) / 0.55);
    d.packshot.style.opacity = '1';
    d.vignette.style.opacity = String(0.38 + pIn * 0.42);

    const ls = 0.30 - 0.12 * easeOutExpo((t - 21.6) / 0.85);
    d.titleRow.style.letterSpacing = `${ls.toFixed(3)}em`;
    d.titleRow.style.textIndent = `${ls.toFixed(3)}em`;

    const glyphs = d.letterEls;
    for (let i = 0; i < glyphs.length; i++) {
        const lt = clamp01((t - (21.6 + i * 0.032)) / 0.40);
        const e = easeOutExpo(lt);
        glyphs[i].style.transform = `translateY(${((1 - e) * 115).toFixed(1)}%)`;
        glyphs[i].style.opacity = String(clamp01(lt * 1.8));
    }

    if (t >= 22.05 && t <= 22.95) {
        d.titleRow.classList.add('shimmer');
        const sp = 120 - 240 * easeInOutCubic((t - 22.05) / 0.88);
        d.titleRow.style.setProperty('--shimmer-pos', `${sp.toFixed(1)}%`);
    } else {
        d.titleRow.classList.remove('shimmer');
    }

    const lineT = easeOutExpo((t - 21.82) / 0.50);
    d.line.style.transform = `scaleX(${lineT.toFixed(3)})`;
    d.line.style.opacity = String(lineT);

    const subT = easeOutCubic((t - 21.88) / 0.48);
    d.sub.style.transform = `translateY(${((1 - subT) * 12).toFixed(1)}px)`;
    d.sub.style.opacity = String(subT);
}

function positionHeroCar(cx, cz, yaw, t) {
    const hc = _state.heroCar;
    if (!hc) return;
    const gy = getCityGroundHeight(cx, cz);
    hc.grp.position.set(cx, gy + 0.02, cz);
    hc.grp.rotation.set(0, yaw, 0);
    const pulse = 0.85 + Math.sin(t * 36) * 0.28;
    hc.flames.forEach((f) => f.scale.set(1, 1, pulse));
}

function evaluateTeaserFrame(t) {
    const camera = globalThis.camera;
    const renderer = globalThis.renderer;
    const scene = globalThis.scene;
    const d = _state.dom;
    if (!camera || !renderer || !scene || !d) return;

    // Fade in (0..0.35s) & fade out (24.4..24.8s)
    let curtainAlpha = 0;
    if (t < 0.35) curtainAlpha = 1 - easeOutCubic(t / 0.35);
    else if (t > 24.4) curtainAlpha = easeInCubic((t - 24.4) / 0.4);
    d.curtain.style.opacity = String(clamp01(curtainAlpha));

    // Dynamic whip-flash cuts
    let flashAlpha = 0;
    if (t >= 2.12 && t <= 2.28) flashAlpha = Math.sin(clamp01((t - 2.12) / 0.16) * Math.PI) * 0.38;
    else if (t >= 11.72 && t <= 11.88) flashAlpha = Math.sin(clamp01((t - 11.72) / 0.16) * Math.PI) * 0.34;
    d.flash.style.opacity = String(clamp01(flashAlpha));

    // 10 distinct camera-move shots
    let plan = 10;
    if (t < 2.2) plan = 1;
    else if (t < 4.5) plan = 2;
    else if (t < 6.8) plan = 3;
    else if (t < 9.6) plan = 4;
    else if (t < 11.8) plan = 5;
    else if (t < 14.4) plan = 6;
    else if (t < 16.8) plan = 7;
    else if (t < 19.6) plan = 8;
    else if (t < 21.3) plan = 9;
    else plan = 10;

    // Sub-plan inside Plan 9 (3 beat micro-cuts)
    let sub9 = 0;
    if (plan === 9) {
        if (t < 20.16) sub9 = 0;
        else if (t < 20.72) sub9 = 1;
        else sub9 = 2;
    }

    const planKey = plan * 10 + sub9;
    if (planKey !== _state.lastPlan) {
        _state.lastPlan = planKey;
        if (plan === 1) setInteriorStage('bedroom');
        else if (plan === 2) setInteriorStage('pro_studio');
        else if (plan === 3) setCityStage(9.8, 0.0, -355, -76, false);
        else if (plan === 4) setCityStage(10.6, 0.0, 87, -395, true);
        else if (plan === 5) setCityStage(11.2, 0.0, -445, 280, true);
        else if (plan === 6) setInteriorStage('bounce_live');
        else if (plan === 7) setCityStage(18.5, 0.0, -510, 670, false);
        else if (plan === 8) setCityStage(22.5, 1.0, 72, -490, false);
        else if (plan === 9) {
            if (sub9 === 0) setCityStage(18.2, 0.0, 505, -600, false);
            else if (sub9 === 1) setCityStage(22.2, 0.0, -76, -196, false);
            else setCityStage(18.7, 0.0, 355, -218, false);
        } else if (plan === 10) setCityStage(19.1, 0.0, 558, -338, false);
    }

    let fov = 56;
    let rollDeg = 0;
    let isCity = false;

    if (plan === 1) {
        // 1. Macro Low-Angle Push-In -> Whip-Pan 90 deg right (Chambre + DAW)
        const u = clamp01(t / 2.2);
        const push = easeInOutCubic(Math.min(1, u / 0.80));
        const whip = easeInCubic(clamp01((u - 0.78) / 0.22));
        _vFrom.set(-0.65, 0.92, -1.65);
        _vTo.set(-1.55, 1.02, -2.72);
        _vPos.lerpVectors(_vFrom, _vTo, push);
        _vLookFrom.set(-2.05, 0.92, -3.45);
        _vLookTo.set(1.20, 1.08, -3.10);
        _vLook.lerpVectors(_vLookFrom, _vLookTo, whip);
        fov = 58 - 10 * push + 8 * whip;
        rollDeg = whip * 5.0;
        renderer.toneMappingExposure = 1.08;
    } else if (plan === 2) {
        // 2. Dutch-Tilt Orbit 120 deg around SSL Console -> Crane Up to Skyline Bay Window
        const u = clamp01((t - 2.2) / 2.3);
        const e = easeInOutCubic(u);
        const ang = -1.25 + e * 2.05;
        const rad = 2.65 - e * 0.45;
        _vPos.set(3.95 + Math.sin(ang) * rad, 0.55 + e * 1.25, -0.10 + Math.cos(ang) * rad);
        _vLookFrom.set(4.15, 0.58, -0.10);
        _vLookTo.set(7.40, 1.38, -0.15);
        _vLook.lerpVectors(_vLookFrom, _vLookTo, Math.pow(e, 1.4));
        fov = 60 + 8 * e;
        rollDeg = -6.5 + e * 10.5;
        if (typeof window.updateProStudioAnim === 'function') { try { window.updateProStudioAnim(t); } catch {} }
        if (typeof window.updateLivePcScreen === 'function') { try { window.updateLivePcScreen(t); } catch {} }
        renderer.toneMappingExposure = 1.15;
    } else if (plan === 3) {
        // 3. Dolly-Zoom (Vertigo Pull-Back + Telephoto Tighten) on Théâtre Basslin
        isCity = true;
        const u = clamp01((t - 4.5) / 2.3);
        const e = easeInOutCubic(u);
        const cz = -88.0 + e * 36.0;
        const gCam = getCityGroundHeight(-355, cz);
        const gLook = getCityGroundHeight(-355, -126);
        _vPos.set(-355, gCam + 1.55 + e * 0.45, cz);
        _vLook.set(-355, gLook + 10.2, -126);
        fov = 76 - 34 * e; // 76° -> 42° real Vertigo lens compression
        rollDeg = 0;
        renderer.toneMappingExposure = 1.16;
    } else if (plan === 4) {
        // 4. Low Chase Cam + Lateral Drift + Nitro Shake along clear Cours des 50-BPM corridor (minClr=10.5m)
        isCity = true;
        const u = clamp01((t - 6.8) / 2.8);
        const e = easeInCubic(u) * 0.35 + u * 0.65;
        const carX = 102.0 - e * 25.7; // dans l'axe de la chaussée réelle
        const carZ = -341.0 - e * 130.0;
        const yaw = Math.atan2(-25.7, -130.0);
        positionHeroCar(carX, carZ, yaw, t);

        const gCar = getCityGroundHeight(carX, carZ);
        const fwdX = Math.sin(yaw), fwdZ = Math.cos(yaw);
        const latX = fwdZ, latZ = -fwdX;
        const drift = Math.sin(u * Math.PI * 1.2) * 1.05;
        const camX = carX - fwdX * 5.6 + latX * drift;
        const camZ = carZ - fwdZ * 5.6 + latZ * drift;
        const gCam = getCityGroundHeight(camX, camZ);
        const shake = Math.sin(t * 42.0) * 0.032;
        _vPos.set(camX, gCam + 1.05 + shake, camZ);
        _vLook.set(carX + fwdX * 11.0, gCar + 2.1, carZ + fwdZ * 11.0);
        fov = 62 + 12 * e;
        rollDeg = -drift * 2.0;
        renderer.toneMappingExposure = 1.16;
    } else if (plan === 5) {
        // 5. Fixed Side-Street Pan-Track Fly-By on dry Quai de la Basse boulevard (z=286, dry + clear)
        isCity = true;
        const u = clamp01((t - 9.6) / 2.2);
        const carX = -515.0 + u * 140.0;
        const carZ = 286.0;
        const yaw = Math.PI * 0.5;
        positionHeroCar(carX, carZ, yaw, t);

        const gCam = getCityGroundHeight(-445, 272);
        const gCar = getCityGroundHeight(carX, carZ);
        _vPos.set(-445, gCam + 0.90, 272);
        _vLook.set(carX, gCar + 0.95, carZ);
        fov = 62 - Math.sin(u * Math.PI) * 16;
        rollDeg = (u - 0.5) * 3.5;
        renderer.toneMappingExposure = 1.16;
    } else if (plan === 6) {
        // 6. Bounce Live 3D Stéréonox: Sweeping 180 deg Orbit + 130 BPM Snap-Zooms
        const u = clamp01((t - 11.8) / 2.6);
        const e = easeInOutCubic(u);
        const ang = -1.15 + e * 2.30;
        const rad = 8.4 - Math.sin(u * Math.PI) * 2.6;
        const beat = Math.pow(Math.max(0, Math.sin((t * 130 / 60) * Math.PI * 2)), 4);
        _vPos.set(Math.sin(ang) * rad, 3.6 - Math.sin(u * Math.PI) * 1.4, -0.8 + Math.cos(ang) * rad * 0.48);
        _vLook.set(0, 2.55, -6.2);
        fov = 62 - beat * 7.5;
        rollDeg = Math.sin(u * Math.PI * 2) * 3.2;
        tickBounceLive(t);
        renderer.toneMappingExposure = 1.24;
    } else if (plan === 7) {
        // 7. Diagonal Drone Swoop Dive onto Grandes Nefs & Colosse de Bois (minClr=18.7m, Golden Hour)
        isCity = true;
        const u = clamp01((t - 14.4) / 2.4);
        const e = easeOutCubic(u);
        const cx = -496.0 - e * 24.0;
        const cz = 650.0 + e * 40.0;
        const gCam = getCityGroundHeight(cx, cz);
        const gLook = getCityGroundHeight(-566, 682);
        _vPos.set(cx, gCam + 15.0 - e * 12.6, cz);
        _vLook.set(-566, gLook + 7.2, 682);
        fov = 60 - 4 * e;
        rollDeg = (1 - e) * -4.0;
        renderer.toneMappingExposure = 1.18;
    } else if (plan === 8) {
        // 8. Night + Rain Puddle Reflection -> 80 deg Vertical Crane Tilt-Up w/ Cinema Roll (Tour 44, minClr=14.5m)
        isCity = true;
        const u = clamp01((t - 16.8) / 2.8);
        const e = easeInOutCubic(u);
        const cx = 78.0 - e * 12.0;
        const cz = -470.0 - e * 40.0;
        const gCam = getCityGroundHeight(cx, cz);
        const gTower = getCityGroundHeight(-21, -517);
        _vPos.set(cx, gCam + 0.72 + e * 2.6, cz);
        _vLook.set(-21, gTower + 4.0 + Math.pow(e, 1.28) * 108.0, -517);
        fov = 58 + 10 * e;
        rollDeg = Math.sin(u * Math.PI) * 8.5;
        renderer.toneMappingExposure = 1.24;
    } else if (plan === 9) {
        // 9. Drop 3 Rapid Beat Micro-Cuts (Cathédrale Saint-Paul -> Place du Trône -> Quartier Buffay)
        isCity = true;
        const localT = (t - 19.6) % 0.56;
        const punch = easeOutExpo(clamp01(localT / 0.56));
        if (sub9 === 0) {
            const gCam = getCityGroundHeight(502, -600);
            const gLook = getCityGroundHeight(576, -598);
            _vPos.set(502 + punch * 8, gCam + 2.0, -600);
            _vLook.set(576, gLook + 21.0, -598);
            fov = 64 - punch * 14;
            rollDeg = -2.5;
        } else if (sub9 === 1) {
            const gCam = getCityGroundHeight(-76, -196);
            const gLook = getCityGroundHeight(-54, -201);
            _vPos.set(-76 + punch * 6, gCam + 2.2, -196);
            _vLook.set(-54, gLook + 5.5, -201);
            fov = 60 - punch * 12;
            rollDeg = 2.5;
        } else {
            const gCam = getCityGroundHeight(354, -218);
            const gLook = getCityGroundHeight(315, -220);
            _vPos.set(354 - punch * 7, gCam + 2.0, -218);
            _vLook.set(315, gLook + 5.8, -220);
            fov = 60 - punch * 12;
            rollDeg = -1.8;
        }
        renderer.toneMappingExposure = 1.20;
    } else {
        // 10. Drone Pull-Back & Ascension over Fort des Ducs + Esplanade du Miroir (minClr=11.9m) + Packshot "BOUNCE IT"
        isCity = true;
        const u = clamp01((t - 21.3) / 3.5);
        const e = easeOutCubic(u);
        const cx = 568.0 - e * 20.0;
        const cz = -342.0 + e * 8.0;
        const gCam = getCityGroundHeight(cx, cz);
        const gLook = getCityGroundHeight(612, -360);
        _vPos.set(cx, gCam + 1.8 + e * 4.5, cz);
        _vLook.set(612, gLook + 10.5, -360);
        fov = 60 - 4 * e;
        rollDeg = 0;
        renderer.toneMappingExposure = 1.15;
    }

    camera.fov = fov;
    camera.position.copy(_vPos);
    camera.lookAt(_vLook);
    camera.rotation.order = 'YXZ';
    camera.rotation.z += (rollDeg * Math.PI) / 180;
    camera.updateProjectionMatrix();

    if (isCity) {
        if (window.skyDomeMesh) window.skyDomeMesh.position.set(_vPos.x, 0, _vPos.z);
        const fakePose = { x: _vPos.x, z: _vPos.z, yaw: camera.rotation.y };
        updateCityEnvironment(t + 10.0, fakePose);
        const w = getCityWeatherState() || { hour: 12, rain: 0, isNight: false, isGolden: false };
        tickCityNpcs(t + 10.0, fakePose);
        tickNantesMonuments(t + 10.0, fakePose, w.isNight, w.isGolden);
        tickNantesPlazas(t + 10.0, w.isNight, w.isGolden);
        updateCityLightingAndPostFx(w, scene, camera);
        renderCityFrame(renderer, scene, camera);
    } else if (typeof window.renderInteriorFrame === 'function') {
        window.renderInteriorFrame(renderer, scene, camera);
    } else {
        renderer.render(scene, camera);
    }

    updateJuicyOverlays(t, _vPos.x, _vPos.z);
    updatePackshotOverlay(t);
}

function renderTeaserTick(renderer, scene, camera) {
    tickJuice(0); // remet à zéro flou, pulsation et particules de jeu pendant le film
    if (!_state.active || !renderer || !scene || !camera) return;

    if (_state.phase === 'preloading') {
        renderer.render(scene, camera);
        return;
    }

    if (_state.phase === 'playing') {
        const now = performance.now();
        if (!_state.seeking) {
            const dt = Math.min(0.05, Math.max(0.001, (now - _state.lastFrameMs) * 0.001));
            _state.lastFrameMs = now;
            _state.elapsed += dt;
        }

        if (_state.elapsed >= TEASER_DURATION) {
            if (_state.loop) {
                _state.elapsed = 0;
                _state.lastPlan = -1;
            } else {
                _state.elapsed = TEASER_DURATION;
                _state.phase = 'ended';
                document.body.classList.add('teaser-ended');
                if (_state.onPlaybackEnded) {
                    const cb = _state.onPlaybackEnded;
                    _state.onPlaybackEnded = null;
                    try { cb(); } catch {}
                }
                if (_state.dom?.outControls) _state.dom.outControls.style.display = 'flex';
                refreshExportCapabilities();
            }
        }
    }

    evaluateTeaserFrame(_state.elapsed);
    if (_state.exportBusy && _state.exportHandle && _state.onPlaybackEnded && _state.dom?.exportBarFill) {
        const pct = clamp01(_state.elapsed / TEASER_DURATION) * 100;
        _state.dom.exportBarFill.style.width = `${pct.toFixed(1)}%`;
    }
}

async function waitStreamingSettled(points, timeoutMs = 6000) {
    for (const [px, pz] of points) {
        forceStreamTilesAt(px, pz);
    }
    const started = performance.now();
    while (!isCityStreamingIdle() && (performance.now() - started) < timeoutMs) {
        await new Promise(r => setTimeout(r, 80));
    }
}

export async function startCityTeaser() {
    if (_state.active) return;
    const renderer = globalThis.renderer;
    const scene = globalThis.scene;
    const camera = globalThis.camera;
    if (!renderer || !scene || !camera) return;

    const d = ensureTeaserDom();
    _state.snapshot = captureSnapshot();
    _state.active = true;
    _state.phase = 'preloading';
    _state.elapsed = 0;
    _state.lastPlan = -1;
    _state.seeking = false;

    window._teaserActive = true;
    window._teaserResize = resizeTeaserViewport;
    window._teaserRenderFrame = renderTeaserTick;

    document.body.classList.add('teaser-active');
    document.body.classList.remove('teaser-ended');
    document.body.classList.toggle('teaser-clean-feed', _state.cleanFeed);
    setTeaserCleanFeed(_state.cleanFeed);
    setExportStatus(false);
    refreshExportCapabilities();
    const loginScreen = document.getElementById('login-screen');
    if (loginScreen) loginScreen.style.display = 'none';

    d.root.style.display = 'flex';
    d.curtain.style.opacity = '1';
    d.preloadNote.style.display = 'block';
    d.outControls.style.display = 'none';

    d.frame.insertBefore(renderer.domElement, d.vignette);
    resizeTeaserViewport();

    try {
        await prepareCityForTeaser();
        buildBounceLiveStage(scene);
        buildTeaserHeroCar(scene);

        scene.traverse((obj) => {
            if (obj.isSprite && obj.visible) {
                obj.visible = false;
                if (_state.snapshot && !_state.snapshot.hiddenSprites.includes(obj)) {
                    _state.snapshot.hiddenSprites.push(obj);
                }
            }
        });
        const cityRig = scene.getObjectByName('CityPlayerRig');
        if (cityRig && _state.snapshot) {
            _state.snapshot.rig = cityRig;
            _state.snapshot.rigWasVisible = cityRig.visible;
            cityRig.visible = false;
        }

        const keyPoints = [
            [-355, -86],
            [87, -395],
            [-445, 280],
            [-510, 670],
            [72, -490],
            [520, -600],
            [-54, -201],
            [340, -215],
            [558, -338]
        ];
        await waitStreamingSettled(keyPoints, 6500);

        for (const [hx, hz] of keyPoints) {
            setCityStage(10.0, 0, hx, hz, false);
            updateCityEnvironment(1.0, { x: hx, z: hz, yaw: 0 });
            const w = getCityWeatherState() || { hour: 10, rain: 0, isNight: false, isGolden: false };
            tickCityNpcs(1.0, { x: hx, z: hz, yaw: 0 });
            updateCityLightingAndPostFx(w, scene, camera);
            renderCityFrame(renderer, scene, camera);
        }
    } catch (err) {
        console.warn('[CityTeaser] Preload warning:', err);
    }

    if (!_state.active) return;
    d.preloadNote.style.display = 'none';
    _state.phase = 'playing';
    _state.lastFrameMs = performance.now();
    evaluateTeaserFrame(0);
}

export function stopCityTeaser() {
    if (!_state.active) return;
    const snap = _state.snapshot;
    const renderer = globalThis.renderer;
    const scene = globalThis.scene;
    const camera = globalThis.camera;

    if (_state.exportHandle && typeof _state.exportHandle.cancel === 'function') {
        try { _state.exportHandle.cancel(); } catch {}
    }
    _state.exportHandle = null;
    _state.onPlaybackEnded = null;
    _state.exportOverride = null;
    setExportBusy(false);

    _state.active = false;
    _state.phase = 'idle';
    _state.lastPlan = -1;
    _state.seeking = false;
    window._teaserActive = false;

    setCityWeatherOverride(null);
    setCityPostFxActive(false);

    const cityRoot = getCityRoot();
    if (cityRoot) cityRoot.visible = false;
    if (_state.bounceLive) _state.bounceLive.grp.visible = false;
    if (_state.heroCar) _state.heroCar.grp.visible = false;

    if (snap) {
        if (renderer && renderer.domElement && snap.canvasParent) {
            renderer.domElement.style.width = '';
            renderer.domElement.style.height = '';
            snap.canvasParent.appendChild(renderer.domElement);
        }
        const st = (typeof globalThis.state === 'object' && globalThis.state) ? globalThis.state : null;
        if (st) {
            if (snap.stateActiveLocation !== undefined) st.activeLocation = snap.stateActiveLocation;
            if (snap.stateRoomTier !== undefined) st.roomTier = snap.stateRoomTier;
        }
        window.roomTierLightMult = snap.roomTierLightMult;
        window.currentRoomVisualTier = snap.currentRoomVisualTier;

        if (typeof window.applyStudioLocation === 'function') {
            window.applyStudioLocation(snap.activeStudioLocation || 'bedroom');
        }
        if (window.skyDomeMesh) {
            window.skyDomeMesh.scale.setScalar(snap.skyScale);
            window.skyDomeMesh.position.copy(snap.skyPos);
            window.skyDomeMesh.visible = snap.skyVisible;
        }
        if (scene) {
            scene.background = snap.sceneBg.clone();
            scene.fog = new THREE.FogExp2(snap.fogColor.getHex(), snap.fogDensity);
        }
        if (globalThis.dirLight) {
            globalThis.dirLight.visible = snap.dirVisible;
            globalThis.dirLight.intensity = snap.dirIntensity;
        }
        if (globalThis.hemiLight) globalThis.hemiLight.intensity = snap.hemiIntensity;

        for (let i = 0; i < snap.hiddenSprites.length; i++) {
            snap.hiddenSprites[i].visible = true;
        }
        if (snap.rig) snap.rig.visible = snap.rigWasVisible;

        if (camera && renderer) {
            const w = window.innerWidth;
            const h = window.innerHeight;
            const dpr = getCanvasDpr();
            renderer.setPixelRatio(dpr);
            renderer.setSize(w, h);
            renderer.toneMappingExposure = snap.exposure;
            camera.fov = snap.fov;
            camera.near = snap.near;
            camera.far = snap.far;
            camera.aspect = w / Math.max(1, h);
            if (snap.camPos) camera.position.copy(snap.camPos);
            if (snap.camRot) camera.rotation.copy(snap.camRot);
            camera.updateProjectionMatrix();
        }
        const loginScreen = document.getElementById('login-screen');
        if (loginScreen) loginScreen.style.display = snap.loginDisplay || 'flex';
    }

    if (_state.dom) {
        _state.dom.root.style.display = 'none';
        _state.dom.preloadNote.style.display = 'none';
        _state.dom.outControls.style.display = 'none';
        _state.dom.dawCard.style.opacity = '0';
        _state.dom.platineCard.style.opacity = '0';
        _state.dom.nitroCard.style.opacity = '0';
        _state.dom.liveCard.style.opacity = '0';
        _state.dom.chartsCard.style.opacity = '0';
        _state.dom.gpsCard.style.opacity = '0';
        _state.dom.hypeCard.style.opacity = '0';
        _state.dom.speedlines.style.opacity = '0';
    }
    document.body.classList.remove('teaser-active', 'teaser-ended', 'teaser-clean-feed');
    setExportStatus(false);
    _state.snapshot = null;
}

export function isCityTeaserActive() {
    return _state.active;
}

export function initCityTeaser() {
    const btn = document.getElementById('btn-login-teaser');
    if (btn) {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            startCityTeaser();
        });
    }

    window.addEventListener('keydown', (e) => {
        if (_state.active && e.key === 'Escape') {
            e.preventDefault();
            stopCityTeaser();
            return;
        }
        if (_state.active && _state.phase === 'ended' && !_state.exportBusy && e.shiftKey && e.key && e.key.toLowerCase() === 'e') {
            e.preventDefault();
            if (_state.capabilities.ffmpeg) triggerProExport();
            else triggerBrowserExport();
            return;
        }
        const loginScreen = document.getElementById('login-screen');
        const onLogin = loginScreen && loginScreen.style.display !== 'none';
        if (onLogin && !_state.active && e.shiftKey && e.key && e.key.toLowerCase() === 't') {
            if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
            e.preventDefault();
            startCityTeaser();
        }
    });

    window.startCityTeaser = startCityTeaser;
    window.stopCityTeaser = stopCityTeaser;
    window._teaserSetCleanFeed = setTeaserCleanFeed;
    window._teaserState = () => ({
        active: _state.active,
        phase: _state.phase,
        elapsed: Number(_state.elapsed.toFixed(3)),
        plan: _state.lastPlan,
        loop: _state.loop,
        cleanFeed: _state.cleanFeed
    });
    window._teaserSeek = (sec) => {
        if (!_state.active) return;
        _state.seeking = true;
        _state.phase = 'playing';
        _state.elapsed = Math.max(0, Math.min(TEASER_DURATION, Number(sec) || 0));
        evaluateTeaserFrame(_state.elapsed);
    };
}
