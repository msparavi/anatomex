/**
 * AnatomeX Museum 3D WebGL Exhibit Viewer
 * Section E (Rules 20-27) & Section F (Rules 28-30) & Section G (Rule 32):
 * - Exact 3D bounding-box FOV framing fitting the WHOLE tapped part inside the free area
 *   not covered by any side panel, toolbar, top bar, or phone sheet (Rule 20).
 * - Saves pre-tap camera view and smoothly flies back on Close (Rule 21).
 * - Never resizes canvas; zero heavy work during 700 ms cubic-bezier camera flight (Rule 22).
 * - Pre-cached opaque highlight & dark-stage-blended dimmed materials (O(1) pointer swaps, zero shader stalls).
 * - Respects prefers-reduced-motion and syncs 3D stage/gizmo colors live from tokens.css (Rule 11 & 27).
 * - Soft 360 ms cross-fade from light (low) preview GLB to detailed (medium) GLB (Rule 32).
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AnatomyMaterialLibrary } from './materials.js?v=20261226r19';
import { IS_LOCAL_HOST, isSlowMode, isFailMode, maybeSlowDelay } from './api.js?v=20261226r11';

const ASSET_BUILD = '20261226r21';

function evalCubicBezier(x1, y1, x2, y2, t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;

    let u = t;
    for (let i = 0; i < 6; i++) {
        const x = ((ax * u + bx) * u + cx) * u - t;
        if (Math.abs(x) < 1e-5) break;
        const dx = (3 * ax * u + 2 * bx) * u + cx;
        if (Math.abs(dx) < 1e-6) break;
        u -= x / dx;
    }
    u = Math.max(0, Math.min(1, u));
    return ((ay * u + by) * u + cy) * u;
}

function readCssHexColor(varName, fallbackHex) {
    try {
        const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
            return parseInt(val.slice(1), 16);
        }
    } catch (_) {}
    return fallbackHex;
}

function computeAnatomicalUVs(geometry) {
    if (geometry.attributes.uv) return;
    const pos = geometry.attributes.position;
    if (!pos) return;

    geometry.computeBoundingBox();
    const bb = geometry.boundingBox;
    const sx = Math.max(0.001, bb.max.x - bb.min.x);
    const sy = Math.max(0.001, bb.max.y - bb.min.y);
    const sz = Math.max(0.001, bb.max.z - bb.min.z);

    let axisV = 'y';
    let axisU = 'x';
    if (sx >= sy && sx >= sz) {
        axisV = 'x';
        axisU = sy >= sz ? 'y' : 'z';
    } else if (sz >= sx && sz >= sy) {
        axisV = 'z';
        axisU = sx >= sy ? 'x' : 'y';
    }

    const count = pos.count;
    const uvs = new Float32Array(count * 2);
    const scaleMeters = 14.0;
    for (let i = 0; i < count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const uCoord = axisU === 'x' ? px : (axisU === 'y' ? py : pz);
        const vCoord = axisV === 'x' ? px : (axisV === 'y' ? py : pz);
        uvs[i * 2] = uCoord * scaleMeters;
        uvs[i * 2 + 1] = vCoord * scaleMeters;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export function formatReadableMeshName(meshName) {
    let s = String(meshName || '').trim();
    s = s.replace(/\.\d{3}$/, '');
    if (!s || s === 'x' || s.startsWith('?')) return 'Minor vascular branch';
    if (s === 'x__R' || s === '?x.r') return 'Minor vascular branch (Right)';
    if (s === 'x__L' || s === '?x.l') return 'Minor vascular branch (Left)';
    if (s.endsWith('__R') || s.endsWith('.r')) {
        const base = s.endsWith('__R') ? s.slice(0, -3) : s.slice(0, -2);
        return `${base.replace(/_/g, ' ').trim()} (Right)`;
    }
    if (s.endsWith('__L') || s.endsWith('.l')) {
        const base = s.endsWith('__L') ? s.slice(0, -3) : s.slice(0, -2);
        return `${base.replace(/_/g, ' ').trim()} (Left)`;
    }
    return s.replace(/_/g, ' ').trim();
}

export class AnatomyViewer {
    constructor({ canvas, onProgress, onSelect, onHover, onQuizPick }) {
        this.canvas = canvas;
        this.stageEl = canvas.parentElement;
        this.onProgress = onProgress || (() => {});
        this.onSelect = onSelect || (() => {});
        this.onHover = onHover || (() => {});
        this.onQuizPick = onQuizPick || null;

        this.quality = 'medium';
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.currentModelConfig = null;
        this.currentModelId = 'human_body';

        this.materials = new AnatomyMaterialLibrary();
        this.systemGroups = new Map();
        this.systemStates = new Map();
        this.meshRegistry = new Map();
        this.pickableMeshes = [];
        this.pickableSolidEntries = [];
        this.pickableXRayEntries = [];
        this._hoverLastAt = 0;
        this._hoverPendingEvent = null;
        this._hoverRafId = 0;

        this.selectedMeshKey = null;
        this.hoveredMeshKey = null;
        this.isolatedLayer = null;
        this._preIsolateVisibility = null;
        this._preTapView = null;
        this.isUserInteracting = false;

        this.quizActive = false;
        this.explodeAmount = 0;
        this.explodeRegion = 'all';
        this.depthStopIndex = 3; // 0: Skin, 1: Muscles, 2: Organs, 3: Bones

        this.scalpelState = { enabled: false, axis: 'y', offset: 0.0, inverted: false };
        this.scalpelPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.0);
        this.activeClippingPlanes = [];

        this.bodyBounds = new THREE.Box3(
            new THREE.Vector3(-0.45, 0.0, -0.22),
            new THREE.Vector3(0.45, 1.78, 0.22)
        );
        this.boundsInitialized = false;

        // Free-space stage insets (strictly inside #viewer-stage coordinates!)
        this.insets = { top: 16, bottom: 92, left: 16, right: 16 };
        this._currentOffset = { x: 0, y: 0 };
        this._targetOffset = { x: 0, y: 0 };
        this._offsetTween = null;

        this._cameraFlight = null;
        this._crossFades = [];
        this._raycaster = new THREE.Raycaster();
        this._pointer = new THREE.Vector2();
        this._pointerDownPos = { x: 0, y: 0 };
        this._traceEnabled = IS_LOCAL_HOST && new URLSearchParams(window.location.search).get('trace') === '1';
        this._activeTrace = null;
        this._loadEpoch = 0;

        this._initEngine();
        this._initLoaders();
        this._initEvents();
        this._startLoop();
    }

    _initEngine() {
        const stageHex = readCssHexColor('--stage-bg', 0x0E1514);
        this.renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            antialias: true,
            powerPreference: 'high-performance',
            alpha: false
        });
        this.renderer.setClearColor(stageHex, 1);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.08;
        this.renderer.shadowMap.enabled = false;
        this.renderer.localClippingEnabled = true;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(stageHex);

        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const roomEnv = new RoomEnvironment();
        this.envRT = pmrem.fromScene(roomEnv, 0.04);
        this.scene.environment = this.envRT.texture;
        if ('environmentIntensity' in this.scene) {
            this.scene.environmentIntensity = 0.36;
        }
        roomEnv.dispose();
        pmrem.dispose();

        this.camera = new THREE.PerspectiveCamera(36, 1, 0.005, 30);
        this.camera.position.set(0, 1.02, 2.55);

        this.controls = new OrbitControls(this.camera, this.canvas);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.09;
        this.controls.screenSpacePanning = true;
        this.controls.zoomToCursor = true;
        this.controls.minDistance = 0.015;
        this.controls.maxDistance = 8.0;
        this.controls.rotateSpeed = 0.85;
        this.controls.zoomSpeed = 1.12;
        this.controls.panSpeed = 0.85;

        this.hemiLight = new THREE.HemisphereLight(0xe6eff5, 0x111920, 0.62);
        this.scene.add(this.hemiLight);

        this.keyLight = new THREE.DirectionalLight(0xfff8f0, 2.15);
        this.keyLight.position.set(2.2, 3.1, 2.7);
        this.scene.add(this.keyLight);

        const fillLight = new THREE.DirectionalLight(0xd8eaf6, 1.08);
        fillLight.position.set(-2.5, 1.3, 2.0);
        this.scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xc8e4fa, 1.24);
        rimLight.position.set(-0.6, 2.5, -2.9);
        this.scene.add(rimLight);

        this.rootGroup = new THREE.Group();
        this.scene.add(this.rootGroup);

        this._createContactShadow();
        this._createScalpelGizmo();
        this.syncStageColorsFromTheme();
        this.resize();
    }

    _buildStudioBackdropTexture(centerHex, edgeHex) {
        const size = 512;
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        const cCenter = new THREE.Color(centerHex);
        const cEdge = new THREE.Color(edgeHex);
        const grad = ctx.createRadialGradient(size * 0.5, size * 0.44, size * 0.06, size * 0.5, size * 0.5, size * 0.72);
        grad.addColorStop(0, `#${cCenter.getHexString()}`);
        grad.addColorStop(1, `#${cEdge.getHexString()}`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    /**
     * Sync 3D stage background (real daylight studio cyclorama texture from tokens.css),
     * lighting balance, contact shadow, and accent gizmo live.
     */
    syncStageColorsFromTheme() {
        const stageHex = readCssHexColor('--stage-bg', 0xE6EEF5);
        const stageCenterHex = readCssHexColor('--stage-bg-center', 0xFAFBFD);
        const accentHex = readCssHexColor('--accent-solid', 0x0F766E);
        const stageColor = new THREE.Color(stageHex);
        const lum = 0.2126 * stageColor.r + 0.7152 * stageColor.g + 0.0722 * stageColor.b;
        const isBrightStage = lum > 0.35;
        const isUltraBrightStage = lum > 0.72;

        this.renderer.setClearColor(stageHex, 1);
        if (this._stageBackdropTex) {
            this._stageBackdropTex.dispose();
            this._stageBackdropTex = null;
        }
        this._stageBackdropTex = this._buildStudioBackdropTexture(stageCenterHex, stageHex);
        this.scene.background = this._stageBackdropTex;
        this.renderer.toneMappingExposure = isUltraBrightStage ? 0.86 : (isBrightStage ? 0.94 : 1.08);
        if (this.hemiLight) {
            this.hemiLight.groundColor.setHex(isUltraBrightStage ? 0x6d7785 : (isBrightStage ? 0x8e8c84 : 0x111920));
            this.hemiLight.intensity = isUltraBrightStage ? 0.46 : (isBrightStage ? 0.56 : 0.62);
        }
        if (this.contactShadowMesh?.material) {
            this.contactShadowMesh.material.opacity = isUltraBrightStage ? 0.20 : (isBrightStage ? 0.24 : 0.90);
        }
        this.materialLib?.invalidateThemeCaches?.();
        if (this.scalpelGizmo) {
            this.scalpelGizmo.children.forEach((child) => {
                if (child.material && child.material.color) {
                    child.material.color.setHex(accentHex);
                }
            });
        }
    }

    _createContactShadow() {
        const size = 256;
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
        grad.addColorStop(0, 'rgba(0, 0, 0, 0.68)');
        grad.addColorStop(0.48, 'rgba(0, 0, 0, 0.28)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const tex = new THREE.CanvasTexture(c);
        const geo = new THREE.PlaneGeometry(1.1, 0.85);
        const mat = new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            depthWrite: false,
            opacity: 0.9
        });
        this.contactShadowMesh = new THREE.Mesh(geo, mat);
        this.contactShadowMesh.rotation.x = -Math.PI / 2;
        this.contactShadowMesh.position.set(0, -0.005, 0);
        this.scene.add(this.contactShadowMesh);
    }

    _createScalpelGizmo() {
        const accentHex = readCssHexColor('--accent-solid', 0x0F5C5C);
        const ringGeo = new THREE.RingGeometry(0.52, 0.534, 64);
        const ringMat = new THREE.MeshBasicMaterial({
            color: accentHex,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
            depthWrite: false
        });
        const fillGeo = new THREE.CircleGeometry(0.52, 64);
        const fillMat = new THREE.MeshBasicMaterial({
            color: accentHex,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.07,
            depthWrite: false
        });
        this.scalpelGizmo = new THREE.Group();
        this.scalpelGizmo.add(new THREE.Mesh(ringGeo, ringMat));
        this.scalpelGizmo.add(new THREE.Mesh(fillGeo, fillMat));
        this.scalpelGizmo.visible = false;
        this.scene.add(this.scalpelGizmo);
    }

    _initLoaders() {
        this.dracoLoader = new DRACOLoader();
        this.dracoLoader.setDecoderPath('./assets/vendor/three/draco/gltf/');
        this.dracoLoader.preload();

        this.gltfLoader = new GLTFLoader();
        this.gltfLoader.setDRACOLoader(this.dracoLoader);
    }

    _initEvents() {
        window.addEventListener('resize', () => this.resize());

        this.controls.addEventListener('start', () => {
            this.isUserInteracting = true;
        });
        this.controls.addEventListener('end', () => {
            this.isUserInteracting = false;
        });

        // Rule 23: Dragging, pinching, or scrolling interrupts camera flight immediately without any jump
        const cancelFlight = () => {
            if (this._cameraFlight) {
                const f = this._cameraFlight;
                this._cameraFlight = null;
                if (
                    Math.abs(this._targetOffset.x - this._currentOffset.x) > 0.5 ||
                    Math.abs(this._targetOffset.y - this._currentOffset.y) > 0.5
                ) {
                    const rem = Math.max(120, f.duration - (performance.now() - f.startTime));
                    this._startOffsetTween(this._targetOffset.x, this._targetOffset.y, rem);
                }
                if (f.onDone) f.onDone();
            }
        };
        this.canvas.addEventListener('wheel', cancelFlight, { passive: true });
        this.canvas.addEventListener('touchstart', cancelFlight, { passive: true });

        this.canvas.addEventListener('pointerdown', (e) => {
            this._pointerDownPos.x = e.clientX;
            this._pointerDownPos.y = e.clientY;
            cancelFlight();
        });

        this.canvas.addEventListener('pointermove', (e) => {
            if (e.buttons !== 0 || this._cameraFlight || this.isUserInteracting) return;
            this._hoverPendingEvent = e;
            if (!this._hoverRafId) {
                this._hoverRafId = requestAnimationFrame(() => {
                    this._hoverRafId = 0;
                    const ev = this._hoverPendingEvent;
                    if (!ev || this._cameraFlight || this.isUserInteracting) return;
                    const now = performance.now();
                    if (now - this._hoverLastAt < 52) return;
                    this._hoverLastAt = now;
                    this._handleHover(ev);
                });
            }
        });

        this.canvas.addEventListener('pointerleave', () => {
            const prevHover = this.hoveredMeshKey;
            this.hoveredMeshKey = null;
            if (prevHover && prevHover !== this.selectedMeshKey) {
                this._applySingleEntryMaterial(this.meshRegistry.get(prevHover));
            }
            this.canvas.style.cursor = 'grab';
            this.onHover(null);
        });

        this.canvas.addEventListener('pointerup', (e) => {
            if (e.button !== 0) return;
            const moved = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
            if (moved > 6) return;
            this._handleClick(e);
        });
    }

    _startOffsetTween(targetX, targetY, durationMs = 280) {
        if (this.reducedMotion || durationMs <= 20) {
            this._currentOffset.x = targetX;
            this._currentOffset.y = targetY;
            this._offsetTween = null;
            this._applyCameraViewOffset();
            return;
        }
        this._offsetTween = {
            startX: this._currentOffset.x,
            startY: this._currentOffset.y,
            endX: targetX,
            endY: targetY,
            startTime: performance.now(),
            duration: durationMs
        };
    }

    /**
     * Rules 20, 22 & 25: Store exact stage-coordinate free-area insets and shift projection
     * via camera.setViewOffset without EVER resizing #atlas-canvas.
     */
    setFreeSpaceInsets({ top = 16, bottom = 92, left = 16, right = 16 } = {}, { durationMs = 260, syncWithCameraFlight = false, deferTween = false } = {}) {
        const prevBottom = this.insets.bottom;
        this.insets = { top, bottom, left, right };

        // Exact pixel center of free rect [left .. stageW-right] x [top .. stageH-bottom]
        const nextX = (right - left) * 0.5;
        const nextY = (bottom - top) * 0.5;
        this._targetOffset.x = nextX;
        this._targetOffset.y = nextY;

        if (deferTween) {
            // Caller is about to start flyToEntry / flyToPosition on this exact frame!
            return;
        }

        if (syncWithCameraFlight && this._cameraFlight) {
            this._cameraFlight.startOffsetX = this._currentOffset.x;
            this._cameraFlight.startOffsetY = this._currentOffset.y;
            this._cameraFlight.endOffsetX = nextX;
            this._cameraFlight.endOffsetY = nextY;
            this._offsetTween = null;
            return;
        }

        if (this._cameraFlight) {
            this._cameraFlight.endOffsetX = nextX;
            this._cameraFlight.endOffsetY = nextY;
            return;
        }

        this._startOffsetTween(nextX, nextY, durationMs);

        // When a phone bottom sheet resizes with no selected part, pull camera cleanly so model fits above sheet
        if (this._defaultView && !this.selectedMeshKey && Math.abs(bottom - prevBottom) > 36) {
            const stageH = this._stageH || Math.max(200, window.innerHeight - 128);
            const fullFreeH = Math.max(160, stageH - 32);
            const currFreeH = Math.max(140, stageH - top - bottom);
            const scaleDist = Math.min(2.35, Math.max(1.0, (fullFreeH / currFreeH) * 1.03));
            const baseVec = new THREE.Vector3().subVectors(this._defaultView.position, this._defaultView.target);
            const scaledPos = this._defaultView.target.clone().addScaledVector(baseVec, scaleDist);
            this.flyToPosition(scaledPos, this._defaultView.target, 320);
        }
    }

    _applyCameraViewOffset() {
        const w = this._stageW || Math.max(1, this.canvas.clientWidth || window.innerWidth);
        const h = this._stageH || Math.max(1, this.canvas.clientHeight || (window.innerHeight - 64));
        if (Math.abs(this._currentOffset.x) < 0.4 && Math.abs(this._currentOffset.y) < 0.4) {
            this.camera.clearViewOffset();
        } else {
            this.camera.setViewOffset(w, h, this._currentOffset.x, this._currentOffset.y, w, h);
        }
    }

    resize() {
        const parent = this.canvas.parentElement;
        if (!parent) return;
        const w = Math.max(1, Math.min(window.innerWidth, parent.clientWidth || window.innerWidth));
        const h = Math.max(1, parent.clientHeight || (window.innerHeight - 64));
        this._stageW = w;
        this._stageH = h;
        this.camera.aspect = w / h;
        this._applyCameraViewOffset();
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
    }

    _clearCrossFades() {
        for (const cf of this._crossFades) {
            if (cf.oldGroup && cf.oldGroup.parent) {
                cf.oldGroup.parent.remove(cf.oldGroup);
            }
        }
        this._crossFades = [];
    }

    async openModel(modelConfig) {
        const epoch = ++this._loadEpoch;
        this._clearCrossFades();
        this._cameraFlight = null;
        this._preTapView = null;

        this.currentModelConfig = modelConfig;
        this.currentModelId = modelConfig.id;
        this.selectedMeshKey = null;
        this.hoveredMeshKey = null;
        this.isolatedLayer = null;
        this._preIsolateVisibility = null;
        this.explodeAmount = 0;
        this.setScalpel({ enabled: false });
        this.boundsInitialized = false;

        if (this.labelManager) {
            this.labelManager.resetMemory();
        }

        this.meshRegistry.clear();
        this.systemStates.clear();
        for (const grp of this.systemGroups.values()) {
            this.rootGroup.remove(grp);
        }
        this.systemGroups.clear();

        if (isFailMode()) {
            if (isSlowMode()) await maybeSlowDelay(1100);
            this.onProgress({ active: false, error: true });
            throw new Error('Simulated model load failure');
        }

        if (modelConfig.singleGlb) {
            const grp = new THREE.Group();
            grp.name = `model_${modelConfig.singleGlb}`;
            this.rootGroup.add(grp);
            this.systemGroups.set(modelConfig.singleGlb, grp);
            this.systemStates.set(modelConfig.singleGlb, {
                loadedQuality: null,
                loading: false,
                visible: true,
                xray: false
            });

            this.meshLayerStates = new Map();
            this.meshToLayer = null;
            for (const layer of modelConfig.layers) {
                this.meshLayerStates.set(layer.slug, {
                    visible: layer.defaultOn !== false,
                    xray: false
                });
            }
            if (modelConfig.meshGroups && typeof modelConfig.meshGroups === 'object') {
                this.meshToLayer = new Map();
                for (const [layerSlug, meshKeys] of Object.entries(modelConfig.meshGroups)) {
                    if (!Array.isArray(meshKeys)) continue;
                    for (const mk of meshKeys) {
                        this.meshToLayer.set(mk, layerSlug);
                    }
                }
            }

            await this.loadSystem(modelConfig.singleGlb, this.quality, {
                progressive: true,
                preserveGlbMaterials: true,
                epoch
            });
        } else {
            this.meshLayerStates = null;
            this.meshToLayer = null;
            for (const layer of modelConfig.layers) {
                const g = new THREE.Group();
                g.name = `system_${layer.slug}`;
                g.visible = Boolean(layer.defaultOn);
                this.rootGroup.add(g);
                this.systemGroups.set(layer.slug, g);
                this.systemStates.set(layer.slug, {
                    loadedQuality: null,
                    loading: false,
                    visible: Boolean(layer.defaultOn),
                    xray: false
                });
            }

            const defaultLayers = modelConfig.layers.filter((l) => l.defaultOn);
            for (const layer of defaultLayers) {
                if (epoch !== this._loadEpoch) return;
                await this.loadSystem(layer.slug, this.quality, { progressive: true, epoch });
            }
        }
    }

    async loadSystem(systemSlug, requestedQuality = this.quality, { progressive = true, preserveGlbMaterials = false, epoch = this._loadEpoch } = {}) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return;

        state.visible = true;
        const sysGroup = this.systemGroups.get(systemSlug);
        if (sysGroup) sysGroup.visible = true;

        if (state.loadedQuality === requestedQuality) return;

        if (progressive && !state.loadedQuality && requestedQuality !== 'low') {
            await this._fetchAndMountGLB(systemSlug, 'low', {
                isPreview: true,
                preserveGlbMaterials,
                crossFade: false,
                epoch
            });
            if (epoch !== this._loadEpoch) return;
            this._fetchAndMountGLB(systemSlug, requestedQuality, {
                isPreview: false,
                preserveGlbMaterials,
                crossFade: true,
                epoch
            }).catch(() => {});
            return;
        }

        await this._fetchAndMountGLB(systemSlug, requestedQuality, {
            isPreview: false,
            preserveGlbMaterials,
            crossFade: Boolean(state.loadedQuality === 'low'),
            epoch
        });
    }

    async _fetchAndMountGLB(systemSlug, qualityTier, { isPreview = false, preserveGlbMaterials = false, crossFade = false, epoch = this._loadEpoch } = {}) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return;

        state.loading = true;
        const url = `./assets/models/${qualityTier}/${systemSlug}.glb?v=${ASSET_BUILD}`;

        this.onProgress({ active: true, isPreview, isUpgrade: crossFade, percent: 16 });

        try {
            if (isSlowMode()) {
                await maybeSlowDelay(isPreview ? 700 : 950);
                if (epoch !== this._loadEpoch) return;
                this.onProgress({ active: true, isPreview, isUpgrade: crossFade, percent: 54 });
                await maybeSlowDelay(isPreview ? 700 : 950);
                if (epoch !== this._loadEpoch) return;
            }

            const gltf = await new Promise((resolve, reject) => {
                this.gltfLoader.load(
                    url,
                    (res) => resolve(res),
                    (evt) => {
                        const pct = evt.total > 0 ? Math.min(96, Math.round((evt.loaded / evt.total) * 100)) : 68;
                        this.onProgress({ active: true, isPreview, isUpgrade: crossFade, percent: pct });
                    },
                    (err) => reject(err)
                );
            });

            if (epoch !== this._loadEpoch) return;
            this._mountSystemScene(systemSlug, qualityTier, gltf.scene, preserveGlbMaterials, crossFade);
            this.onProgress({ active: false, isPreview, isUpgrade: crossFade, percent: 100 });
        } catch (err) {
            state.loading = false;
            this.onProgress({ active: false, isPreview, isUpgrade: crossFade, error: true });
            throw err;
        }
    }

    _mountSystemScene(systemSlug, qualityTier, loadedRoot, preserveGlbMaterials = false, crossFade = false) {
        const sysGroup = this.systemGroups.get(systemSlug);
        const state = this.systemStates.get(systemSlug);
        if (!sysGroup || !state) return;

        let oldFadeGroup = null;
        const oldFadeMats = [];

        if (crossFade && sysGroup.children.length > 0 && !this.reducedMotion) {
            oldFadeGroup = new THREE.Group();
            oldFadeGroup.visible = sysGroup.visible;
            while (sysGroup.children.length > 0) {
                const oldChild = sysGroup.children[0];
                sysGroup.remove(oldChild);
                if (oldChild.isMesh && oldChild.material) {
                    const fadeOutMat = oldChild.material.clone();
                    const startOp = fadeOutMat.transparent ? (fadeOutMat.opacity ?? 0.8) : 1.0;
                    fadeOutMat.transparent = true;
                    fadeOutMat.opacity = startOp;
                    oldChild.material = fadeOutMat;
                    oldFadeMats.push({ mat: fadeOutMat, startOp });
                }
                oldFadeGroup.add(oldChild);
            }
            this.rootGroup.add(oldFadeGroup);
        } else {
            while (sysGroup.children.length > 0) {
                sysGroup.remove(sysGroup.children[0]);
            }
        }

        for (const [key, entry] of this.meshRegistry.entries()) {
            if (entry.systemSlug === systemSlug) {
                this.meshRegistry.delete(key);
            }
        }

        loadedRoot.updateMatrixWorld(true);
        const meshesToMount = [];
        loadedRoot.traverse((node) => {
            if (node.isMesh && node.geometry) {
                meshesToMount.push(node);
            }
        });

        const sysBounds = new THREE.Box3();
        const newFadeItems = [];

        for (const mesh of meshesToMount) {
            const worldMat = mesh.matrixWorld.clone();
            if (mesh.parent) mesh.parent.remove(mesh);
            worldMat.decompose(mesh.position, mesh.quaternion, mesh.scale);
            mesh.updateMatrixWorld(true);

            computeAnatomicalUVs(mesh.geometry);
            mesh.geometry.computeBoundingBox();
            mesh.geometry.computeBoundingSphere();

            const rawName = (mesh.name || 'Structure').replace(/\.?00[1-9]$/, '');
            const meshKey = rawName;

            let baseMat;
            if (preserveGlbMaterials && mesh.material) {
                baseMat = mesh.material.clone();
                baseMat.clippingPlanes = this.activeClippingPlanes;
                if (baseMat.transparent && (baseMat.opacity ?? 1.0) < 0.83) {
                    baseMat.transparent = true;
                    baseMat.depthWrite = false;
                    baseMat.side = THREE.FrontSide;
                } else {
                    baseMat.transparent = false;
                    baseMat.opacity = 1.0;
                    baseMat.depthWrite = true;
                    baseMat.side = THREE.DoubleSide;
                }
            } else {
                const tissueType = this.materials.classifyTissue(systemSlug, rawName);
                baseMat = this.materials.getBaseMaterial(tissueType);
            }

            const selectedMat = this.materials.getSharedHighlightMaterial(baseMat, 'selected');
            const hoverMat = this.materials.getSharedHighlightMaterial(baseMat, 'hover');
            const dimmedMat = this.materials.getSharedDimmedMaterial(baseMat);

            const layerKey = this._resolveMeshLayerKey(meshKey);
            const meshLayerSt = this.meshLayerStates ? this.meshLayerStates.get(layerKey) : null;
            const isVis = meshLayerSt ? meshLayerSt.visible : state.visible;
            const isXRay = meshLayerSt ? meshLayerSt.xray : state.xray;

            mesh.visible = isVis;
            mesh.material = baseMat;

            const worldBox = new THREE.Box3().setFromObject(mesh);
            sysBounds.union(worldBox);

            const worldSphere = new THREE.Sphere();
            worldBox.getBoundingSphere(worldSphere);
            const restCenter = worldSphere.center.clone();
            const restPosition = mesh.position.clone();
            const restWorldBox = worldBox.clone();
            const defaultLocalAnchor = this._computeRepresentativeLocalAnchor(mesh, meshKey, worldBox);

            const entry = {
                meshKey,
                mesh,
                systemSlug,
                baseMaterial: baseMat,
                selectedMaterial: selectedMat,
                hoverMaterial: hoverMat,
                dimmedMaterial: dimmedMat,
                displayName: this._lookupDisplayName ? this._lookupDisplayName(meshKey, rawName) : formatReadableMeshName(rawName),
                restPosition,
                restCenter,
                restWorldBox,
                defaultLocalAnchor,
                clickedLocalAnchor: null,
                worldRadius: Math.max(0.003, worldSphere.radius),
                restWorldSphere: worldSphere.clone(),
                _tmpSphere: worldSphere.clone(),
                systemVisible: isVis,
                isXRay,
                getWorldCenter: () => {
                    if (this.explodeAmount === 0) return restCenter;
                    return restCenter.clone().add(mesh.position).sub(restPosition);
                },
                getWorldSphere: () => {
                    if (this.explodeAmount === 0) return entry.restWorldSphere;
                    entry._tmpSphere.center.copy(restCenter).add(mesh.position).sub(restPosition);
                    entry._tmpSphere.radius = entry.restWorldSphere.radius;
                    return entry._tmpSphere;
                },
                getSurfaceAnchor: () => {
                    mesh.updateMatrixWorld(true);
                    const localPt = entry.clickedLocalAnchor || entry.defaultLocalAnchor;
                    return localPt.clone().applyMatrix4(mesh.matrixWorld);
                },
                getWorldBox: () => {
                    if (this.explodeAmount === 0) return restWorldBox;
                    const delta = mesh.position.clone().sub(restPosition);
                    return restWorldBox.clone().translate(delta);
                }
            };

            mesh.userData.meshKey = meshKey;
            mesh.userData.systemSlug = systemSlug;

            sysGroup.add(mesh);
            this.meshRegistry.set(meshKey, entry);

            if (oldFadeGroup && isVis) {
                const targetMat = this._resolveEntryMaterial(entry);
                const endOp = targetMat.transparent ? (targetMat.opacity ?? 0.8) : 1.0;
                const fadeInMat = targetMat.clone();
                fadeInMat.transparent = true;
                fadeInMat.opacity = 0.02;
                mesh.material = fadeInMat;
                newFadeItems.push({ entry, fadeInMat, endOp });
            }
        }

        if (!sysBounds.isEmpty()) {
            if (!this.boundsInitialized) {
                this.bodyBounds.copy(sysBounds);
                this.boundsInitialized = true;
                this._frameInitialModel();
            } else {
                this.bodyBounds.union(sysBounds);
            }
            const center = new THREE.Vector3();
            const size = new THREE.Vector3();
            this.bodyBounds.getCenter(center);
            this.bodyBounds.getSize(size);
            const shadowScale = Math.max(0.85, Math.max(size.x, size.z) * 1.45);
            this.contactShadowMesh.scale.set(shadowScale, shadowScale, 1);
            this.contactShadowMesh.position.set(center.x, this.bodyBounds.min.y - size.y * 0.02, center.z);
        }

        state.loadedQuality = qualityTier;
        state.loading = false;
        sysGroup.visible = state.visible;

        if (!oldFadeGroup) {
            this._refreshAllMeshMaterials();
        } else {
            this._crossFades.push({
                oldGroup: oldFadeGroup,
                oldFadeMats,
                newFadeItems,
                startTime: performance.now(),
                duration: 360
            });
        }
        this._rebuildPickableList();

        if (this.explodeAmount > 0) {
            this.setExplode(this.explodeAmount, this.explodeRegion);
        }

        try {
            this.renderer.compile(this.scene, this.camera);
        } catch (_) {}
    }

    setDisplayNameResolver(fn) {
        this._lookupDisplayName = fn;
        for (const entry of this.meshRegistry.values()) {
            entry.displayName = fn(entry.meshKey, entry.meshKey);
        }
    }

    _frameInitialModel() {
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        this.bodyBounds.getCenter(center);
        this.bodyBounds.getSize(size);

        const maxDim = Math.max(size.x, size.y, size.z, 0.5);
        const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
        const stageW = this._stageW || Math.max(1, window.innerWidth);
        const stageH = this._stageH || Math.max(1, window.innerHeight - 64);
        const freeW = Math.max(180, stageW - this.insets.left - this.insets.right);
        const freeH = Math.max(180, stageH - this.insets.top - this.insets.bottom);
        const fracW = freeW / stageW;
        const fracH = freeH / stageH;

        const distV = (size.y * 0.5) / (Math.tan(fovRad * 0.5) * fracH * 0.80) + size.z * 0.5;
        const distH = (size.x * 0.5) / (Math.tan(fovRad * 0.5) * this.camera.aspect * fracW * 0.78) + size.z * 0.5;
        const dist = Math.max(distV, distH, maxDim * 1.15);

        this.controls.minDistance = Math.max(0.01, maxDim * 0.01);
        this.controls.maxDistance = Math.max(8.0, dist * 3.0);

        if (this.currentModelConfig && Array.isArray(this.currentModelConfig.cameraAngle)) {
            const [ax, ay, az] = this.currentModelConfig.cameraAngle;
            const dir = new THREE.Vector3(ax, ay, az).normalize();
            this.controls.target.copy(center);
            this.camera.position.copy(center).addScaledVector(dir, dist * 1.02);
        } else {
            this.controls.target.set(center.x, center.y, center.z);
            this.camera.position.set(center.x, center.y + size.y * 0.02, center.z + dist * 1.02);
        }
        this.controls.update();
        this._defaultView = {
            position: this.camera.position.clone(),
            target: this.controls.target.clone()
        };
        this._defaultZoomDist = this.camera.position.distanceTo(this.controls.target);
        this._lastZoomNotified = -1;
        this._lastZoomPct = -1;
        this._emitZoomState(true);
    }

    _getZoomDistanceBounds() {
        const def = Math.max(0.25, this._defaultZoomDist || 2.5);
        const maxDist = Math.min(this.controls.maxDistance || def * 3.0, def * 2.2);
        const minDist = Math.max(this.controls.minDistance * 1.5, def * 0.14);
        return { def, minDist, maxDist: Math.max(maxDist, minDist * 2) };
    }

    getZoomState() {
        const { def, minDist, maxDist } = this._getZoomDistanceBounds();
        const curDist = Math.max(minDist * 0.5, this.camera.position.distanceTo(this.controls.target));
        const norm = THREE.MathUtils.clamp(
            Math.log(maxDist / curDist) / Math.log(maxDist / minDist),
            0,
            1
        );
        const percent = Math.max(30, Math.min(800, Math.round((def / curDist) * 100)));
        return { norm, percent };
    }

    setZoomNormalized(norm, { animate = false } = {}) {
        const { minDist, maxDist } = this._getZoomDistanceBounds();
        const t = THREE.MathUtils.clamp(norm, 0, 1);
        const targetDist = maxDist * Math.pow(minDist / maxDist, t);
        const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
        if (dir.lengthSq() < 1e-6) dir.set(0, 0.15, 1);
        dir.normalize();
        const destPos = this.controls.target.clone().addScaledVector(dir, targetDist);
        if (animate && !this.reducedMotion) {
            this.flyToPosition(destPos, this.controls.target.clone(), 220);
        } else {
            this._cameraFlight = null;
            this.camera.position.copy(destPos);
            this.controls.update();
            this._emitZoomState(true);
        }
    }

    zoomStep(deltaNorm) {
        const { norm } = this.getZoomState();
        this.setZoomNormalized(norm + deltaNorm, { animate: true });
    }

    _emitZoomState(force = false) {
        if (!this.onZoomChange) return;
        const { norm, percent } = this.getZoomState();
        if (force || Math.abs(norm - (this._lastZoomNotified ?? -1)) > 0.003 || percent !== this._lastZoomPct) {
            this._lastZoomNotified = norm;
            this._lastZoomPct = percent;
            this.onZoomChange(norm, percent);
        }
    }

    resetView() {
        this._preTapView = null;
        if (!this._defaultView) return;
        this.flyToPosition(this._defaultView.position, this._defaultView.target, 700);
    }

    _resolveEntryMaterial(entry) {
        if (entry.meshKey === this.selectedMeshKey) {
            return entry.selectedMaterial;
        }
        // Keep see-through / X-ray layers translucent on hover (never pop opaque skeleton bones on pointer move!)
        if (entry.isXRay) {
            return this.materials.getXRayMaterial(entry.systemSlug);
        }
        if (entry.meshKey === this.hoveredMeshKey) {
            return entry.hoverMaterial;
        }
        if (this.selectedMeshKey) {
            return entry.dimmedMaterial;
        }
        return entry.baseMaterial;
    }

    _applySingleEntryMaterial(entry) {
        if (!entry) return;
        entry.mesh.material = this._resolveEntryMaterial(entry);
    }

    _resolveMeshLayerKey(meshKey) {
        if (this.meshToLayer && this.meshToLayer.has(meshKey)) {
            return this.meshToLayer.get(meshKey);
        }
        return meshKey;
    }

    _refreshAllMeshMaterials() {
        for (const entry of this.meshRegistry.values()) {
            let isVis = true;
            let isXRay = false;

            if (this.meshLayerStates) {
                const layerKey = this._resolveMeshLayerKey(entry.meshKey);
                const mst = this.meshLayerStates.get(layerKey);
                isVis = mst ? mst.visible : true;
                isXRay = mst ? mst.xray : false;
                entry.mesh.visible = isVis;
            } else {
                const st = this.systemStates.get(entry.systemSlug);
                isVis = Boolean(st && st.visible);
                isXRay = Boolean(st && st.xray);
            }

            entry.systemVisible = isVis;
            entry.isXRay = isXRay;
            entry.mesh.material = this._resolveEntryMaterial(entry);
        }
    }

    _rebuildPickableList() {
        this.pickableMeshes = [];
        this.pickableSolidEntries = [];
        this.pickableXRayEntries = [];
        for (const entry of this.meshRegistry.values()) {
            if (entry.systemVisible && entry.mesh.visible) {
                this.pickableMeshes.push(entry.mesh);
                if (entry.isXRay) {
                    this.pickableXRayEntries.push(entry);
                } else {
                    this.pickableSolidEntries.push(entry);
                }
            }
        }
    }

    isLayerVisible(layerSlug) {
        if (this.meshLayerStates) {
            const st = this.meshLayerStates.get(layerSlug);
            return Boolean(st && st.visible);
        }
        const st = this.systemStates.get(layerSlug);
        return Boolean(st && st.visible);
    }

    isLayerSeeThrough(layerSlug) {
        if (this.meshLayerStates) {
            const st = this.meshLayerStates.get(layerSlug);
            return Boolean(st && st.xray);
        }
        const st = this.systemStates.get(layerSlug);
        return Boolean(st && st.xray);
    }

    async setLayerVisibility(layerSlug, visible) {
        if (this.isolatedLayer && this.isolatedLayer !== layerSlug && visible) {
            this.isolatedLayer = null;
            this._preIsolateVisibility = null;
        }

        if (this.meshLayerStates) {
            const st = this.meshLayerStates.get(layerSlug);
            if (st) st.visible = Boolean(visible);
            this._refreshAllMeshMaterials();
            this._rebuildPickableList();
            return;
        }

        const state = this.systemStates.get(layerSlug);
        if (!state) return;
        state.visible = Boolean(visible);
        const group = this.systemGroups.get(layerSlug);
        if (group) group.visible = state.visible;

        if (state.visible && !state.loadedQuality && !state.loading) {
            await this.loadSystem(layerSlug, this.quality);
        }
        this._refreshAllMeshMaterials();
        this._rebuildPickableList();
    }

    async toggleShowOnlyLayer(layerSlug) {
        const mapRef = this.meshLayerStates || this.systemStates;
        if (this.isolatedLayer === layerSlug) {
            this.isolatedLayer = null;
            if (this._preIsolateVisibility) {
                for (const [slug, wasVis] of this._preIsolateVisibility.entries()) {
                    const st = mapRef.get(slug);
                    if (st) st.visible = wasVis;
                    if (!this.meshLayerStates && this.systemGroups.get(slug)) {
                        this.systemGroups.get(slug).visible = wasVis;
                    }
                }
            }
            this._preIsolateVisibility = null;
            this._refreshAllMeshMaterials();
            this._rebuildPickableList();
            return null;
        }

        if (!this._preIsolateVisibility) {
            this._preIsolateVisibility = new Map();
            for (const [slug, st] of mapRef.entries()) {
                this._preIsolateVisibility.set(slug, st.visible);
            }
        }

        this.isolatedLayer = layerSlug;
        for (const [slug, st] of mapRef.entries()) {
            const isTarget = slug === layerSlug;
            st.visible = isTarget;
            if (isTarget) st.xray = false;
            if (!this.meshLayerStates && this.systemGroups.get(slug)) {
                this.systemGroups.get(slug).visible = isTarget;
            }
        }

        if (!this.meshLayerStates) {
            const targetState = this.systemStates.get(layerSlug);
            if (targetState && !targetState.loadedQuality && !targetState.loading) {
                await this.loadSystem(layerSlug, this.quality);
            }
        }

        this._refreshAllMeshMaterials();
        this._rebuildPickableList();
        return layerSlug;
    }

    async toggleLayerSeeThrough(layerSlug) {
        if (!this.isLayerVisible(layerSlug)) {
            await this.setLayerVisibility(layerSlug, true);
        }
        const mapRef = this.meshLayerStates || this.systemStates;
        const st = mapRef.get(layerSlug);
        if (!st) return false;
        st.xray = !st.xray;
        this._refreshAllMeshMaterials();
        this._rebuildPickableList();
        return st.xray;
    }

    async setDepthStop(stopIndex) {
        if (this.meshLayerStates) return;
        this.depthStopIndex = Math.max(0, Math.min(3, Number(stopIndex)));
        this.isolatedLayer = null;
        this._preIsolateVisibility = null;

        const presets = [
            { on: ['skin', 'skeleton'], xray: [] },
            { on: ['muscles', 'skeleton'], xray: [] },
            { on: ['skeleton', 'cardiovascular', 'respiratory', 'digestive', 'urinary'], xray: ['skeleton'] },
            { on: ['skeleton'], xray: [] }
        ];
        const chosen = presets[this.depthStopIndex];

        for (const [slug, st] of this.systemStates.entries()) {
            const wantOn = chosen.on.includes(slug);
            const wantXRay = chosen.xray.includes(slug);
            st.visible = wantOn;
            st.xray = wantXRay;
            const grp = this.systemGroups.get(slug);
            if (grp) grp.visible = wantOn;
            if (wantOn && !st.loadedQuality && !st.loading) {
                await this.loadSystem(slug, this.quality);
            }
        }

        this._refreshAllMeshMaterials();
        this._rebuildPickableList();
    }

    setScalpel({ enabled, axis, offset, inverted }) {
        if (typeof enabled === 'boolean') this.scalpelState.enabled = enabled;
        if (axis) this.scalpelState.axis = axis;
        if (typeof offset === 'number') this.scalpelState.offset = Math.max(-1, Math.min(1, offset));
        if (typeof inverted === 'boolean') this.scalpelState.inverted = inverted;

        if (!this.scalpelState.enabled) {
            this.activeClippingPlanes = [];
            this.materials.setClippingPlanes([]);
            this.scalpelGizmo.visible = false;
            this._refreshAllMeshMaterials();
            return;
        }

        const min = this.bodyBounds.min;
        const max = this.bodyBounds.max;
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        this.bodyBounds.getCenter(center);
        this.bodyBounds.getSize(size);

        const gizmoScale = Math.max(0.6, Math.max(size.x, size.z) * 1.15);
        this.scalpelGizmo.scale.setScalar(gizmoScale);

        const t = (this.scalpelState.offset + 1) * 0.5;
        const sign = this.scalpelState.inverted ? 1 : -1;
        const normal = new THREE.Vector3();
        let planePos = 0;

        if (this.scalpelState.axis === 'x') {
            normal.set(sign, 0, 0);
            planePos = THREE.MathUtils.lerp(min.x - 0.02, max.x + 0.02, t);
            this.scalpelGizmo.position.set(planePos, center.y, center.z);
            this.scalpelGizmo.rotation.set(0, Math.PI / 2, 0);
        } else if (this.scalpelState.axis === 'z') {
            normal.set(0, 0, sign);
            planePos = THREE.MathUtils.lerp(min.z - 0.02, max.z + 0.02, t);
            this.scalpelGizmo.position.set(center.x, center.y, planePos);
            this.scalpelGizmo.rotation.set(0, 0, 0);
        } else {
            normal.set(0, sign, 0);
            planePos = THREE.MathUtils.lerp(min.y - 0.02, max.y + 0.02, t);
            this.scalpelGizmo.position.set(center.x, planePos, center.z);
            this.scalpelGizmo.rotation.set(Math.PI / 2, 0, 0);
        }

        this.scalpelPlane.set(normal, -sign * planePos);
        this.activeClippingPlanes = [this.scalpelPlane];
        this.materials.setClippingPlanes(this.activeClippingPlanes);
        this.scalpelGizmo.visible = true;
        this._refreshAllMeshMaterials();
    }

    setExplode(amount0to1, region = this.explodeRegion) {
        this.explodeAmount = Math.max(0, Math.min(1, Number(amount0to1) || 0));
        this.explodeRegion = region || 'all';

        if (this.explodeAmount === 0) {
            for (const entry of this.meshRegistry.values()) {
                entry.mesh.position.copy(entry.restPosition);
            }
            return;
        }

        const matching = [];
        const centroid = new THREE.Vector3();
        for (const entry of this.meshRegistry.values()) {
            if (!entry.systemVisible) continue;
            const c = entry.restCenter;
            let inRegion = true;
            if (this.currentModelId === 'human_body') {
                if (this.explodeRegion === 'head') inRegion = c.y >= 1.42;
                else if (this.explodeRegion === 'thorax') inRegion = c.y >= 1.08 && c.y < 1.42 && Math.abs(c.x) < 0.22;
                else if (this.explodeRegion === 'abdomen') inRegion = c.y >= 0.78 && c.y < 1.12 && Math.abs(c.x) < 0.22;
                else if (this.explodeRegion === 'upper_limb') inRegion = Math.abs(c.x) >= 0.20 && c.y >= 0.72;
                else if (this.explodeRegion === 'lower_limb') inRegion = c.y < 0.80;
            }
            if (inRegion) {
                matching.push(entry);
                centroid.add(c);
            } else {
                entry.mesh.position.copy(entry.restPosition);
            }
        }

        if (matching.length === 0) return;
        centroid.divideScalar(matching.length);

        const size = new THREE.Vector3();
        this.bodyBounds.getSize(size);
        const maxDisp = Math.max(size.x, size.y, size.z) * 0.28;
        const dir = new THREE.Vector3();

        for (const entry of matching) {
            dir.subVectors(entry.restCenter, centroid);
            const dist = dir.length();
            if (dist < 0.001) dir.set(0, 0.2, 0.2).normalize();
            else dir.normalize();
            const factor = this.explodeAmount * maxDisp * (0.4 + Math.min(1.1, dist * 2.2));
            entry.mesh.position.copy(entry.restPosition).addScaledVector(dir, factor);
        }
    }

    /**
     * Compute a genuine 3D vertex directly ON the mesh surface (in mesh-local coordinates)
     * so arrows/dots NEVER float in empty air at a hollow bowl's or multi-cluster's bbox center!
     */
    _computeRepresentativeLocalAnchor(mesh, meshKey, worldBox) {
        const posAttr = mesh.geometry?.attributes?.position;
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        worldBox.getCenter(center);
        worldBox.getSize(size);
        if (!posAttr || posAttr.count === 0) {
            return mesh.worldToLocal(center.clone());
        }

        const key = String(meshKey || '');
        const step = Math.max(1, Math.floor(posAttr.count / 700));
        const tmp = new THREE.Vector3();
        const bestLocal = new THREE.Vector3();
        let bestScore = -Infinity;

        // Target distinct spatial zones for hollow shells and multi-instance organelle parts
        // (Remember glTF export uses Y-up: Blender X->X, Blender Z->Y (up), Blender -Y->+Z (front))
        const targetOffset = {
            Outer_membrane:      new THREE.Vector3( 0.48,  0.12,  0.34), // Front-right outer cutaway lip
            Inner_membrane:      new THREE.Vector3(-0.46,  0.10,  0.30), // Front-left inner cutaway lip
            Intermembrane_space: new THREE.Vector3( 0.34,  0.02,  0.42), // Front-right rim gap
            Cristae:             new THREE.Vector3(-0.08,  0.34,  0.04), // Upper ridge of central crista fold
            Matrix:              new THREE.Vector3( 0.16,  0.04,  0.10), // Exposed open matrix floor chamber
            Mitochondrial_DNA:   new THREE.Vector3(-0.44,  0.12,  0.05), // Leftmost blue circular mtDNA ring
            ATP_synthase:        new THREE.Vector3( 0.14,  0.36, -0.05), // Upper-right crista turbine
            Stroma:              new THREE.Vector3( 0.32, -0.06,  0.36), // Exposed front-right stroma floor
            Grana:               new THREE.Vector3( 0.04,  0.36, -0.34), // Tall intact rear-center granum tower
            Thylakoids:          new THREE.Vector3(-0.34,  0.22,  0.24), // Front-left hollow cut-open thylakoid stack
            Stromal_lamellae:    new THREE.Vector3( 0.28,  0.20, -0.18), // Prominent right-upper connecting bridge
            Starch_grain:           new THREE.Vector3(-0.42,  0.18,  0.00), // Front-left white ovoid starch grain
            Plastid_DNA:            new THREE.Vector3(-0.24,  0.14,  0.38), // Front-left blue circular ctDNA loop
            Ribosomes:              new THREE.Vector3( 0.36,  0.10,  0.26), // Visible front-right ribosome granule
            Plasma_membrane:        new THREE.Vector3( 0.46,  0.08,  0.34), // Front-right cell membrane cutaway rim
            Cell_wall:              new THREE.Vector3( 0.48,  0.10,  0.32), // Front-right hexagonal cellulose wall rim
            Cytoplasm:              new THREE.Vector3( 0.12, -0.08,  0.36), // Exposed front cytosol bed
            Outer_nuclear_membrane: new THREE.Vector3(-0.42,  0.22,  0.26), // Left outer nuclear cutaway rim
            Inner_nuclear_membrane: new THREE.Vector3(-0.34,  0.16,  0.32), // Inner nuclear membrane rim
            Nucleoplasm:            new THREE.Vector3( 0.14, -0.10,  0.32), // Exposed open nucleoplasm bed
            Capsid_head:            new THREE.Vector3( 0.36,  0.28,  0.22)  // Cutaway facet rim of T4 capsid
        }[key];

        if (targetOffset) {
            const targetWorld = new THREE.Vector3(
                center.x + targetOffset.x * size.x,
                center.y + targetOffset.y * size.y,
                center.z + targetOffset.z * size.z
            );
            let minD2 = Infinity;
            for (let i = 0; i < posAttr.count; i += step) {
                tmp.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
                const d2 = tmp.distanceToSquared(targetWorld);
                if (d2 < minD2) {
                    minD2 = d2;
                    bestLocal.fromBufferAttribute(posAttr, i);
                }
            }
            return bestLocal;
        }

        // For human anatomy bones, organs, muscles, vessels: snap to the real mesh vertex closest
        // to the bounding-box center (with slight front +Z preference for curved hollow ribs/skull)
        const desired = center.clone();
        desired.z += size.z * 0.08;
        let minD2 = Infinity;
        for (let i = 0; i < posAttr.count; i += step) {
            tmp.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
            const d2 = tmp.distanceToSquared(desired);
            if (d2 < minD2) {
                minD2 = d2;
                bestLocal.fromBufferAttribute(posAttr, i);
            }
        }
        return bestLocal;
    }

    _raycastEntryList(entries) {
        if (!entries || entries.length === 0) return null;
        const ray = this._raycaster.ray;
        const narrowMeshes = [];
        for (let i = 0; i < entries.length; i++) {
            const ent = entries[i];
            const sph = ent.getWorldSphere ? ent.getWorldSphere() : ent.restWorldSphere;
            if (!sph || ray.intersectsSphere(sph)) {
                narrowMeshes.push(ent.mesh);
            }
        }
        if (narrowMeshes.length === 0) return null;
        const hits = this._raycaster.intersectObjects(narrowMeshes, false);
        for (let i = 0; i < hits.length; i++) {
            const hit = hits[i];
            if (this.activeClippingPlanes.length > 0 && this.activeClippingPlanes[0].distanceToPoint(hit.point) < 0) {
                continue;
            }
            const entry = this.meshRegistry.get(hit.object.userData.meshKey);
            if (entry) return { entry, point: hit.point.clone() };
        }
        return null;
    }

    _raycastVisible(clientX, clientY, { allowXRayFallback = true } = {}) {
        const rect = this.canvas.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        this._pointer.x = ((clientX - rect.left) / w) * 2 - 1;
        this._pointer.y = -((clientY - rect.top) / h) * 2 + 1;

        this._raycaster.setFromCamera(this._pointer, this.camera);

        // Phase 1: Ultra-fast sphere-culled raycast against solid (non-see-through) structures first
        const solidHit = this._raycastEntryList(this.pickableSolidEntries);
        if (solidHit) return solidHit;

        // Phase 2: Only check see-through X-ray layers when allowed (e.g. direct click or no solid layers visible)
        if (allowXRayFallback) {
            return this._raycastEntryList(this.pickableXRayEntries);
        }
        return null;
    }

    _handleHover(e) {
        // In Organs mode (see-through skeleton + solid organs), pointer hovers smoothly over solid organs
        // without triggering lag or flashing see-through skeleton bones!
        const hit = this._raycastVisible(e.clientX, e.clientY, {
            allowXRayFallback: this.pickableSolidEntries.length === 0
        });
        const entry = hit ? hit.entry : null;
        const nextKey = entry ? entry.meshKey : null;
        if (nextKey === this.hoveredMeshKey) return;

        const prevKey = this.hoveredMeshKey;
        this.hoveredMeshKey = nextKey;
        this.canvas.style.cursor = nextKey ? 'pointer' : 'grab';

        if (prevKey && prevKey !== this.selectedMeshKey) {
            this._applySingleEntryMaterial(this.meshRegistry.get(prevKey));
        }
        if (nextKey && nextKey !== this.selectedMeshKey) {
            this._applySingleEntryMaterial(entry);
        }

        this.onHover(entry ? { meshKey: entry.meshKey, displayName: entry.displayName, systemSlug: entry.systemSlug } : null, e);
    }

    _handleClick(e) {
        const hit = this._raycastVisible(e.clientX, e.clientY);
        const entry = hit ? hit.entry : null;
        if (this.quizActive && this.onQuizPick) {
            if (entry) this.onQuizPick(entry);
            return;
        }
        if (!entry) {
            this.clearSelection(true, { restoreView: true });
            return;
        }
        this.selectStructure(entry.meshKey, { fly: true, notify: true, clickPoint: hit.point });
    }

    flashQuizFeedback(meshKey, isCorrect) {
        const entry = this.meshRegistry.get(meshKey);
        if (!entry) return;
        entry.mesh.material = this.materials.getSharedHighlightMaterial(
            entry.baseMaterial,
            isCorrect ? 'quiz_correct' : 'quiz_wrong'
        );
        setTimeout(() => this._applySingleEntryMaterial(entry), 750);
    }

    /**
     * Section E Rule 21: On Close, fly smoothly back to the exact view used before the tap!
     */
    clearSelection(notify = true, { restoreView = true } = {}) {
        const hadSelection = Boolean(this.selectedMeshKey);
        const prevView = this._preTapView;
        this._preTapView = null;

        if (hadSelection) {
            const oldEntry = this.meshRegistry.get(this.selectedMeshKey);
            if (oldEntry) oldEntry.clickedLocalAnchor = null;
            this.selectedMeshKey = null;
            this._refreshAllMeshMaterials();
        }
        if (notify) {
            // Closes panel/sheet and updates target insets BEFORE flying back
            this.onSelect(null, { restoringView: Boolean(restoreView && prevView) });
        }
        if (restoreView && prevView) {
            this.flyToPosition(prevView.position, prevView.target, 700);
        }
    }

    async setSystemVisibility(slug, visible) {
        return this.setLayerVisibility(slug, visible);
    }

    async toggleSystemXRay(slug) {
        return this.toggleLayerSeeThrough(slug);
    }

    async selectStructure(meshKey, { fly = true, notify = true, systemHint = null, clickPoint = null } = {}) {
        if (!this.meshRegistry.has(meshKey) && systemHint && !this.meshLayerStates) {
            await this.setLayerVisibility(systemHint, true);
        }

        let entry = this.meshRegistry.get(meshKey);
        if (!entry) {
            const targetLower = String(meshKey).toLowerCase();
            for (const cand of this.meshRegistry.values()) {
                if (
                    cand.meshKey.toLowerCase() === targetLower ||
                    cand.displayName.toLowerCase() === targetLower ||
                    cand.displayName.toLowerCase().startsWith(targetLower)
                ) {
                    entry = cand;
                    break;
                }
            }
        }
        if (!entry) return false;

        if (!entry.systemVisible) {
            const targetLayer = this.meshLayerStates ? this._resolveMeshLayerKey(entry.meshKey) : entry.systemSlug;
            await this.setLayerVisibility(targetLayer, true);
        }

        const t0 = performance.now();
        const prevSelectedKey = this.selectedMeshKey;
        if (prevSelectedKey && prevSelectedKey !== entry.meshKey) {
            const prevEntry = this.meshRegistry.get(prevSelectedKey);
            if (prevEntry) prevEntry.clickedLocalAnchor = null;
        }
        if (clickPoint) {
            entry.mesh.updateMatrixWorld(true);
            entry.clickedLocalAnchor = entry.mesh.worldToLocal(clickPoint.clone());
        } else {
            entry.clickedLocalAnchor = null;
        }

        // Section E Rule 21: Save the exact pre-tap view when entering selection from unselected state
        if (!prevSelectedKey) {
            this._preTapView = {
                position: this.camera.position.clone(),
                target: this.controls.target.clone()
            };
        }

        this.selectedMeshKey = entry.meshKey;

        const tMat0 = performance.now();
        if (prevSelectedKey && prevSelectedKey !== entry.meshKey) {
            this._applySingleEntryMaterial(this.meshRegistry.get(prevSelectedKey));
            this._applySingleEntryMaterial(entry);
        } else if (!prevSelectedKey) {
            this._refreshAllMeshMaterials();
        } else {
            this._applySingleEntryMaterial(entry);
        }
        const tMatMs = performance.now() - tMat0;

        // IMPORTANT ORDER (Rule 20): Notify UI FIRST so panel/sheet opens with skeleton and sets
        // exact post-open free-area insets BEFORE flyToEntry computes the FOV bounding-box distance!
        const tNotify0 = performance.now();
        if (notify) this.onSelect(entry, { willFly: fly });
        const tNotifyMs = performance.now() - tNotify0;

        if (fly) this.flyToEntry(entry);

        const syncTotalMs = performance.now() - t0;

        if (this._traceEnabled) {
            this._activeTrace = {
                part: entry.meshKey,
                meshCount: this.meshRegistry.size,
                syncClickTotalMs: Number(syncTotalMs.toFixed(2)),
                materialCloneRebuildMs: Number(tMatMs.toFixed(2)),
                uiPanelAndLayoutSyncMs: Number(tNotifyMs.toFixed(2)),
                frames: [],
                labelMsTotal: 0,
                renderMsTotal: 0,
                firstRenderMs: null,
                maxFrameGapMs: 0,
                droppedFramesOver20ms: 0,
                lastFrameAt: performance.now(),
                startAt: performance.now()
            };
        }
        return true;
    }

    /**
     * Section E Rule 20: Fit the WHOLE tapped part inside the visible area not covered by
     * any side panel, toolbar, top bar, or phone sheet — computing camera distance from exact
     * 3D part bounding-box extents, camera FOV, and free pixel width & height!
     */
    flyToEntry(entry) {
        const box = entry.getWorldBox ? entry.getWorldBox() : this.bodyBounds;
        const center = new THREE.Vector3();
        box.getCenter(center);

        const bodySize = new THREE.Vector3();
        this.bodyBounds.getSize(bodySize);
        const maxBodyDim = Math.max(0.5, bodySize.x, bodySize.y, bodySize.z);

        // Compute stable viewing direction from current camera orbit angle
        const viewDir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
        if (viewDir.lengthSq() < 0.0001) viewDir.set(0, 0.16, 1);
        viewDir.normalize();
        viewDir.y = THREE.MathUtils.clamp(viewDir.y, -0.22, 0.45);
        viewDir.normalize();

        // Build exact orthonormal camera basis (camRight, camUp, viewDir)
        const worldUp = new THREE.Vector3(0, 1, 0);
        const camRight = new THREE.Vector3().crossVectors(worldUp, viewDir);
        if (camRight.lengthSq() < 0.0001) camRight.set(1, 0, 0);
        camRight.normalize();
        const camUp = new THREE.Vector3().crossVectors(viewDir, camRight).normalize();

        // Project all 8 corners of the part's 3D world bounding box onto the camera axes
        let halfW = 0.005;
        let halfH = 0.005;
        let halfD = 0.005;
        const mn = box.min;
        const mx = box.max;
        const pt = new THREE.Vector3();
        for (let ix = 0; ix < 2; ix++) {
            for (let iy = 0; iy < 2; iy++) {
                for (let iz = 0; iz < 2; iz++) {
                    pt.set(ix ? mx.x : mn.x, iy ? mx.y : mn.y, iz ? mx.z : mn.z).sub(center);
                    halfW = Math.max(halfW, Math.abs(pt.dot(camRight)));
                    halfH = Math.max(halfH, Math.abs(pt.dot(camUp)));
                    halfD = Math.max(halfD, Math.abs(pt.dot(viewDir)));
                }
            }
        }

        // Exact free-area pixel fractions inside #viewer-stage
        const stageW = this._stageW || Math.max(1, window.innerWidth);
        const stageH = this._stageH || Math.max(1, window.innerHeight - 64);
        const freeW = Math.max(140, stageW - this.insets.left - this.insets.right);
        const freeH = Math.max(140, stageH - this.insets.top - this.insets.bottom);
        const fracW = Math.min(1.0, freeW / stageW);
        const fracH = Math.min(1.0, freeH / stageH);

        const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5);
        // Fit whole part comfortably within 68% of free height and 66% of free width so top, bottom, and label have breathing room!
        const distV = halfH / (tanHalfFov * fracH * 0.68) + halfD;
        const distH = halfW / (tanHalfFov * this.camera.aspect * fracW * 0.66) + halfD;
        const viewDist = Math.max(distV, distH, maxBodyDim * 0.11);
        const clampedDist = Math.min(maxBodyDim * 2.4, viewDist);

        const destPos = center.clone().addScaledVector(viewDir, clampedDist);
        this.flyToPosition(destPos, center, 700);
    }

    flyToPosition(destPosition, destTarget, durationMs = 700) {
        if (this.reducedMotion || durationMs <= 20) {
            this.camera.position.copy(destPosition);
            this.controls.target.copy(destTarget);
            this._currentOffset.x = this._targetOffset.x;
            this._currentOffset.y = this._targetOffset.y;
            this._applyCameraViewOffset();
            this.controls.update();
            return Promise.resolve();
        }

        this._offsetTween = null;

        return new Promise((resolve) => {
            this._cameraFlight = {
                startPos: this.camera.position.clone(),
                endPos: destPosition.clone(),
                startTarget: this.controls.target.clone(),
                endTarget: destTarget.clone(),
                startOffsetX: this._currentOffset.x,
                startOffsetY: this._currentOffset.y,
                endOffsetX: this._targetOffset.x,
                endOffsetY: this._targetOffset.y,
                startTime: performance.now(),
                duration: durationMs,
                onDone: resolve
            };
        });
    }

    getCameraSnapshot() {
        return {
            pos: this.camera.position.toArray().map((n) => Number(n.toFixed(4))),
            target: this.controls.target.toArray().map((n) => Number(n.toFixed(4)))
        };
    }

    _updateAdaptiveFrustum() {
        const dist = this.camera.position.distanceTo(this.controls.target);
        const idealNear = Math.max(0.0007, Math.min(0.04, dist * 0.015));
        const idealFar = Math.max(16, dist * 35);

        if (
            Math.abs(this.camera.near - idealNear) / this.camera.near > 0.12 ||
            Math.abs(this.camera.far - idealFar) / this.camera.far > 0.15
        ) {
            this.camera.near = idealNear;
            this.camera.far = idealFar;
            this.camera.updateProjectionMatrix();
        }
    }

    _updateCrossFades(now) {
        if (this._crossFades.length === 0) return;
        for (let i = this._crossFades.length - 1; i >= 0; i--) {
            const cf = this._crossFades[i];
            const t = Math.min(1, (now - cf.startTime) / cf.duration);
            const ease = evalCubicBezier(0.22, 1, 0.36, 1, t);

            for (const item of cf.newFadeItems) {
                item.fadeInMat.opacity = Math.max(0.02, item.endOp * ease);
            }
            const outFactor = Math.max(0, 1 - Math.max(0, (ease - 0.25) / 0.75));
            for (const oldM of cf.oldFadeMats) {
                oldM.mat.opacity = oldM.startOp * outFactor;
            }

            if (t >= 1) {
                if (cf.oldGroup && cf.oldGroup.parent) {
                    cf.oldGroup.parent.remove(cf.oldGroup);
                }
                for (const oldM of cf.oldFadeMats) {
                    oldM.mat.dispose();
                }
                for (const item of cf.newFadeItems) {
                    item.fadeInMat.dispose();
                    this._applySingleEntryMaterial(item.entry);
                }
                this._crossFades.splice(i, 1);
            }
        }
    }

    _startLoop() {
        const tick = (now) => {
            requestAnimationFrame(tick);

            if (this._cameraFlight) {
                const f = this._cameraFlight;
                const t = Math.min(1, (now - f.startTime) / f.duration);
                const ease = evalCubicBezier(0.22, 1, 0.36, 1, t);

                this.camera.position.lerpVectors(f.startPos, f.endPos, ease);
                this.controls.target.lerpVectors(f.startTarget, f.endTarget, ease);

                const nextOx = f.startOffsetX + (f.endOffsetX - f.startOffsetX) * ease;
                const nextOy = f.startOffsetY + (f.endOffsetY - f.startOffsetY) * ease;
                if (Math.abs(nextOx - this._currentOffset.x) > 0.05 || Math.abs(nextOy - this._currentOffset.y) > 0.05) {
                    this._currentOffset.x = nextOx;
                    this._currentOffset.y = nextOy;
                    this._applyCameraViewOffset();
                }

                if (t >= 1) {
                    this._currentOffset.x = f.endOffsetX;
                    this._currentOffset.y = f.endOffsetY;
                    this._applyCameraViewOffset();
                    const done = f.onDone;
                    this._cameraFlight = null;
                    if (done) done();
                }
            } else if (this._offsetTween) {
                const ot = this._offsetTween;
                const t = Math.min(1, (now - ot.startTime) / ot.duration);
                const ease = evalCubicBezier(0.22, 1, 0.36, 1, t);
                this._currentOffset.x = ot.startX + (ot.endX - ot.startX) * ease;
                this._currentOffset.y = ot.startY + (ot.endY - ot.startY) * ease;
                this._applyCameraViewOffset();
                if (t >= 1) {
                    this._offsetTween = null;
                }
            }

            this._updateCrossFades(now);
            this.controls.update();
            this._updateAdaptiveFrustum();
            this.camera.updateMatrixWorld(true);
            this._emitZoomState(false);

            const tRen0 = performance.now();
            this.renderer.render(this.scene, this.camera);
            const renMs = performance.now() - tRen0;

            // Rules 22 & 28: Project labels AFTER render() using the exact camera matrices of the
            // frame just drawn -> 0.0 px lag or detachment during fast 360-degree swiping!
            const tLbl0 = performance.now();
            if (this.labelManager) {
                this.labelManager.update({ selectedOnlyFast: Boolean(this._cameraFlight) });
            }
            const lblMs = performance.now() - tLbl0;

            if (this._activeTrace) {
                const tr = this._activeTrace;
                const gap = now - tr.lastFrameAt;
                tr.lastFrameAt = now;
                tr.frames.push(Number(gap.toFixed(1)));
                tr.labelMsTotal += lblMs;
                tr.renderMsTotal += renMs;
                if (tr.firstRenderMs === null) tr.firstRenderMs = Number(renMs.toFixed(2));
                if (gap > tr.maxFrameGapMs) tr.maxFrameGapMs = Number(gap.toFixed(2));
                if (gap > 20) tr.droppedFramesOver20ms++;
                if (now - tr.startAt >= 740) {
                    tr.labelMsTotal = Number(tr.labelMsTotal.toFixed(2));
                    tr.renderMsTotal = Number(tr.renderMsTotal.toFixed(2));
                    tr.avgFps = Math.round((tr.frames.length * 1000) / (now - tr.startAt));
                    let outEl = document.getElementById('perf-trace-readout');
                    if (!outEl) {
                        outEl = document.createElement('pre');
                        outEl.id = 'perf-trace-readout';
                        outEl.style.cssText = 'position:fixed;bottom:4px;left:4px;z-index:999;background:var(--stage-surface);color:var(--stage-text);font-size:11px;padding:6px;max-width:440px;white-space:pre-wrap;pointer-events:none;border:1px solid var(--stage-line);';
                        document.body.appendChild(outEl);
                    }
                    outEl.textContent = JSON.stringify(tr);
                    this._activeTrace = null;
                }
            }
        };
        requestAnimationFrame(tick);
    }
}
