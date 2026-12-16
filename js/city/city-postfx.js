import { THREE } from '../core/libs.js';

/**
 * Nantes Open-World AAA Lighting & Post-Processing Pipeline (Priority A).
 * - Desktop 3-cascade CSM directional sun/moon shadows synchronized to sky solar arc
 * - Ground Truth Ambient Occlusion (GTAOPass) with transparent/sky isolation
 * - Half-float HDR EffectComposer + night/golden-hour UnrealBloomPass + OutputPass (ACES)
 * - Automatic WebGL / low-tier graceful fallback to standard forward renderer + dirLight
 */

const _postState = {
    initialized: false,
    active: false,
    fallback: false,
    renderer: null,
    scene: null,
    camera: null,
    csmParent: null,
    csm: null,
    composer: null,
    gtaoPass: null,
    bloomPass: null,
    renderPass: null,
    outputPass: null,
    renderTarget: null,
    csmMats: new WeakSet(),
    width: 0,
    height: 0,
    pixelRatio: 1,
    sunDir: new THREE.Vector3(0.45, 0.72, 0.35),
    lightDir: new THREE.Vector3(-0.45, -0.72, -0.35),
    tmpSize: new THREE.Vector2(),
    tmpCol: new THREE.Color(),
    wasDirVisible: true
};

function isLowTierHardware(renderer) {
    try {
        const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
        const maxTex = renderer?.capabilities?.maxTextureSize || 4096;
        return isCoarse || maxTex < 2048 || !renderer?.capabilities?.isWebGL2;
    } catch (_) {
        return false;
    }
}

