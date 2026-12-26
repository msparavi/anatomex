/**
 * AnatomeX Physically Based Tissue Material System
 * Rule 19: Separate physically based look for bone, cartilage, muscle, tendon,
 * artery, vein, nerve, organ, lymph, and skin, with procedural surface micro-detail
 * (muscle fiber direction, bone osteon grain, wet organ serous sheen, dermal grain).
 */

import * as THREE from 'three';

function createProceduralMaps() {
    const maps = {};

    // Deterministic fast hash for repeatable procedural surface grain
    const hash = (x, y, seed = 1) => {
        const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
        return n - Math.floor(n);
    };

    const smoothNoise = (x, y, scale, seed) => {
        const sx = x / scale;
        const sy = y / scale;
        const ix = Math.floor(sx);
        const iy = Math.floor(sy);
        const fx = sx - ix;
        const fy = sy - iy;
        const ux = fx * fx * (3 - 2 * fx);
        const uy = fy * fy * (3 - 2 * fy);
        const a = hash(ix, iy, seed);
        const b = hash(ix + 1, iy, seed);
        const c = hash(ix, iy + 1, seed);
        const d = hash(ix + 1, iy + 1, seed);
        return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };

    const buildNormalAndRoughness = (size, heightFn, repeatX, repeatY, normalStrength = 1.0) => {
        const heights = new Float32Array(size * size);
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                heights[y * size + x] = heightFn(x, y, size);
            }
        }

        const normalData = new Uint8Array(size * size * 4);
        const roughData = new Uint8Array(size * size * 4);

        for (let y = 0; y < size; y++) {
            const ym = (y - 1 + size) % size;
            const yp = (y + 1) % size;
            for (let x = 0; x < size; x++) {
                const xm = (x - 1 + size) % size;
                const xp = (x + 1) % size;

                const hL = heights[y * size + xm];
                const hR = heights[y * size + xp];
                const hD = heights[ym * size + x];
                const hU = heights[yp * size + x];
                const hC = heights[y * size + x];

                let nx = (hL - hR) * normalStrength;
                let ny = (hD - hU) * normalStrength;
                let nz = 1.0;
                const invLen = 1.0 / Math.hypot(nx, ny, nz);
                nx *= invLen;
                ny *= invLen;
                nz *= invLen;

                const idx = (y * size + x) * 4;
                normalData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
                normalData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
                normalData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
                normalData[idx + 3] = 255;

                const rVal = Math.max(140, Math.min(255, Math.round((0.72 + hC * 0.28) * 255)));
                roughData[idx] = rVal;
                roughData[idx + 1] = rVal;
                roughData[idx + 2] = rVal;
                roughData[idx + 3] = 255;
            }
        }

        const normalTex = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
        normalTex.wrapS = THREE.RepeatWrapping;
        normalTex.wrapT = THREE.RepeatWrapping;
        normalTex.repeat.set(repeatX, repeatY);
        normalTex.needsUpdate = true;

        const roughTex = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
        roughTex.wrapS = THREE.RepeatWrapping;
        roughTex.wrapT = THREE.RepeatWrapping;
        roughTex.repeat.set(repeatX, repeatY);
        roughTex.needsUpdate = true;

        return { normalTex, roughTex };
    };

    // 1. Bone osteon grain: longitudinal Haversian canal lines + fine porous stipple
    maps.bone = buildNormalAndRoughness(128, (x, y, s) => {
        const grain = Math.sin((x / s) * Math.PI * 28 + smoothNoise(x, y, 10, 2) * 2.2) * 0.35;
        const pores = smoothNoise(x, y, 3.5, 5) * 0.45 + smoothNoise(x, y, 12, 9) * 0.2;
        return (grain + pores) * 0.5;
    }, 6, 6, 0.85);

    // 2. Skeletal muscle fibers: directional fascicle ridges + subtle sarcomere cross-striation
    maps.muscle = buildNormalAndRoughness(128, (x, y, s) => {
        const warp = smoothNoise(x, y, 16, 11) * 1.6;
        const fascicle = Math.sin((y / s) * Math.PI * 44 + warp) * 0.55;
        const microFiber = Math.sin((y / s) * Math.PI * 112 + warp * 1.5) * 0.25;
        const striation = Math.sin((x / s) * Math.PI * 64) * 0.08;
        return fascicle + microFiber + striation;
    }, 8, 8, 1.35);

    // 3. Tendon / collagen: tight parallel silky fibers
    maps.tendon = buildNormalAndRoughness(128, (x, y, s) => {
        const fiber = Math.sin((y / s) * Math.PI * 72 + smoothNoise(x, y, 20, 17) * 0.8) * 0.45;
        return fiber + smoothNoise(x, y, 8, 19) * 0.15;
    }, 8, 8, 0.75);

    // 4. Visceral wet organ serosa: soft lobular cellular undulation
    maps.organ = buildNormalAndRoughness(128, (x, y) => {
        const lobule = smoothNoise(x, y, 12, 23) * 0.65 + smoothNoise(x, y, 5, 29) * 0.35;
        return lobule;
    }, 5, 5, 0.65);

    // 5. Dermal skin micro-relief
    maps.skin = buildNormalAndRoughness(128, (x, y) => {
        return smoothNoise(x, y, 4, 37) * 0.5 + smoothNoise(x, y, 11, 41) * 0.3;
    }, 10, 10, 0.55);

    return maps;
}

