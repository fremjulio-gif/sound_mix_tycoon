/**
 * Sur les puces Apple, chaque programme graphique de plus dans l'image coûte cher au-delà d'environ 90.
 * Ces deux aides font partager un même programme à des matériaux voisins.
 */
import { THREE } from '../core/libs.js';

let _white = null, _depth = null;

/** Texture blanche d'un pixel : un matériau sans image prend ainsi la même configuration qu'un matériau texturé. */
export function whiteMap() {
    if (!_white) { _white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); _white.colorSpace = THREE.SRGBColorSpace; _white.needsUpdate = true; }
    return _white;
}

/** Ombre portée d'un objet opaque texturé. Three y recopierait la texture du matériau, ce qui créerait un programme de plus : on l'ignore. */
export function plainDepth() {
    if (!_depth) { _depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); Object.defineProperty(_depth, 'map', { get: () => null, set: () => {} }); }
    return _depth;
}