export async function initCityPostFx(renderer, scene, camera, cityRoot = null) {
    if (_postState.initialized || !renderer || !scene || !camera) return _postState;
    _postState.initialized = true;
    _postState.renderer = renderer;
    _postState.scene = scene;
    _postState.camera = camera;
    _postState.csmParent = cityRoot || scene;

    if (isLowTierHardware(renderer)) {
        _postState.fallback = true;
        return _postState;
    }

    try {
        const [
            { CSM },
            { EffectComposer },
            { RenderPass },
            { GTAOPass },
            { UnrealBloomPass },
            { OutputPass }
        ] = await Promise.all([
            import('three/addons/csm/CSM.js'),
            import('three/addons/postprocessing/EffectComposer.js'),
            import('three/addons/postprocessing/RenderPass.js'),
            import('three/addons/postprocessing/GTAOPass.js'),
            import('three/addons/postprocessing/UnrealBloomPass.js'),
            import('three/addons/postprocessing/OutputPass.js')
        ]);

        renderer.getSize(_postState.tmpSize);
        const w = Math.max(256, Math.round(_postState.tmpSize.x || window.innerWidth || 1280));
        const h = Math.max(256, Math.round(_postState.tmpSize.y || window.innerHeight || 800));
        const pr = Math.min(renderer.getPixelRatio() || 1, 2);
        _postState.width = w;
        _postState.height = h;
        _postState.pixelRatio = pr;

        const csm = new CSM({
            maxFar: 260,
            cascades: 3,
            mode: 'practical',
            parent: _postState.csmParent,
            shadowMapSize: 2048,
            lightDirection: _postState.lightDir.clone(),
            lightIntensity: 1.9,
            lightNear: 1,
            lightFar: 900,
            lightMargin: 120,
            shadowBias: -0.00025,
            camera
        });
        csm.fade = true;
        for (let i = 0; i < csm.lights.length; i++) {
            const l = csm.lights[i];
            l.shadow.normalBias = 0.032;
            l.shadow.bias = i === 0 ? -0.00022 : -0.00038;
            l.shadow.radius = 2.0;
        }
        _postState.csm = csm;

        // Upgrade every existing city material in csmParent so cascades cover terrain + already streamed meshes
        _postState.csmParent.traverse((obj) => {
            if (obj.isMesh && obj.material) {
                setupMaterialForCsm(obj.material);
            }
        });

        // HDR floating-point render target preserves specular & emissive peaks for Bloom + ACES OutputPass
        const rt = new THREE.WebGLRenderTarget(Math.round(w * pr), Math.round(h * pr), {
            type: THREE.HalfFloatType,
            samples: 0
        });
        _postState.renderTarget = rt;

        const composer = new EffectComposer(renderer, rt);
        composer.setPixelRatio(pr);
        composer.setSize(w, h);

        const renderPass = new RenderPass(scene, camera);
        composer.addPass(renderPass);

        let gtaoPass = null;
        try {
            gtaoPass = new GTAOPass(scene, camera, w, h);
            gtaoPass.output = GTAOPass.OUTPUT.Default;
            gtaoPass.blendIntensity = 0.56;
            gtaoPass.updateGtaoMaterial({
                radius: 0.85,
                distanceExponent: 1.45,
                thickness: 1.25,
                scale: 1.0,
                samples: 12,
                distanceFallOff: 1.0
            });
            gtaoPass.updatePdMaterial({
                lumaPhi: 10,
                depthPhi: 2,
                normalPhi: 3,
                radius: 4,
                rings: 2,
                samples: 8
            });
            // Keep sky dome, alpha clouds, lamp halos, rain streaks, and water plane out of G-buffer AO occlusion
            gtaoPass.overrideVisibility = function () {
                const cache = this._visibilityCache;
                this.scene.traverse((obj) => {
                    cache.set(obj, obj.visible);
                    if (!obj.visible) return;
                    if (obj === window.skyDomeMesh || obj.isPoints || obj.isLine) {
                        obj.visible = false;
                    } else if (obj.isMesh && obj.material) {
                        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
                        if (mat && ((mat.transparent && !mat.alphaTest) || obj.name === 'NantesWaterSurface')) {
                            obj.visible = false;
                        }
                    }
                });
            };
            composer.addPass(gtaoPass);
        } catch (gtaoErr) {
            console.warn('city-postfx: GTAOPass unavailable, skipping AO pass:', gtaoErr?.message || gtaoErr);
            gtaoPass = null;
        }

        const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.0, 0.55, 0.88);
        composer.addPass(bloomPass);

        const outputPass = new OutputPass();
        composer.addPass(outputPass);

        _postState.renderPass = renderPass;
        _postState.gtaoPass = gtaoPass;
        _postState.bloomPass = bloomPass;
        _postState.outputPass = outputPass;
        _postState.composer = composer;

        setCityPostFxActive(_postState.active);
    } catch (err) {
        console.warn('city-postfx: Falling back to standard WebGLRenderer:', err?.message || err);
        _postState.fallback = true;
    }

    return _postState;
}

export function setupMaterialForCsm(material) {
    if (!material || _postState.fallback || !_postState.csm) return;
    if (Array.isArray(material)) {
        for (let i = 0; i < material.length; i++) setupMaterialForCsm(material[i]);
        return;
    }
    if (_postState.csmMats.has(material)) return;
    if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial && !material.isMeshLambertMaterial) return;
    if (material.transparent && !material.alphaTest) return;

    _postState.csmMats.add(material);
    const prevCompile = (typeof material.onBeforeCompile === 'function') ? material.onBeforeCompile : null;
    _postState.csm.setupMaterial(material);
    if (prevCompile) {
        const csmCompile = material.onBeforeCompile;
        material.onBeforeCompile = function (shader, renderer) {
            csmCompile.call(this, shader, renderer);
            prevCompile.call(this, shader, renderer);
        };
    }
    material.needsUpdate = true;
}

export function setCityPostFxActive(active) {
    _postState.active = Boolean(active);
    if (_postState.csm) {
        for (let i = 0; i < _postState.csm.lights.length; i++) {
            _postState.csm.lights[i].visible = _postState.active;
        }
        if (globalThis.dirLight) {
            if (_postState.active) {
                globalThis.dirLight.visible = false;
            } else {
                globalThis.dirLight.visible = true;
            }
        }
    }
}