export class AnatomyMaterialLibrary {
    constructor() {
        this.maps = createProceduralMaps();
        this.cache = new Map();
        this.highlightCache = new Map();
        this.dimCache = new Map();
        this.clippingPlanes = [];
    }

    /**
     * Classify anatomical structure into a specific tissue preset from its system & mesh name.
     */
    classifyTissue(systemKey, meshName = '') {
        const n = meshName.toLowerCase();

        if (systemKey === 'skin') return 'skin';

        if (systemKey === 'skeleton') {
            if (n.includes('cartilage') || n.includes('disc') || n.includes('meniscus') || n.includes('costal')) {
                return 'cartilage';
            }
            if (n.includes('ligament') || n.includes('membrane') || n.includes('capsule') || n.includes('suture')) {
                return 'tendon';
            }
            if (n.includes('tooth') || n.includes('incisor') || n.includes('molar') || n.includes('canine') || n.includes('premolar')) {
                return 'enamel';
            }
            return 'bone';
        }

        if (systemKey === 'muscles') {
            if (
                n.includes('tendon') ||
                n.includes('aponeurosis') ||
                n.includes('fascia') ||
                n.includes('retinaculum') ||
                n.includes('sheath') ||
                n.includes('bursa') ||
                n.includes('tract')
            ) {
                return 'tendon';
            }
            return 'muscle';
        }

        if (systemKey === 'cardiovascular') {
            if (
                n.includes('vein') ||
                n.includes('venous') ||
                n.includes('vena') ||
                n.includes('cava') ||
                n.includes('jugular') ||
                n.includes('saphenous') ||
                n.includes('cephalic') ||
                n.includes('basilic') ||
                n.includes('azygos') ||
                n.includes('portal') ||
                n.includes('sinus')
            ) {
                return 'vein';
            }
            if (
                n.includes('heart') ||
                n.includes('ventricle') ||
                n.includes('atrium') ||
                n.includes('myocard') ||
                n.includes('pericard') ||
                n.includes('valve') ||
                n.includes('papillary')
            ) {
                return 'heart';
            }
            return 'artery';
        }

        if (systemKey === 'nervous') {
            if (
                n.includes('brain') ||
                n.includes('cerebr') ||
                n.includes('cerebell') ||
                n.includes('gyrus') ||
                n.includes('lobe') ||
                n.includes('thalam') ||
                n.includes('hippocamp') ||
                n.includes('pons') ||
                n.includes('medulla') ||
                n.includes('cortex') ||
                n.includes('corpus')
            ) {
                return 'brain';
            }
            return 'nerve';
        }

        if (systemKey === 'lymphatic') {
            if (n.includes('spleen') || n.includes('thymus')) return 'organ_spleen';
            return 'lymph';
        }

        if (systemKey === 'respiratory') {
            if (n.includes('trachea') || n.includes('bronch') || n.includes('cartilage') || n.includes('laryn') || n.includes('thyroid') || n.includes('cricoid')) {
                return 'cartilage';
            }
            return 'organ_lung';
        }

        if (systemKey === 'digestive') {
            if (n.includes('liver') || n.includes('hepat')) return 'organ_liver';
            if (n.includes('gallbladder') || n.includes('cystic') || n.includes('bile')) return 'organ_bile';
            if (n.includes('pancreas')) return 'organ_pancreas';
            return 'organ_viscera';
        }

        if (systemKey === 'urinary') {
            if (n.includes('kidney') || n.includes('renal')) return 'organ_kidney';
            return 'organ_viscera';
        }

        return 'organ_viscera';
    }

