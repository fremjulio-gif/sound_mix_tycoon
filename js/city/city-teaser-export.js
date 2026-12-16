/**
 * Module d'export vidéo pour le Teaser Cinématique 16:9 Bounce City.
 * - Voie 1 (Pro 1080p60) : dialogue avec le serveur local (/__export_teaser_*) pilotant FFmpeg.
 * - Voie 2 (Navigateur autonome) : capture WebGL 1920x1080 ou onglet recadré (CropTarget) + MediaRecorder.
 */

export async function checkLocalExportCapabilities() {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 2000) : null;
    try {
        const res = await fetch('/__export_teaser_capabilities', {
            cache: 'no-store',
            signal: ctrl ? ctrl.signal : undefined
        });
        if (!res.ok) return { ok: false, localExport: false, ffmpeg: false, busy: false };
        const data = await res.json();
        return {
            ok: Boolean(data && data.ok),
            localExport: Boolean(data && data.localExport),
            ffmpeg: Boolean(data && data.ffmpeg),
            busy: Boolean(data && data.busy)
        };
    } catch {
        return { ok: false, localExport: false, ffmpeg: false, busy: false };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

function triggerFileDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    if (filename) a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        try { a.remove(); } catch {}
    }, 1000);
}

export function startLocalProExport({ cleanFeed = false, onProgress, onDone, onError } = {}) {
    let cancelled = false;
    let pollTimer = null;

    const cancel = () => {
        cancelled = true;
        if (pollTimer) {
            clearTimeout(pollTimer);
            pollTimer = null;
        }
    };

    (async () => {
        try {
            const startRes = await fetch('/__export_teaser_mp4', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cleanFeed: Boolean(cleanFeed) })
            });
            const startData = await startRes.json().catch(() => ({}));
            if (!startRes.ok || !startData.ok || !startData.jobId) {
                throw new Error(startData.error || `Erreur serveur (${startRes.status})`);
            }

            const jobId = startData.jobId;
            const poll = async () => {
                if (cancelled) return;
                try {
                    const stRes = await fetch(`/__export_teaser_status?id=${encodeURIComponent(jobId)}`, {
                        cache: 'no-store'
                    });
                    const st = await stRes.json().catch(() => ({}));
                    if (!stRes.ok) {
                        throw new Error(st.error || `Statut export indisponible (${stRes.status})`);
                    }
                    if (cancelled) return;

                    if (typeof onProgress === 'function') {
                        onProgress({
                            frame: Number(st.frame || 0),
                            total: Number(st.total || 0),
                            pct: Number(st.pct || 0)
                        });
                    }

                    if (st.status === 'done') {
                        if (st.downloadUrl) {
                            const filename = st.downloadUrl.split('/').pop() || (cleanFeed
                                ? 'bounce_it_teaser_1080p60_clean.mp4'
                                : 'bounce_it_teaser_1080p60.mp4');
                            triggerFileDownload(st.downloadUrl, filename);
                        }
                        if (typeof onDone === 'function') onDone(st);
                        return;
                    }

                    if (st.status === 'error') {
                        throw new Error(st.error || 'Erreur export FFmpeg');
                    }

                    pollTimer = setTimeout(poll, 500);
                } catch (err) {
                    if (!cancelled && typeof onError === 'function') {
                        onError(err?.message || 'Erreur export FFmpeg');
                    }
                }
            };

            pollTimer = setTimeout(poll, 450);
        } catch (err) {
            if (!cancelled && typeof onError === 'function') {
                onError(err?.message || 'Impossible de lancer l\'export FFmpeg');
            }
        }
    })();

    return { cancel };
}

export function pickBestRecorderMime() {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
        return { mimeType: '', ext: 'webm' };
    }
    const candidates = [
        'video/mp4;codecs=avc1.640028',
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm'
    ];
    for (const mimeType of candidates) {
        try {
            if (MediaRecorder.isTypeSupported(mimeType)) {
                return {
                    mimeType,
                    ext: mimeType.startsWith('video/mp4') ? 'mp4' : 'webm'
                };
            }
        } catch {}
    }
    return { mimeType: '', ext: 'webm' };
}