export function resizeCityPostFx(width, height, pixelRatio = 1) {
    if (_postState.fallback || !_postState.composer) return;
    const w = Math.max(256, Math.round(width));
    const h = Math.max(256, Math.round(height));
    const pr = Math.min(pixelRatio || 1, 2);
    if (w === _postState.width && h === _postState.height && pr === _postState.pixelRatio) return;

    _postState.width = w;
    _postState.height = h;
    _postState.pixelRatio = pr;
    _postState.composer.setPixelRatio(pr);
    _postState.composer.setSize(w, h);
    if (_postState.gtaoPass && _postState.camera) {
        _postState.gtaoPass.depthRenderMaterial.uniforms.cameraNear.value = _postState.camera.near;
        _postState.gtaoPass.depthRenderMaterial.uniforms.cameraFar.value = _postState.camera.far;
    }
    if (_postState.csm) {
        _postState.csm.updateFrustums();
    }
}

export function updateCityLightingAndPostFx(weatherState, scene, camera) {
    if (!weatherState) return;
    const hr = Number.isFinite(weatherState.hour) ? weatherState.hour : 10.0;
    const rain = Math.max(0, Math.min(1, Number(weatherState.rain) || 0));
    const isNight = Boolean(weatherState.isNight);
    const isGolden = Boolean(weatherState.isGolden);

    // Physical Atlantic-coast Nantes solar arc (East at 6h -> South/SSE noon -> WNW sunset -> Moonlight arc)
    let elevRad;
    let azimRad;
    if (isNight) {
        elevRad = 0.56;
        azimRad = -2.35;
    } else {
        const dayFrac = Math.max(0, Math.min(1, (hr - 6.0) / 14.5));
        elevRad = 0.16 + Math.sin(dayFrac * Math.PI) * 0.92;
        azimRad = (1.0 - dayFrac) * Math.PI * 0.92 - Math.PI * 0.42;
    }

    const cosE = Math.cos(elevRad);
    _postState.sunDir.set(
        Math.sin(azimRad) * cosE,
        Math.sin(elevRad),
        Math.cos(azimRad) * cosE
    ).normalize();
    _postState.lightDir.copy(_postState.sunDir).negate();

    // Synchronize GLSL skydome solar glow & rain storm clouds
    if (window.exteriorSkyUniforms) {
        const u = window.exteriorSkyUniforms;
        u.uSunPos.value.copy(_postState.sunDir);
        u.uStorm.value = rain * 0.85;
        if (rain > 0.05) {
            u.uZenithColor.value.lerp(_postState.tmpCol.set('#3c4b5c'), rain * 0.65);
            u.uHorizonColor.value.lerp(_postState.tmpCol.set('#7a8796'), rain * 0.65);
        }
    }

    if (scene && scene.fog) {
        if (rain > 0.05) {
            scene.fog.color.lerp(_postState.tmpCol.set(isNight ? '#151b28' : '#737f8c'), rain * 0.68);
            scene.fog.density = (isNight ? 0.0024 : 0.0017) + rain * 0.0014;
        } else {
            if (isGolden) scene.fog.color.lerp(_postState.tmpCol.set('#d4a790'), 0.25);
            scene.fog.density = isNight ? 0.0021 : (isGolden ? 0.00155 : 0.00130);
        }
    }

    // Directional intensities calibrated for ACESFilmicToneMapping + rich shadow contrast
    const rainSunAtten = 1.0 - 0.60 * rain;
    const targetSunInt = (isNight ? 0.48 : (isGolden ? 1.75 : 2.35)) * rainSunAtten;
    const sunHex = isNight ? '#96b4ff' : (isGolden ? '#ffaa64' : '#fff1d8');

    if (globalThis.hemiLight) {
        const baseHemi = isNight ? 0.64 : (isGolden ? 0.88 : 0.96);
        globalThis.hemiLight.intensity = baseHemi + rain * (isNight ? 0.12 : 0.22);
        globalThis.hemiLight.color.set(isNight ? '#758fc9' : (isGolden ? '#b0bde0' : '#9ec5f8'));
        globalThis.hemiLight.groundColor.set(isNight ? '#3f291c' : (isGolden ? '#66432b' : '#6d6154'));
        if (rain > 0.1) {
            globalThis.hemiLight.color.lerp(_postState.tmpCol.set(isNight ? '#4f5d75' : '#b7c4d1'), rain * 0.55);
        }
    }

    if (_postState.csm && !_postState.fallback && _postState.active) {
        _postState.csm.lightDirection.copy(_postState.lightDir);
        if (globalThis.dirLight) globalThis.dirLight.visible = false;
        const nLights = _postState.csm.lights.length;
        for (let i = 0; i < nLights; i++) {
            const l = _postState.csm.lights[i];
            l.visible = true;
            l.color.set(sunHex);
            if (rain > 0.1) l.color.lerp(_postState.tmpCol.set('#c4cfdc'), rain * 0.45);
            l.intensity = targetSunInt;
        }
        if (camera) _postState.csm.update();
    } else if (globalThis.dirLight) {
        globalThis.dirLight.visible = true;
        globalThis.dirLight.position.copy(_postState.sunDir).multiplyScalar(280);
        globalThis.dirLight.color.set(sunHex);
        globalThis.dirLight.intensity = targetSunInt;
    }

    if (_postState.bloomPass) {
        if (isNight) {
            _postState.bloomPass.strength = 0.36 + rain * 0.06;
            _postState.bloomPass.threshold = 0.82;
            _postState.bloomPass.radius = 0.62;
        } else if (isGolden) {
            _postState.bloomPass.strength = 0.14 * (1 - 0.5 * rain);
            _postState.bloomPass.threshold = 0.90;
            _postState.bloomPass.radius = 0.48;
        } else {
            _postState.bloomPass.strength = 0.0;
            _postState.bloomPass.threshold = 1.0;
        }
    }

    if (_postState.gtaoPass) {
        _postState.gtaoPass.blendIntensity = isNight ? 0.45 : (0.62 - rain * 0.12);
    }
}