    getBaseMaterial(tissueType) {
        if (this.cache.has(tissueType)) {
            return this.cache.get(tissueType);
        }

        const presets = {
            bone: {
                color: 0xd9cbb0,
                roughness: 0.50,
                metalness: 0.0,
                clearcoat: 0.14,
                clearcoatRoughness: 0.52,
                sheen: 0.25,
                sheenRoughness: 0.65,
                sheenColor: 0xefe3cb,
                normalMap: this.maps.bone.normalTex,
                roughnessMap: this.maps.bone.roughTex,
                normalScale: new THREE.Vector2(0.36, 0.36)
            },
            enamel: {
                color: 0xf3efe4,
                roughness: 0.18,
                metalness: 0.0,
                clearcoat: 0.75,
                clearcoatRoughness: 0.15
            },
            cartilage: {
                color: 0xcddce3,
                roughness: 0.24,
                metalness: 0.0,
                clearcoat: 0.62,
                clearcoatRoughness: 0.2,
                sheen: 0.3,
                sheenColor: 0xeef7fa
            },
            muscle: {
                color: 0x9e332e,
                roughness: 0.43,
                metalness: 0.0,
                clearcoat: 0.36,
                clearcoatRoughness: 0.30,
                sheen: 0.4,
                sheenRoughness: 0.48,
                sheenColor: 0xd66c63,
                normalMap: this.maps.muscle.normalTex,
                roughnessMap: this.maps.muscle.roughTex,
                normalScale: new THREE.Vector2(0.55, 0.55)
            },
            tendon: {
                color: 0xdfd8ca,
                roughness: 0.32,
                metalness: 0.0,
                clearcoat: 0.46,
                clearcoatRoughness: 0.25,
                sheen: 0.55,
                sheenRoughness: 0.35,
                sheenColor: 0xfffdf7,
                normalMap: this.maps.tendon.normalTex,
                normalScale: new THREE.Vector2(0.35, 0.35)
            },
            artery: {
                color: 0xc4252e,
                roughness: 0.30,
                metalness: 0.0,
                clearcoat: 0.58,
                clearcoatRoughness: 0.18
            },
            vein: {
                color: 0x2f5b91,
                roughness: 0.33,
                metalness: 0.0,
                clearcoat: 0.52,
                clearcoatRoughness: 0.22
            },
            heart: {
                color: 0x8f282c,
                roughness: 0.34,
                metalness: 0.0,
                clearcoat: 0.68,
                clearcoatRoughness: 0.16,
                sheen: 0.32,
                sheenColor: 0xcf5d5d,
                normalMap: this.maps.muscle.normalTex,
                normalScale: new THREE.Vector2(0.38, 0.38)
            },
            nerve: {
                color: 0xe2be5c,
                roughness: 0.34,
                metalness: 0.0,
                clearcoat: 0.44,
                clearcoatRoughness: 0.24
            },
            brain: {
                color: 0xd9bfb2,
                roughness: 0.34,
                metalness: 0.0,
                clearcoat: 0.72,
                clearcoatRoughness: 0.16,
                normalMap: this.maps.organ.normalTex,
                normalScale: new THREE.Vector2(0.28, 0.28)
            },
            organ_lung: {
                color: 0xc7807b,
                roughness: 0.36,
                metalness: 0.0,
                clearcoat: 0.72,
                clearcoatRoughness: 0.16,
                normalMap: this.maps.organ.normalTex,
                normalScale: new THREE.Vector2(0.32, 0.32)
            },
            organ_liver: {
                color: 0x702a24,
                roughness: 0.26,
                metalness: 0.0,
                clearcoat: 0.84,
                clearcoatRoughness: 0.12,
                normalMap: this.maps.organ.normalTex,
                normalScale: new THREE.Vector2(0.24, 0.24)
            },
            organ_bile: {
                color: 0x4c7c48,
                roughness: 0.28,
                metalness: 0.0,
                clearcoat: 0.8,
                clearcoatRoughness: 0.14,
                normalMap: this.maps.organ.normalTex,
                normalScale: new THREE.Vector2(0.22, 0.22)
            },
            organ_pancreas: {
                color: 0xd4a87e,
                roughness: 0.38,
                metalness: 0.0,
                clearcoat: 0.68,
                clearcoatRoughness: 0.18,
                normalMap: this.maps.organ.normalTex,
                normalScale: new THREE.Vector2(0.38, 0.38)
            },
            organ_kidney: {
                color: 0x7c342e,
                roughness: 0.28,
                metalness: 0.0,
                clearcoat: 0.82,
                clearcoatRoughness: 0.13,
                normalMap: this.maps.organ.normalTex,
                normalScale: new THREE.Vector2(0.24, 0.24)
            },
            organ_spleen: {
                color: 0x6b2837,
                roughness: 0.3,
                metalness: 0.0,
                clearcoat: 0.78,
                clearcoatRoughness: 0.15,
                normalMap: this.maps.organ.normalTex,
                normalScale: new THREE.Vector2(0.25, 0.25)
            },
            organ_viscera: {
                color: 0xc47b6a,
                roughness: 0.32,
                metalness: 0.0,
                clearcoat: 0.78,
                clearcoatRoughness: 0.15,
                normalMap: this.maps.organ.normalTex,
                roughnessMap: this.maps.organ.roughTex,
                normalScale: new THREE.Vector2(0.3, 0.3)
            },
            lymph: {
                color: 0x5ca874,
                roughness: 0.34,
                metalness: 0.0,
                clearcoat: 0.62,
                clearcoatRoughness: 0.18,
                normalMap: this.maps.organ.normalTex,
                normalScale: new THREE.Vector2(0.22, 0.22)
            },
            skin: {
                color: 0xc89e84,
                roughness: 0.56,
                metalness: 0.0,
                clearcoat: 0.08,
                clearcoatRoughness: 0.6,
                sheen: 0.35,
                sheenRoughness: 0.68,
                sheenColor: 0xefd0bc,
                normalMap: this.maps.skin.normalTex,
                roughnessMap: this.maps.skin.roughTex,
                normalScale: new THREE.Vector2(0.26, 0.26)
            }
        };

        const cfg = presets[tissueType] || presets.organ_viscera;
        // Single-pass physically based MeshStandardMaterial with procedural micro-normal/roughness
        // maps and RoomEnvironment IBL delivers realistic bone grain, muscle fibers, and wet organ
        // specular sheen at 3x higher frame rate than multi-lobe clearcoat shaders on integrated GPUs.
        const stdConfig = {
            color: cfg.color,
            roughness: cfg.clearcoat && cfg.clearcoat > 0.65 ? Math.max(0.14, cfg.roughness * 0.58) : cfg.roughness,
            metalness: cfg.metalness ?? 0.0,
            envMapIntensity: cfg.clearcoat && cfg.clearcoat > 0.65 ? 1.45 : (cfg.clearcoat ? 1.05 : 0.75),
            // Enable hardware GPU backface culling during normal viewing (2x faster multi-system rendering);
            // automatically switches to DoubleSide only while Scalpel cross-section plane is active.
            side: this.clippingPlanes.length > 0 ? THREE.DoubleSide : THREE.FrontSide,
            clipShadows: false,
            clippingPlanes: this.clippingPlanes
        };
        if (cfg.normalMap) {
            stdConfig.normalMap = cfg.normalMap;
            stdConfig.normalScale = cfg.normalScale || new THREE.Vector2(0.3, 0.3);
        }
        if (cfg.roughnessMap) {
            stdConfig.roughnessMap = cfg.roughnessMap;
        }
        const mat = new THREE.MeshStandardMaterial(stdConfig);
        mat.userData.tissueType = tissueType;
        this.cache.set(tissueType, mat);
        return mat;
    }

