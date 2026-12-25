/**
 * AnatomeX Museum 3D WebGL Exhibit Viewer
 * Supports any biology model defined in models.json (multi-GLB human_body AND single-GLB cell models).
 * Rules 9, 22, 31, 40, 43, 44, 46:
 * - Free-space optical centering via camera.setViewOffset so open panels or phone bottom sheets
 *   never hide the model or selected part.
 * - Soft highlight on selected part while gently fading unselected parts (Rule 43).
 * - 800ms smooth camera flight immediately interrupted by user drag, pinch, or scroll (Rules 40 & 44).
 * - Progressive Low -> Detailed GLB swap without camera jump (Rule 46).
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AnatomyMaterialLibrary } from './materials.js?v=20261225r2';

const ASSET_BUILD = '20261225r2';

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
        this.onProgress = onProgress || (() => {});
        this.onSelect = onSelect || (() => {});
        this.onHover = onHover || (() => {});
        this.onQuizPick = onQuizPick || null;

        this.quality = 'medium';
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.currentModelConfig = null;
        this.currentModelId = 'human_body';

        this.materials = new AnatomyMaterialLibrary();
        this.dimmedMaterialCache = new Map();
        this.systemGroups = new Map();
        this.systemStates = new Map();
        this.meshRegistry = new Map();
        this.pickableMeshes = [];

        this.selectedMeshKey = null;
        this.hoveredMeshKey = null;
        this.isolatedLayer = null;
        this._preIsolateVisibility = null;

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

        // Free-space viewport insets (animated smoothly so model stays centered in visible area)
        this.insets = { top: 64, bottom: 76, left: 0, right: 0 };
        this._currentOffset = { x: 0, y: 0 };
        this._targetOffset = { x: 0, y: 0 };

        this._cameraFlight = null;
        this._raycaster = new THREE.Raycaster();
        this._pointer = new THREE.Vector2();
        this._pointerDownPos = { x: 0, y: 0 };

        this._initEngine();
        this._initLoaders();
        this._initEvents();
        this._startLoop();
    }

    _initEngine() {
        this.renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            antialias: true,
            powerPreference: 'high-performance',
            alpha: false
        });
        this.renderer.setClearColor(0x101416, 1);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.08;
        this.renderer.shadowMap.enabled = false;
        this.renderer.localClippingEnabled = true;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x101416);

        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const roomEnv = new RoomEnvironment();
        this.envRT = pmrem.fromScene(roomEnv, 0.04);
        this.scene.environment = this.envRT.texture;
        if ('environmentIntensity' in this.scene) {
            this.scene.environmentIntensity = 0.34;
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

        const hemi = new THREE.HemisphereLight(0xe6ecf2, 0x161c20, 0.58);
        this.scene.add(hemi);

        this.keyLight = new THREE.DirectionalLight(0xfff6eb, 2.15);
        this.keyLight.position.set(2.2, 3.1, 2.7);
        this.scene.add(this.keyLight);

        const fillLight = new THREE.DirectionalLight(0xd8e6f5, 1.05);
        fillLight.position.set(-2.5, 1.3, 2.0);
        this.scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xcbe2fa, 1.22);
        rimLight.position.set(-0.6, 2.5, -2.9);
        this.scene.add(rimLight);

        this.rootGroup = new THREE.Group();
        this.scene.add(this.rootGroup);

        this._createContactShadow();
        this._createScalpelGizmo();
        this.resize();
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
        const ringGeo = new THREE.RingGeometry(0.52, 0.534, 64);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0xB4462B,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.72,
            depthWrite: false
        });
        const fillGeo = new THREE.CircleGeometry(0.52, 64);
        const fillMat = new THREE.MeshBasicMaterial({
            color: 0xB4462B,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.06,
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

        // Rule 44: User input always interrupts camera animation immediately
        const cancelFlight = () => {
            if (this._cameraFlight) {
                this._cameraFlight = null;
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
            if (e.buttons !== 0) return;
            this._handleHover(e);
        });

        this.canvas.addEventListener('pointerleave', () => {
            if (this.hoveredMeshKey && this.hoveredMeshKey !== this.selectedMeshKey) {
                this._refreshAllMeshMaterials();
            }
            this.hoveredMeshKey = null;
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

    /**
     * Rules 22 & 31: Center the 3D exhibit in the free visible viewport space
     * so open side panels or phone bottom sheets never obscure the model.
     */
    setFreeSpaceInsets({ top = 64, bottom = 76, left = 0, right = 0 } = {}) {
        const prevBottom = this.insets.bottom;
        this.insets = { top, bottom, left, right };
        const parent = this.canvas.parentElement;
        const h = parent ? Math.max(1, parent.clientHeight) : window.innerHeight;

        // Optical shift: positive X shifts rendered object LEFT; positive Y shifts rendered object UP
        this._targetOffset.x = (right - left) * 0.5;
        this._targetOffset.y = Math.max(0, bottom - top) * 0.44;

        // Rule 31: When a phone bottom sheet opens/closes, zoom camera back proportionally so the entire model stays visible above the sheet
        if (this._defaultView && !this.selectedMeshKey && Math.abs(bottom - prevBottom) > 40) {
            const fullFreeH = Math.max(200, h - top - 72);
            const currFreeH = Math.max(150, h - top - bottom);
            const scaleDist = Math.min(2.35, Math.max(1.0, (fullFreeH / currFreeH) * 1.04));
            const baseVec = new THREE.Vector3().subVectors(this._defaultView.position, this._defaultView.target);
            const scaledPos = this._defaultView.target.clone().addScaledVector(baseVec, scaleDist);
            this.flyToPosition(scaledPos, this._defaultView.target, 300);
        }
    }

    _applyCameraViewOffset() {
        const parent = this.canvas.parentElement;
        if (!parent) return;
        const w = Math.max(1, parent.clientWidth);
        const h = Math.max(1, parent.clientHeight);
        if (Math.abs(this._currentOffset.x) < 0.5 && Math.abs(this._currentOffset.y) < 0.5) {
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
        this.camera.aspect = w / h;
        this._applyCameraViewOffset();
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
    }

    /**
     * Unload existing model and mount a model configuration from models.json (Rule 21).
     */
    async openModel(modelConfig) {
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

        // Clear scene groups
        this.meshRegistry.clear();
        this.systemStates.clear();
        for (const grp of this.systemGroups.values()) {
            this.rootGroup.remove(grp);
        }
        this.systemGroups.clear();

        if (modelConfig.singleGlb) {
            // Single-GLB multi-part biology model (e.g. Mitochondrion, Plastid)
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

            // Track individual mesh-layer switches
            this.meshLayerStates = new Map();
            for (const layer of modelConfig.layers) {
                this.meshLayerStates.set(layer.slug, {
                    visible: layer.defaultOn !== false,
                    xray: false
                });
            }

            await this.loadSystem(modelConfig.singleGlb, this.quality, { progressive: true, preserveGlbMaterials: true });
        } else {
            // Multi-GLB anatomical model (e.g. Human Body)
            this.meshLayerStates = null;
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
                await this.loadSystem(layer.slug, this.quality, { progressive: true });
            }
        }
    }

    async loadSystem(systemSlug, requestedQuality = this.quality, { progressive = true, preserveGlbMaterials = false } = {}) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return;

        state.visible = true;
        const sysGroup = this.systemGroups.get(systemSlug);
        if (sysGroup) sysGroup.visible = true;

        if (state.loadedQuality === requestedQuality) return;

        // Rule 46: Show light model first, then replace with detailed one without a jump
        if (progressive && !state.loadedQuality && requestedQuality !== 'low') {
            await this._fetchAndMountGLB(systemSlug, 'low', { isPreview: true, preserveGlbMaterials });
            this._fetchAndMountGLB(systemSlug, requestedQuality, { isPreview: false, preserveGlbMaterials }).catch(() => {});
            return;
        }

        await this._fetchAndMountGLB(systemSlug, requestedQuality, { isPreview: false, preserveGlbMaterials });
    }

    async _fetchAndMountGLB(systemSlug, qualityTier, { isPreview = false, preserveGlbMaterials = false } = {}) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return;

        state.loading = true;
        const url = `./assets/models/${qualityTier}/${systemSlug}.glb?v=${ASSET_BUILD}`;

        this.onProgress({ active: true, isPreview, percent: 12 });

        try {
            const gltf = await new Promise((resolve, reject) => {
                this.gltfLoader.load(
                    url,
                    (res) => resolve(res),
                    (evt) => {
                        const pct = evt.total > 0 ? Math.min(96, Math.round((evt.loaded / evt.total) * 100)) : 55;
                        this.onProgress({ active: true, isPreview, percent: pct });
                    },
                    (err) => reject(err)
                );
            });

            this._mountSystemScene(systemSlug, qualityTier, gltf.scene, preserveGlbMaterials);
            this.onProgress({ active: false, isPreview, percent: 100 });
        } catch (err) {
            state.loading = false;
            this.onProgress({ active: false, error: true });
            throw err;
        }
    }

    _mountSystemScene(systemSlug, qualityTier, loadedRoot, preserveGlbMaterials = false) {
        const sysGroup = this.systemGroups.get(systemSlug);
        const state = this.systemStates.get(systemSlug);

        for (const [key, entry] of this.meshRegistry.entries()) {
            if (entry.systemSlug === systemSlug) {
                this.meshRegistry.delete(key);
            }
        }
        while (sysGroup.children.length > 0) {
            sysGroup.remove(sysGroup.children[0]);
        }

        loadedRoot.updateMatrixWorld(true);
        const meshesToMount = [];
        loadedRoot.traverse((node) => {
            if (node.isMesh && node.geometry) {
                meshesToMount.push(node);
            }
        });

        const sysBounds = new THREE.Box3();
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
                baseMat.side = this.activeClippingPlanes.length > 0 ? THREE.DoubleSide : THREE.FrontSide;
            } else {
                const tissueType = this.materials.classifyTissue(systemSlug, rawName);
                baseMat = this.materials.getBaseMaterial(tissueType);
            }

            const meshLayerSt = this.meshLayerStates ? this.meshLayerStates.get(meshKey) : null;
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

            const entry = {
                meshKey,
                mesh,
                systemSlug,
                baseMaterial: baseMat,
                displayName: this._lookupDisplayName ? this._lookupDisplayName(meshKey, rawName) : formatReadableMeshName(rawName),
                restPosition,
                restCenter,
                worldRadius: Math.max(0.003, worldSphere.radius),
                systemVisible: isVis,
                isXRay,
                getWorldCenter: () => {
                    if (this.explodeAmount === 0) return restCenter;
                    return restCenter.clone().add(mesh.position).sub(restPosition);
                }
            };

            mesh.userData.meshKey = meshKey;
            mesh.userData.systemSlug = systemSlug;

            sysGroup.add(mesh);
            this.meshRegistry.set(meshKey, entry);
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

        this._refreshAllMeshMaterials();
        this._rebuildPickableList();

        if (this.explodeAmount > 0) {
            this.setExplode(this.explodeAmount, this.explodeRegion);
        }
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
        const dist = (maxDim * 0.65) / Math.tan(fovRad * 0.5);

        this.controls.minDistance = Math.max(0.01, maxDim * 0.01);
        this.controls.maxDistance = Math.max(8.0, dist * 3.0);

        if (this.currentModelConfig && Array.isArray(this.currentModelConfig.cameraAngle)) {
            const [ax, ay, az] = this.currentModelConfig.cameraAngle;
            const dir = new THREE.Vector3(ax, ay, az).normalize();
            this.controls.target.copy(center);
            this.camera.position.copy(center).addScaledVector(dir, dist * 1.05);
        } else {
            this.controls.target.set(center.x, center.y - size.y * 0.03, center.z);
            this.camera.position.set(center.x, center.y + size.y * 0.02, center.z + dist * 1.06);
        }
        this.controls.update();
        this._defaultView = {
            position: this.camera.position.clone(),
            target: this.controls.target.clone()
        };
    }

    resetView() {
        if (!this._defaultView) return;
        this.flyToPosition(this._defaultView.position, this._defaultView.target);
    }

    _getDimmedMaterial(baseMat) {
        if (this.dimmedMaterialCache.has(baseMat.uuid)) {
            return this.dimmedMaterialCache.get(baseMat.uuid);
        }
        const dim = baseMat.clone();
        dim.color = baseMat.color.clone().multiplyScalar(0.56);
        dim.transparent = true;
        dim.opacity = 0.36;
        dim.depthWrite = true;
        dim.clippingPlanes = this.activeClippingPlanes;
        this.dimmedMaterialCache.set(baseMat.uuid, dim);
        return dim;
    }

    /**
     * Rule 43: The selected part highlights softly; other parts fade gently.
     */
    _refreshAllMeshMaterials() {
        const hasSelection = Boolean(this.selectedMeshKey);

        for (const entry of this.meshRegistry.values()) {
            let isVis = true;
            let isXRay = false;

            if (this.meshLayerStates) {
                const mst = this.meshLayerStates.get(entry.meshKey);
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

            if (entry.meshKey === this.selectedMeshKey) {
                entry.mesh.material = this.materials.createHighlightMaterial(entry.baseMaterial, 'selected');
            } else if (entry.meshKey === this.hoveredMeshKey) {
                entry.mesh.material = this.materials.createHighlightMaterial(entry.baseMaterial, 'hover');
            } else if (isXRay) {
                entry.mesh.material = this.materials.getXRayMaterial(entry.systemSlug);
            } else if (hasSelection) {
                entry.mesh.material = this._getDimmedMaterial(entry.baseMaterial);
            } else {
                entry.mesh.material = entry.baseMaterial;
            }
            entry.mesh.material.clippingPlanes = this.activeClippingPlanes;
        }
    }

    _rebuildPickableList() {
        this.pickableMeshes = [];
        for (const entry of this.meshRegistry.values()) {
            if (entry.systemVisible && entry.mesh.visible) {
                this.pickableMeshes.push(entry.mesh);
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

    /**
     * Rule 27: Body depth slider with four clear stops: 0=Skin, 1=Muscles, 2=Organs, 3=Bones
     */
    async setDepthStop(stopIndex) {
        if (this.meshLayerStates) return;
        this.depthStopIndex = Math.max(0, Math.min(3, Number(stopIndex)));
        this.isolatedLayer = null;
        this._preIsolateVisibility = null;

        const presets = [
            // 0: Skin
            { on: ['skin', 'skeleton'], xray: [] },
            // 1: Muscles
            { on: ['muscles', 'skeleton'], xray: [] },
            // 2: Organs
            { on: ['skeleton', 'cardiovascular', 'respiratory', 'digestive', 'urinary'], xray: ['skeleton'] },
            // 3: Bones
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

    _raycastVisible(clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        this._pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this._pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

        this._raycaster.setFromCamera(this._pointer, this.camera);
        const hits = this._raycaster.intersectObjects(this.pickableMeshes, false);
        if (hits.length === 0) return null;

        let fallbackXRay = null;
        for (const hit of hits) {
            if (this.activeClippingPlanes.length > 0 && this.activeClippingPlanes[0].distanceToPoint(hit.point) < 0) {
                continue;
            }
            const entry = this.meshRegistry.get(hit.object.userData.meshKey);
            if (!entry) continue;
            if (!entry.isXRay) return entry;
            if (!fallbackXRay) fallbackXRay = entry;
        }
        return fallbackXRay;
    }

    _handleHover(e) {
        const entry = this._raycastVisible(e.clientX, e.clientY);
        const nextKey = entry ? entry.meshKey : null;
        if (nextKey === this.hoveredMeshKey) return;

        this.hoveredMeshKey = nextKey;
        this.canvas.style.cursor = nextKey ? 'pointer' : 'grab';
        this._refreshAllMeshMaterials();
        this.onHover(entry ? { meshKey: entry.meshKey, displayName: entry.displayName, systemSlug: entry.systemSlug } : null, e);
    }

    _handleClick(e) {
        const entry = this._raycastVisible(e.clientX, e.clientY);
        if (this.quizActive && this.onQuizPick) {
            if (entry) this.onQuizPick(entry);
            return;
        }
        if (!entry) {
            this.clearSelection(true);
            return;
        }
        this.selectStructure(entry.meshKey, { fly: true, notify: true });
    }

    flashQuizFeedback(meshKey, isCorrect) {
        const entry = this.meshRegistry.get(meshKey);
        if (!entry) return;
        entry.mesh.material = this.materials.createHighlightMaterial(
            entry.baseMaterial,
            isCorrect ? 'quiz_correct' : 'quiz_wrong'
        );
        setTimeout(() => this._refreshAllMeshMaterials(), 750);
    }

    clearSelection(notify = true) {
        if (this.selectedMeshKey) {
            this.selectedMeshKey = null;
            this._refreshAllMeshMaterials();
        }
        if (notify) this.onSelect(null);
    }

    async setSystemVisibility(slug, visible) {
        return this.setLayerVisibility(slug, visible);
    }

    async toggleSystemXRay(slug) {
        return this.toggleLayerSeeThrough(slug);
    }

    async selectStructure(meshKey, { fly = true, notify = true, systemHint = null } = {}) {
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
            await this.setLayerVisibility(this.meshLayerStates ? entry.meshKey : entry.systemSlug, true);
        }

        this.selectedMeshKey = entry.meshKey;
        this._refreshAllMeshMaterials();

        if (fly) this.flyToEntry(entry);
        if (notify) this.onSelect(entry);
        return true;
    }

    flyToEntry(entry) {
        const target = entry.getWorldCenter().clone();
        const size = new THREE.Vector3();
        this.bodyBounds.getSize(size);
        const maxDim = Math.max(0.5, size.x, size.y, size.z);
        const radius = Math.max(maxDim * 0.025, entry.worldRadius);
        const viewDist = Math.max(maxDim * 0.14, Math.min(maxDim * 1.6, radius * 3.4));

        const currentDir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
        if (currentDir.lengthSq() < 0.0001) currentDir.set(0, 0.18, 1);
        currentDir.normalize();
        currentDir.y = THREE.MathUtils.clamp(currentDir.y, -0.22, 0.48);
        currentDir.normalize();

        const destPos = target.clone().addScaledVector(currentDir, viewDist);
        // Rule 40: Camera flight 800 ms
        this.flyToPosition(destPos, target, 800);
    }

    flyToPosition(destPosition, destTarget, durationMs = 800) {
        if (this.reducedMotion || durationMs <= 20) {
            this.camera.position.copy(destPosition);
            this.controls.target.copy(destTarget);
            this.controls.update();
            return Promise.resolve();
        }

        return new Promise((resolve) => {
            this._cameraFlight = {
                startPos: this.camera.position.clone(),
                endPos: destPosition.clone(),
                startTarget: this.controls.target.clone(),
                endTarget: destTarget.clone(),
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

    _startLoop() {
        const tick = (now) => {
            requestAnimationFrame(tick);

            // Smoothly interpolate free-space optical centering offset
            const lerpFactor = this.reducedMotion ? 1.0 : 0.18;
            const dx = this._targetOffset.x - this._currentOffset.x;
            const dy = this._targetOffset.y - this._currentOffset.y;
            if (Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2) {
                this._currentOffset.x += dx * lerpFactor;
                this._currentOffset.y += dy * lerpFactor;
                this._applyCameraViewOffset();
            }

            if (this._cameraFlight) {
                const f = this._cameraFlight;
                const t = Math.min(1, (now - f.startTime) / f.duration);
                const ease = 1 - Math.pow(1 - t, 3);
                this.camera.position.lerpVectors(f.startPos, f.endPos, ease);
                this.controls.target.lerpVectors(f.startTarget, f.endTarget, ease);
                if (t >= 1) {
                    const done = f.onDone;
                    this._cameraFlight = null;
                    if (done) done();
                }
            }

            this.controls.update();
            this._updateAdaptiveFrustum();

            if (this.labelManager) {
                this.labelManager.update();
            }

            this.renderer.render(this.scene, this.camera);
        };
        requestAnimationFrame(tick);
    }
}
