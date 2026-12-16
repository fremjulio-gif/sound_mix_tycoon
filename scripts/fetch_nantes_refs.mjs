import fs from 'fs';
import path from 'path';

const ROOT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const REF_DIR = path.join(ROOT_DIR, 'raw_data', 'nantes_refs');
const RAW_DIR = path.join(ROOT_DIR, 'raw_data', 'nantes');
fs.mkdirSync(REF_DIR, { recursive: true });
fs.mkdirSync(RAW_DIR, { recursive: true });

const UA = 'BounceItGameNantesRealism/1.0 (https://github.com/fremjulio-gif/sound_mix_tycoon; educational-dev)';

const CHECKPOINT_QUERIES = [
    { id: '01_place_royale', label: 'Place Royale & Fontaine', q: 'Nantes fontaine Place Royale' },
    { id: '02_graslin_pommeraye', label: 'Théâtre Graslin & Passage Pommeraye', q: 'Théâtre Graslin Nantes' },
    { id: '02b_pommeraye', label: 'Passage Pommeraye', q: 'Passage Pommeraye Nantes' },
    { id: '03_cours_50_otages', label: 'Cours des 50-Otages', q: 'Cours des 50 Otages Nantes tramway' },
    { id: '04_bouffay', label: 'Quartier du Bouffay', q: 'Quartier du Bouffay Nantes' },
    { id: '05_cathedrale', label: 'Cathédrale Saint-Pierre-et-Saint-Paul', q: 'Cathédrale Saint-Pierre-et-Saint-Paul de Nantes facade' },
    { id: '06_chateau_ducs', label: 'Château des Ducs de Bretagne', q: 'Château des ducs de Bretagne Nantes' },
    { id: '07_quai_fosse_feydeau', label: 'Quai de la Fosse & Île Feydeau', q: 'Île Feydeau Nantes' },
    { id: '08_ile_nantes_machines', label: 'Machines de l\'Île & Nefs', q: 'Machines de l\'île Nantes Grand Éléphant' },
    { id: '09_tour_bretagne', label: 'Tour Bretagne', q: 'Tour de Bretagne Nantes' },
    { id: '10_jardin_plantes', label: 'Jardin des Plantes & Brique/50s', q: 'Jardin des plantes de Nantes' }
];

function stripHtml(s) {
    return String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

async function fetchJson(url, opts = {}) {
    const res = await fetch(url, {
        headers: { 'User-Agent': UA, ...(opts.headers || {}) },
        signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.json();
}

async function downloadBinary(url, destPath) {
    const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(25000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buf);
    return buf.length;
}

async function fetchCommonsRef(item) {
    const api = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(item.q + ' filetype:bitmap')}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=640&format=json&origin=*`;
    const data = await fetchJson(api);
    const pages = Object.values(data?.query?.pages || {});
    // Pick best valid photo (jpeg/png, width >= 640, permissive CC/PD license)
    let picked = null;
    for (const p of pages) {
        const ii = p.imageinfo?.[0];
        if (!ii) continue;
        const mime = String(ii.mime || '');
        if (!mime.includes('jpeg') && !mime.includes('png')) continue;
        const meta = ii.extmetadata || {};
        const lic = stripHtml(meta.LicenseShortName?.value || meta.License?.value || 'Unknown');
        if (/fair use|non-free|copyrighted/i.test(lic)) continue;
        picked = {
            id: item.id,
            label: item.label,
            title: p.title,
            descriptionUrl: ii.descriptionurl,
            thumbUrl: ii.thumburl || ii.url,
            author: stripHtml(meta.Artist?.value || 'Wikimedia Commons contributor'),
            license: lic,
            mime
        };
        break;
    }
    if (!picked) return { id: item.id, label: item.label, status: 'not_found' };

    const ext = picked.mime.includes('png') ? '.png' : '.jpg';
    const localFile = path.join(REF_DIR, `${item.id}${ext}`);
    try {
        const bytes = await downloadBinary(picked.thumbUrl, localFile);
        return { ...picked, status: 'ok', localFile: path.relative(ROOT_DIR, localFile), bytes };
    } catch (e) {
        return { ...picked, status: 'download_error', error: e.message };
    }
}

async function fetchIgnBdOrtho() {
    const outPath = path.join(RAW_DIR, 'ign_ortho_roofs.png');
    const url = 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ORTHOIMAGERY.ORTHOPHOTOS&STYLES=&CRS=EPSG:2154&BBOX=353850,6687700,356650,6690500&WIDTH=512&HEIGHT=512&FORMAT=image/png';
    try {
        const bytes = await downloadBinary(url, outPath);
        return { source: 'IGN BD ORTHO (data.geopf.fr)', license: 'Licence Ouverte Etalab 2.0', status: 'ok', localFile: path.relative(ROOT_DIR, outPath), bytes };
    } catch (e) {
        return { source: 'IGN BD ORTHO (data.geopf.fr)', license: 'Licence Ouverte Etalab 2.0', status: 'error', error: e.message };
    }
}

async function fetchNmTreeSpecies() {
    const outPath = path.join(RAW_DIR, 'nm_trees_species.json');
    const bboxFilter = encodeURIComponent('in_bbox(geo_point_2d, 47.200, -1.576, 47.227, -1.535)');
    const url = `https://data.nantesmetropole.fr/api/explore/v2.1/catalog/datasets/244400404_patrimoine-arbore-nantes-metropole/exports/json?select=geo_point_2d,lib_hauteur_totale,lib_genre,lib_espece,diametre_estime_couronne&where=${bboxFilter}&limit=5000`;
    try {
        const rows = await fetchJson(url);
        fs.writeFileSync(outPath, JSON.stringify(rows));
        return { source: 'Nantes Métropole Open Data (patrimoine-arbore)', license: 'Licence Ouverte-LO', status: 'ok', count: rows.length, localFile: path.relative(ROOT_DIR, outPath) };
    } catch (e) {
        return { source: 'Nantes Métropole Open Data (patrimoine-arbore)', license: 'Licence Ouverte-LO', status: 'error', error: e.message };
    }
}

async function main() {
    console.log('=== Fetching Legal Visual References for Nantes ===');
    const commons = [];
    for (const item of CHECKPOINT_QUERIES) {
        try {
            const res = await fetchCommonsRef(item);
            commons.push(res);
            console.log(`[COMMONS] ${item.id}: ${res.status} (${res.license || '-'})`);
        } catch (e) {
            commons.push({ id: item.id, label: item.label, status: 'error', error: e.message });
            console.warn(`[COMMONS] ${item.id}: ERROR ${e.message}`);
        }
        await new Promise(r => setTimeout(r, 250));
    }

    const [bdOrtho, treeSpecies] = await Promise.all([fetchIgnBdOrtho(), fetchNmTreeSpecies()]);
    console.log('[IGN BD ORTHO]', bdOrtho);
    console.log('[NM TREES SPECIES]', treeSpecies);

    const manifest = { fetchedAt: new Date().toISOString(), commons, bdOrtho, treeSpecies };
    fs.writeFileSync(path.join(REF_DIR, 'references_manifest.json'), JSON.stringify(manifest, null, 2));
}

main().catch(err => {
    console.error('REF FETCH ERROR:', err);
    process.exit(1);
});