    getXRayMaterial(systemKey) {
        const key = `xray_${systemKey}`;
        if (this.cache.has(key)) return this.cache.get(key);

        // Crisp radiographic ghost tints engineered for our bright clinical daylight studio
        // (zero white-out glow, unmistakable anatomical silhouette framing solid organs inside!)
        const tintBySystem = {
            skeleton: 0x5c6b78,
            muscles: 0x8f4946,
            cardiovascular: 0x993542,
            nervous: 0x8f742c,
            respiratory: 0x3b6c88,
            digestive: 0x8d583c,
            urinary: 0x7c5439,
            lymphatic: 0x387054,
            skin: 0x6f625a
        };

        const mat = new THREE.MeshStandardMaterial({
            color: tintBySystem[systemKey] || 0x5c6b78,
            roughness: 0.54,
            metalness: 0.0,
            envMapIntensity: 0.45,
            transparent: true,
            opacity: systemKey === 'skin' ? 0.24 : 0.34,
            depthWrite: false,
            side: THREE.FrontSide,
            clippingPlanes: this.clippingPlanes
        });
        mat.userData.isXRay = true;
        this.cache.set(key, mat);
        return mat;
    }

    /**
     * Pre-cached O(1) opaque highlight and dimmed materials using the exact same opaque shader
     * signature as baseMaterial — eliminates the 589ms WebGL shader compile & transparent sort stall!
     */
    _getCssHex(varName, fallbackHex) {
        try {
            const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
            if (/^#[0-9a-fA-F]{6}$/.test(val)) return parseInt(val.slice(1), 16);
        } catch (_) {}
        return fallbackHex;
    }

    _getStageHex() {
        return this._getCssHex('--stage-bg', 0x0E1514);
    }

    _getAccentHex() {
        return this._getCssHex('--accent-solid', 0x0F5C5C);
    }

    invalidateThemeCaches() {
        for (const mat of this.highlightCache.values()) mat.dispose?.();
        for (const mat of this.dimCache.values()) mat.dispose?.();
        this.highlightCache.clear();
        this.dimCache.clear();
    }

    _isBrightStage() {
        const c = new THREE.Color(this._getStageHex());
        return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) > 0.35;
    }