export function renderCityFrame(renderer, scene, camera) {
    if (!renderer || !scene || !camera) return;
    if (_postState.fallback || !_postState.composer || !_postState.active) {
        renderer.render(scene, camera);
        return;
    }

    renderer.getSize(_postState.tmpSize);
    const pr = Math.min(renderer.getPixelRatio() || 1, 2);
    if (_postState.tmpSize.x !== _postState.width || _postState.tmpSize.y !== _postState.height || pr !== _postState.pixelRatio) {
        resizeCityPostFx(_postState.tmpSize.x, _postState.tmpSize.y, pr);
    }

    if (_postState.renderPass) {
        _postState.renderPass.scene = scene;
        _postState.renderPass.camera = camera;
    }
    if (_postState.gtaoPass) {
        _postState.gtaoPass.scene = scene;
        _postState.gtaoPass.camera = camera;
    }
    if (_postState.csm) {
        _postState.csm.update();
    }

    try {
        _postState.composer.render();
    } catch (err) {
        console.warn('city-postfx: Composer render failed, switching to fallback:', err?.message || err);
        _postState.fallback = true;
        setCityPostFxActive(false);
        renderer.render(scene, camera);
    }
}

export function disposeCityPostFx() {
    setCityPostFxActive(false);
    try {
        if (_postState.csm) {
            _postState.csm.remove();
            _postState.csm.dispose();
        }
        if (_postState.composer) {
            _postState.composer.dispose();
        }
        if (_postState.renderTarget) {
            _postState.renderTarget.dispose();
        }
    } catch (_) {}
    _postState.csm = null;
    _postState.composer = null;
    _postState.gtaoPass = null;
    _postState.bloomPass = null;
    _postState.initialized = false;
}
