/**
 * Notifications du jeu : messages, succès et montées de niveau passent tous par ici.
 * Une seule à l'écran, en bas à gauche, les suivantes attendent. On la chasse en la balayant (souris, doigt,
 * trackpad), avec × ou la touche X quand la souris est capturée. Une fois partie, elle n'est pas conservée.
 */
const COLORS = { success: '#34d399', error: '#fb7185', warning: '#fbbf24', info: '#8b9cff', achievement: '#fbbf24', level: '#fbbf24' };
const MINOR = /nouvelles? qu[êe]tes?|nouveau message|message priv[ée]|sortie en ville|pause chill|monitoring studio|copi[ée]e? dans/i;
const EMOJI = /^\s*((?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[✦★♪])\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*/u;
const SWIPE = 56, MAX_QUEUE = 8;
const _n = { queue: [], current: null, zone: null };
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function zone() {
    if (_n.zone && _n.zone.isConnected) return _n.zone;
    let z = document.getElementById('toast-zone');
    if (!z) { z = document.createElement('div'); z.id = 'toast-zone'; }
    document.body.appendChild(z); // dernier enfant de body : visible même si le chargeur ou un panneau est masqué
    z.className = ''; z.removeAttribute('style');
    return (_n.zone = z);
}

/** Se place au-dessus de ce qui occupe déjà le coin : jauges de la chambre, guide, joystick tactile, barre du PC. */
function place() {
    const z = zone(), H = window.innerHeight; let bottom = 16;
    for (const id of ['fps-vitals-hud', 'onboarding-guide-card', 'city-touch-joy', 'joystick-ui', 'taskbar-bottom', '.city-controls-hint']) {
        const el = id[0] === '.' ? document.querySelector(id) : document.getElementById(id); if (!el) continue;
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        if (r.width < 8 || r.height < 8 || s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.05) continue;
        if (r.left > 340 || r.right < 16 || r.top < H * 0.35 || r.top > H) continue;
        bottom = Math.max(bottom, H - r.top + 10);
    }
    z.style.setProperty('--notif-bottom', `${Math.round(Math.min(bottom, H * 0.6))}px`);
}

/** « NOUVELLES QUÊTES » -> « Nouvelles quêtes » ; sigles courts, montants et noms avec chiffres gardés. */
function calmCase(t) {
    return t.split('\n').map((l) => { const L = l.match(/\p{L}/gu) || [], U = l.match(/\p{Lu}/gu) || []; if (L.length < 12 || U.length / L.length < 0.6) return l; const s = l.replace(/[\p{L}'’]+/gu, (w) => (w.length <= 3 && /^(REP|HQ|DJ|MC|IA|EP|MP|WAV|SSL|NRJ|VIP|BO)$/.test(w) ? w : w.toLowerCase())); return s.replace(/\p{L}/u, (c) => c.toUpperCase()); }).join('\n');
}

export function notify(o) {
    if (window.isBooting) return;
    let text = String(o.msg ?? '').replace(/@@+/g, '@').trim(), icon = o.icon || '';
    if (!o.html && !icon) { const m = text.match(EMOJI); if (m) { icon = m[1]; text = text.slice(m[0].length); } }
    if (!o.html) text = calmCase(text);
    if (!text && !o.title) return;
    const type = o.type || 'info', minor = o.minor ?? (!o.title && !o.html && (type === 'discreet' || (type === 'info' && !o.onClick && (MINOR.test(text) || text.length < 46))));
    const key = `${type}|${o.title || ''}|${text}`, item = { ...o, type, text, icon, minor, key, count: 1, rank: o.title || type === 'error' ? 2 : (minor ? 0 : 1), at: performance.now() };
    const same = _n.current && _n.current.item.key === key ? _n.current.item : _n.queue.find((q) => q.key === key);
    if (same) { same.count++; if (_n.current && _n.current.item === same) _n.current.repeat(); return; }
    const i = _n.queue.findIndex((q) => q.rank < item.rank); if (i < 0) _n.queue.push(item); else _n.queue.splice(i, 0, item);
    while (_n.queue.length > MAX_QUEUE) { const k = _n.queue.map((q) => q.rank).lastIndexOf(0); _n.queue.splice(k < 0 ? _n.queue.length - 1 : k, 1); }
    // un message mineur déjà affiché laisse sa place à un message important
    if (_n.current && _n.current.item.rank === 0 && item.rank > 0) _n.current.close(0); else if (_n.current) _n.current.badge(); else next();
}

/** Rien pendant le teaser, le chargement ou l'écran de connexion : les messages attendent. */
function hidden() {
    if (window._teaserActive) return true;
    return ['studio-loader', 'login-screen'].some((id) => { const el = document.getElementById(id); return el && getComputedStyle(el).display !== 'none' && Number(getComputedStyle(el).opacity) > 0.05; });
}

function next() {
    if (hidden()) { clearTimeout(_n.wait); _n.wait = setTimeout(() => { if (!_n.current) next(); }, 700); return; }
    const now = performance.now(); _n.queue = _n.queue.filter((q) => q.rank > 0 || now - q.at < 45000);
    const item = _n.queue.shift(); if (item) show(item);
}

function show(item) {
    if (typeof playUIAudio === 'function') playUIAudio('toast', item.minor ? 0.35 : 0.7);
    place();
    const el = document.createElement('div'); el.className = `notif${item.minor ? ' is-minor' : ''}`; el.style.setProperty('--notif-color', COLORS[item.type] || COLORS.info);
    el.setAttribute('role', item.type === 'error' ? 'alert' : 'status');
    if (item.icon) { const s = document.createElement('span'); s.className = 'notif-icon'; s.setAttribute('aria-hidden', 'true'); s.textContent = item.icon; el.append(s); }
    const body = document.createElement('div'); body.className = 'notif-body';
    if (item.title) { const t = document.createElement('strong'); t.textContent = item.title; body.append(t); }
    const p = document.createElement('div'); p.className = 'notif-text'; if (item.html) p.innerHTML = item.text; else p.textContent = item.text; body.append(p); el.append(body);
    const more = document.createElement('span'); more.className = 'notif-more'; const x = document.createElement('button'); x.type = 'button'; x.className = 'notif-close'; x.setAttribute('aria-label', 'Fermer la notification'); x.textContent = '×'; el.append(more, x);
    if (item.onClick) el.classList.add('is-link');
    zone().append(el);

    const life = item.minor ? 3000 : Math.min(9000, Math.max(4200, 1600 + (item.text.length + (item.title || '').length) * 55)) + (item.title ? 1200 : 0);
    let timer = 0, left = life, start = 0, done = false, sx = 0, sy = 0, dx = 0, drag = false, wheel = 0, wheelT = 0;
    const run = () => { clearTimeout(timer); start = performance.now(); timer = setTimeout(() => close(0), left); }, hold = () => { clearTimeout(timer); left = Math.max(1200, left - (performance.now() - start)); };
    const close = (dir) => {
        if (done) return; done = true; clearTimeout(timer); el.style.pointerEvents = 'none';
        el.style.transition = calm() ? 'opacity .12s' : 'transform .22s cubic-bezier(.3,0,.8,.4), opacity .2s'; el.style.opacity = '0'; if (!calm()) el.style.transform = `translateX(${dir ? dir * 420 : -24}px)`;
        setTimeout(() => { el.remove(); _n.current = null; next(); }, 210);
    };

    const badge = () => { const n = _n.queue.length, k = item.count > 1 ? `×${item.count}` : ''; more.textContent = [k, n ? `+${n}` : ''].filter(Boolean).join(' '); more.title = n ? `${n} en attente` : ''; };
    _n.current = { item, close, badge, repeat: () => { left = life; run(); badge(); el.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], 180); } };

    el.addEventListener('pointerenter', hold); el.addEventListener('pointerleave', () => { if (!drag && !done) run(); });
    el.addEventListener('pointerdown', (e) => { if (e.target === x) return; e.stopPropagation(); drag = true; sx = e.clientX; sy = e.clientY; dx = 0; hold(); try { el.setPointerCapture(e.pointerId); } catch (_) {} el.style.transition = 'none'; el.style.animation = 'none'; });
    el.addEventListener('pointermove', (e) => { if (!drag) return; e.stopPropagation(); dx = e.clientX - sx; el.style.transform = `translateX(${dx}px)`; el.style.opacity = String(Math.max(0.15, 1 - Math.abs(dx) / 260)); });
    const up = (e) => {
        if (!drag) return; drag = false; e.stopPropagation(); if (Math.abs(dx) > SWIPE) return close(Math.sign(dx));
        if (Math.abs(dx) < 6 && Math.abs(e.clientY - sy) < 10 && e.type === 'pointerup' && item.onClick) { item.onClick(); return close(0); }
        el.style.transition = 'transform .2s, opacity .2s'; el.style.transform = ''; el.style.opacity = ''; run();
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { // balayage à deux doigts sur un trackpad
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; e.preventDefault(); e.stopPropagation(); wheel -= e.deltaX; el.style.transition = 'none'; el.style.transform = `translateX(${wheel}px)`; el.style.opacity = String(Math.max(0.15, 1 - Math.abs(wheel) / 260));
        if (Math.abs(wheel) > SWIPE) return close(Math.sign(wheel)); clearTimeout(wheelT); wheelT = setTimeout(() => { wheel = 0; if (!done) { el.style.transition = 'transform .2s, opacity .2s'; el.style.transform = ''; el.style.opacity = ''; } }, 160);
    }, { passive: false });
    x.addEventListener('click', (e) => { e.stopPropagation(); close(0); });
    badge(); run();
}

export function dismissNotification() { if (!_n.current) return false; _n.current.close(-1); return true; }

window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'x' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || !_n.current) return;
    const t = e.target, piano = document.getElementById('standalone-pianoroll');
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || document.body.classList.contains('os-active') || (piano && !piano.classList.contains('hidden'))) return; // X est aussi une note du clavier de piano
    dismissNotification();
});
window.addEventListener('resize', () => { if (_n.current) place(); });
Object.assign(globalThis, { notify, dismissNotification });