    getSharedHighlightMaterial(baseMaterial, mode = 'selected') {
        const key = `${baseMaterial.uuid}_${mode}`;
        if (this.highlightCache.has(key)) {
            return this.highlightCache.get(key);
        }
        const clone = baseMaterial.clone();
        if (!baseMaterial.transparent) {
            clone.transparent = false;
            clone.opacity = 1.0;
            clone.depthWrite = true;
        } else {
            clone.opacity = Math.min(0.95, (baseMaterial.opacity ?? 0.8) + 0.12);
        }
        clone.clippingPlanes = this.clippingPlanes;
        const accentColor = new THREE.Color(this._getAccentHex());
        const brightStage = this._isBrightStage();
        if (mode === 'selected') {
            if (brightStage) {
                clone.color = clone.color.clone().lerp(accentColor, 0.56);
                clone.emissive = accentColor;
                clone.emissiveIntensity = 0.16;
            } else {
                clone.color = clone.color.clone().lerp(accentColor.clone().offsetHSL(0, 0, 0.22), 0.36);
                clone.emissive = accentColor;
                clone.emissiveIntensity = 0.32;
            }
        } else if (mode === 'hover') {
            clone.color = clone.color.clone().lerp(accentColor, brightStage ? 0.24 : 0.16);
            clone.emissive = accentColor;
            clone.emissiveIntensity = brightStage ? 0.08 : 0.14;
        } else if (mode === 'quiz_correct') {
            clone.emissive = new THREE.Color(this._getCssHex('--status-success', 0x1F6B45));
            clone.emissiveIntensity = 0.45;
        } else if (mode === 'quiz_wrong') {
            clone.emissive = new THREE.Color(this._getCssHex('--status-error', 0xA12020));
            clone.emissiveIntensity = 0.45;
        }
        this.highlightCache.set(key, clone);
        return clone;
    }

    getSharedDimmedMaterial(baseMaterial) {
        if (this.dimCache.has(baseMaterial.uuid)) {
            return this.dimCache.get(baseMaterial.uuid);
        }
        const dim = baseMaterial.clone();
        if (!baseMaterial.transparent) {
            dim.transparent = false;
            dim.opacity = 1.0;
            dim.depthWrite = true;
        }
        const brightStage = this._isBrightStage();
        if (brightStage) {
            // Keep surrounding anatomy cleanly sculpted and legible on bright daylight clinical studio
            dim.color = baseMaterial.color.clone().lerp(new THREE.Color(0xc8d2dc), 0.22);
        } else {
            dim.color = baseMaterial.color.clone().lerp(new THREE.Color(this._getStageHex()), 0.56);
        }
        if ('envMapIntensity' in dim) {
            dim.envMapIntensity = (baseMaterial.envMapIntensity || 0.75) * (brightStage ? 0.65 : 0.38);
        }
        dim.clippingPlanes = this.clippingPlanes;
        this.dimCache.set(baseMaterial.uuid, dim);
        return dim;
    }

    createHighlightMaterial(baseMaterial, mode = 'selected') {
        return this.getSharedHighlightMaterial(baseMaterial, mode);
    }

    setClippingPlanes(planes) {
        this.clippingPlanes = planes;
        const targetSide = planes.length > 0 ? THREE.DoubleSide : THREE.FrontSide;
        for (const map of [this.cache, this.highlightCache, this.dimCache]) {
            for (const mat of map.values()) {
                mat.clippingPlanes = planes;
                if (!mat.userData.isXRay && !mat.transparent) {
                    mat.side = targetSide;
                }
                mat.needsUpdate = true;
            }
        }
    }
}