export async function startBrowserQuickExport({
    cleanFeed = false,
    frameEl,
    getRenderer,
    setResolutionOverride,
    restartTeaserForExport,
    onStatus,
    onDone,
    onError
} = {}) {
    if (typeof MediaRecorder === 'undefined') {
        if (typeof onError === 'function') {
            onError('MediaRecorder non supporté par ce navigateur. Utilisez l\'Export Pro local FFmpeg.');
        }
        return null;
    }

    let stream = null;
    let recorder = null;
    let finished = false;
    const chunks = [];

    const cleanupStream = () => {
        if (stream) {
            try { stream.getTracks().forEach(t => t.stop()); } catch {}
            stream = null;
        }
        if (typeof setResolutionOverride === 'function') {
            setResolutionOverride(null);
        }
    };

    try {
        if (cleanFeed) {
            const renderer = typeof getRenderer === 'function' ? getRenderer() : null;
            if (!renderer || !renderer.domElement || typeof renderer.domElement.captureStream !== 'function') {
                throw new Error('Capture WebGL indisponible dans ce navigateur.');
            }
            if (typeof setResolutionOverride === 'function') {
                setResolutionOverride(1920, 1080, 1);
            }
            stream = renderer.domElement.captureStream(60);
        } else {
            if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
                throw new Error('Capture onglet non supportée par ce navigateur. Activez Clean Feed ou utilisez l\'Export Pro FFmpeg.');
            }
            try {
                stream = await navigator.mediaDevices.getDisplayMedia({
                    video: { frameRate: 60, width: 1920, height: 1080 },
                    audio: false,
                    preferCurrentTab: true
                });
            } catch (err) {
                if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
                    throw new Error('Capture annulée — activez Clean Feed (WebGL direct) ou utilisez l\'Export Pro FFmpeg.');
                }
                throw err;
            }
            const [videoTrack] = stream.getVideoTracks();
            if (
                videoTrack &&
                frameEl &&
                typeof window !== 'undefined' &&
                window.CropTarget &&
                typeof window.CropTarget.fromElement === 'function' &&
                typeof videoTrack.cropTo === 'function'
            ) {
                try {
                    const target = await window.CropTarget.fromElement(frameEl);
                    await videoTrack.cropTo(target);
                } catch {}
            }
        }

        const { mimeType, ext } = pickBestRecorderMime();
        const opts = mimeType
            ? { mimeType, videoBitsPerSecond: 16_000_000 }
            : { videoBitsPerSecond: 16_000_000 };

        recorder = new MediaRecorder(stream, opts);
        recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        const finalizeStop = () => {
            if (finished) return;
            finished = true;
            if (recorder && recorder.state !== 'inactive') {
                try { recorder.stop(); } catch {}
            } else {
                cleanupStream();
            }
        };

        recorder.onstop = () => {
            cleanupStream();
            const blobType = mimeType || (ext === 'mp4' ? 'video/mp4' : 'video/webm');
            const blob = new Blob(chunks, { type: blobType });
            const filename = `bounce_it_teaser_1080p60${cleanFeed ? '_clean' : ''}.${ext}`;
            const url = URL.createObjectURL(blob);
            triggerFileDownload(url, filename);
            setTimeout(() => {
                try { URL.revokeObjectURL(url); } catch {}
            }, 15000);
            if (typeof onDone === 'function') {
                onDone({ filename, bytes: blob.size, ext });
            }
        };

        const [track] = stream.getVideoTracks();
        if (track) {
            track.onended = () => finalizeStop();
        }

        recorder.start(250);
        if (typeof onStatus === 'function') {
            onStatus(cleanFeed
                ? 'Enregistrement Clean Feed 1080p60 en cours…'
                : 'Enregistrement cadre 16:9 + Overlays en cours…');
        }

        if (typeof restartTeaserForExport === 'function') {
            restartTeaserForExport({ onEnded: finalizeStop });
        }

        return {
            cancel: () => {
                finished = true;
                cleanupStream();
                if (recorder && recorder.state !== 'inactive') {
                    try { recorder.onstop = null; recorder.stop(); } catch {}
                }
            }
        };
    } catch (err) {
        cleanupStream();
        if (typeof onError === 'function') {
            onError(err?.message || 'Erreur lors de la capture navigateur.');
        }
        return null;
    }
}
