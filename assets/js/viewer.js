/**
 * AnatomeX Core 3D WebGL Atlas Viewer
 * Built exclusively on local Three.js + official OrbitControls, GLTFLoader, DRACOLoader, RoomEnvironment.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AnatomyMaterialLibrary } from './materials.js?v=20261225f';

const ASSET_BUILD = '20261225f';

export const SYSTEM_DEFINITIONS = [
    { slug: 'skeleton', name: 'Skeleton', layerGroup: 4, defaultLoaded: true, colorVar: '--color-sys-skeleton' },
    { slug: 'muscles', name: 'Muscles', layerGroup: 1, defaultLoaded: false, colorVar: '--color-sys-muscles' },
    { slug: 'cardiovascular', name: 'Heart and Vessels', layerGroup: 2, defaultLoaded: false, colorVar: '--color-sys-cardiovascular' },
    { slug: 'nervous', name: 'Nervous System', layerGroup: 2, defaultLoaded: false, colorVar: '--color-sys-nervous' },
    { slug: 'respiratory', name: 'Breathing', layerGroup: 3, defaultLoaded: false, colorVar: '--color-sys-respiratory' },
    { slug: 'digestive', name: 'Digestion', layerGroup: 3, defaultLoaded: false, colorVar: '--color-sys-digestive' },
    { slug: 'urinary', name: 'Urinary', layerGroup: 3, defaultLoaded: false, colorVar: '--color-sys-urinary' },
    { slug: 'lymphatic', name: 'Lymphatic', layerGroup: 2, defaultLoaded: false, colorVar: '--color-sys-lymphatic' },
    { slug: 'skin', name: 'Skin Surface', layerGroup: 0, defaultLoaded: false, colorVar: '--color-sys-skin' }
];

function computeAnatomicalUVs(geometry) {
    if (geometry.attributes.uv) return;
    const pos = geometry.attributes.position;
    if (!pos) return;

    geometry.computeBoundingBox();
    const bb = geometry.boundingBox;
    const sx = Math.max(0.001, bb.max.x - bb.min.x);
    const sy = Math.max(0.001, bb.max.y - bb.min.y);
    const sz = Math.max(0.001, bb.max.z - bb.min.z);

    // Align procedural U/V so V runs along the structure's longest anatomical axis (muscle fiber / bone grain direction)
    let axisV = 'y';
    let axisU = 'x';
    if (sx >= sy && sx >= sz) {
        axisV = 'x';
        axisU = sy >= sz ? 'y' : 'z';
    } else if (sz >= sx && sz >= sy) {
        axisV = 'z';
        axisU = sx >= sy ? 'x' : 'y';
    } else {
        axisV = 'y';
        axisU = sx >= sz ? 'x' : 'z';
    }

    const count = pos.count;
    const uvs = new Float32Array(count * 2);
    const scaleMeters = 14.0; // World-consistent grain density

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

function formatReadableMeshName(meshName) {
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
    constructor({ canvas, onProgress, onSelect, onHover, onQuizPick, onFpsUpdate }) {
        this.canvas = canvas;
        this.onProgress = onProgress || (() => {});
        this.onSelect = onSelect || (() => {});
        this.onHover = onHover || (() => {});
        this.onQuizPick = onQuizPick || null;
        this.onFpsUpdate = onFpsUpdate || (() => {});

        this.quality = 'medium';
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        this.materials = new AnatomyMaterialLibrary();
        this.systemGroups = new Map();
        this.systemStates = new Map(); // slug -> { loadedQuality, loading, visible, xray }
        this.meshRegistry = new Map(); // meshKey -> entry
        this.pickableMeshes = [];

        this.selectedMeshKey = null;
        this.hoveredMeshKey = null;
        this.isolatedSystem = null;
        this._preIsolateVisibility = null;

        this.quizActive = false;
        this.explodeAmount = 0;
        this.explodeRegion = 'all';
        this.layerPeel = 0;

        this.scalpelState = {
            enabled: false,
            axis: 'y',
            offset: 0.0,
            inverted: false
        };
        this.scalpelPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.0);
        this.activeClippingPlanes = [];

        this.bodyBounds = new THREE.Box3(
            new THREE.Vector3(-0.45, 0.0, -0.22),
            new THREE.Vector3(0.45, 1.78, 0.22)
        );
        this.boundsInitialized = false;

        this._cameraFlight = null;
        this._raycaster = new THREE.Raycaster();
        this._pointer = new THREE.Vector2();
        this._pointerDownPos = { x: 0, y: 0 };

        this.currentFps = 60;
        this._fpsFrames = 0;
        this._fpsLastTime = performance.now();
        this.initialLoadBytes = 0;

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
            alpha: true
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.06;
        this.renderer.shadowMap.enabled = false;
        this.renderer.localClippingEnabled = true;

        this.scene = new THREE.Scene();

        // Subtle clinical studio IBL for wet organ & bone clearcoat reflections (100% local procedural)
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const roomEnv = new RoomEnvironment();
        this.envRT = pmrem.fromScene(roomEnv, 0.04);
        this.scene.environment = this.envRT.texture;
        if ('environmentIntensity' in this.scene) {
            this.scene.environmentIntensity = 0.32;
        }
        roomEnv.dispose();
        pmrem.dispose();

        this.camera = new THREE.PerspectiveCamera(36, 1, 0.005, 30);
        this.camera.position.set(0, 1.02, 2.55);

        this.controls = new OrbitControls(this.camera, this.canvas);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.085;
        this.controls.screenSpacePanning = true;
        this.controls.zoomToCursor = true;
        this.controls.minDistance = 0.015;
        this.controls.maxDistance = 6.2;
        this.controls.rotateSpeed = 0.85;
        this.controls.zoomSpeed = 1.15;
        this.controls.panSpeed = 0.85;
        this.controls.target.set(0, 0.92, 0);

        // Rule 20: Studio 3-point lighting (Key, Fill, Rim) + Hemisphere fill + Soft Contact Shadow
        const hemi = new THREE.HemisphereLight(0xdce6f2, 0x161c24, 0.52);
        this.scene.add(hemi);

        this.keyLight = new THREE.DirectionalLight(0xfff7ec, 2.15);
        this.keyLight.position.set(2.2, 3.1, 2.7);
        this.scene.add(this.keyLight);

        const fillLight = new THREE.DirectionalLight(0xd4e5f7, 1.05);
        fillLight.position.set(-2.5, 1.3, 2.0);
        this.scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xc4e0ff, 1.30);
        rimLight.position.set(-0.6, 2.5, -2.9);
        this.scene.add(rimLight);

        this.rootGroup = new THREE.Group();
        this.rootGroup.name = 'AnatomeX_BodyRoot';
        this.scene.add(this.rootGroup);

        for (const sys of SYSTEM_DEFINITIONS) {
            const g = new THREE.Group();
            g.name = `system_${sys.slug}`;
            g.visible = false;
            this.rootGroup.add(g);
            this.systemGroups.set(sys.slug, g);
            this.systemStates.set(sys.slug, {
                loadedQuality: null,
                loading: false,
                visible: false,
                xray: false,
                layerOpacity: 1.0
            });
        }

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
        const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
        grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
        grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.24)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const tex = new THREE.CanvasTexture(c);
        const geo = new THREE.PlaneGeometry(0.95, 0.72);
        const mat = new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            depthWrite: false,
            opacity: 0.85
        });
        this.contactShadowMesh = new THREE.Mesh(geo, mat);
        this.contactShadowMesh.rotation.x = -Math.PI / 2;
        this.contactShadowMesh.position.set(0, -0.004, 0);
        this.scene.add(this.contactShadowMesh);
    }

    _createScalpelGizmo() {
        const ringGeo = new THREE.RingGeometry(0.48, 0.492, 64);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0x28b5aa,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.65,
            depthWrite: false
        });
        const fillGeo = new THREE.CircleGeometry(0.48, 64);
        const fillMat = new THREE.MeshBasicMaterial({
            color: 0x28b5aa,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.05,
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

        this.canvas.addEventListener('pointerdown', (e) => {
            this._pointerDownPos.x = e.clientX;
            this._pointerDownPos.y = e.clientY;
            if (this._cameraFlight) {
                this._cameraFlight = null;
            }
        });

        this.canvas.addEventListener('pointermove', (e) => {
            if (e.buttons !== 0) return;
            this._handleHover(e);
        });

        this.canvas.addEventListener('pointerleave', () => {
            if (this.hoveredMeshKey && this.hoveredMeshKey !== this.selectedMeshKey) {
                this._clearHighlight(this.hoveredMeshKey);
            }
            this.hoveredMeshKey = null;
            this.canvas.style.cursor = 'grab';
            this.onHover(null);
        });

        this.canvas.addEventListener('pointerup', (e) => {
            if (e.button !== 0) return;
            const moved = Math.hypot(
                e.clientX - this._pointerDownPos.x,
                e.clientY - this._pointerDownPos.y
            );
            if (moved > 5) return;
            this._handleClick(e);
        });
    }

    resize() {
        const parent = this.canvas.parentElement;
        if (!parent) return;
        const w = Math.max(1, parent.clientWidth);
        const h = Math.max(1, parent.clientHeight);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
    }

    /**
     * Rule 47 & 49: Load low-detail model first with byte progress, then swap in higher detail smoothly.
     */
    async loadSystem(systemSlug, requestedQuality = this.quality, { progressive = true, trackInitial = false } = {}) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return;

        state.visible = true;
        const sysGroup = this.systemGroups.get(systemSlug);
        sysGroup.visible = true;

        if (state.loadedQuality === requestedQuality) {
            return;
        }

        // Rule 49: Stream 'low' first if target is medium/high and system has nothing mounted yet
        if (progressive && !state.loadedQuality && requestedQuality !== 'low') {
            await this._fetchAndMountGLB(systemSlug, 'low', { isPreview: true, trackInitial });
            // Background upgrade to requested quality without blocking interaction
            this._fetchAndMountGLB(systemSlug, requestedQuality, { isPreview: false, trackInitial: false }).catch((err) => {
                console.warn(`Background LOD upgrade failed for ${systemSlug}:`, err);
            });
            return;
        }

        await this._fetchAndMountGLB(systemSlug, requestedQuality, { isPreview: false, trackInitial });
    }

    async _fetchAndMountGLB(systemSlug, qualityTier, { isPreview = false, trackInitial = false } = {}) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return;

        state.loading = true;
        const sysDef = SYSTEM_DEFINITIONS.find((s) => s.slug === systemSlug);
        const sysLabel = sysDef ? sysDef.name : systemSlug;
        const url = `./assets/models/${qualityTier}/${systemSlug}.glb?v=${ASSET_BUILD}`;

        this.onProgress({
            active: true,
            systemSlug,
            systemName: sysLabel,
            quality: qualityTier,
            isPreview,
            loadedBytes: 0,
            totalBytes: 0,
            percent: 4
        });

        try {
            const gltf = await new Promise((resolve, reject) => {
                this.gltfLoader.load(
                    url,
                    (res) => resolve(res),
                    (evt) => {
                        const loaded = evt.loaded || 0;
                        const total = evt.total || 0;
                        const pct = total > 0 ? Math.min(98, Math.round((loaded / total) * 100)) : 55;
                        this.onProgress({
                            active: true,
                            systemSlug,
                            systemName: sysLabel,
                            quality: qualityTier,
                            isPreview,
                            loadedBytes: loaded,
                            totalBytes: total,
                            percent: pct
                        });
                    },
                    (err) => reject(err)
                );
            });

            // Measure transferred byte count from PerformanceResourceTiming if available
            const entries = performance.getEntriesByName(new URL(url, window.location.href).href);
            const lastPerf = entries[entries.length - 1];
            const byteSize = lastPerf ? (lastPerf.encodedBodySize || lastPerf.transferSize || 0) : 0;
            if (trackInitial && byteSize > 0) {
                this.initialLoadBytes += byteSize;
            }

            this._mountSystemScene(systemSlug, qualityTier, gltf.scene);

            this.onProgress({
                active: false,
                systemSlug,
                systemName: sysLabel,
                quality: qualityTier,
                isPreview,
                loadedBytes: byteSize,
                totalBytes: byteSize,
                percent: 100
            });
        } catch (err) {
            state.loading = false;
            this.onProgress({
                active: false,
                error: `Failed to load ${sysLabel} (${qualityTier}).`,
                systemSlug,
                systemName: sysLabel
            });
            throw err;
        }
    }

    _mountSystemScene(systemSlug, qualityTier, loadedRoot) {
        const sysGroup = this.systemGroups.get(systemSlug);
        const state = this.systemStates.get(systemSlug);

        // Remove previous LOD meshes for this system from registry
        for (const [key, entry] of this.meshRegistry.entries()) {
            if (entry.systemSlug === systemSlug) {
                this.meshRegistry.delete(key);
            }
        }
        while (sysGroup.children.length > 0) {
            const child = sysGroup.children[0];
            sysGroup.remove(child);
        }

        // Extract every individual named anatomical mesh preserving exact world transform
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
            if (mesh.parent) {
                mesh.parent.remove(mesh);
            }
            worldMat.decompose(mesh.position, mesh.quaternion, mesh.scale);
            mesh.updateMatrixWorld(true);

            computeAnatomicalUVs(mesh.geometry);
            mesh.geometry.computeBoundingBox();
            mesh.geometry.computeBoundingSphere();

            // Strip Blender curve-conversion duplicate suffix (.001 / 001) so meshKey matches structures_meta & MySQL 1:1
            const rawName = (mesh.name || 'Structure').replace(/\.?00[1-9]$/, '');
            const meshKey = rawName;
            const tissueType = this.materials.classifyTissue(systemSlug, rawName);
            const baseMat = this.materials.getBaseMaterial(tissueType);

            mesh.material = state.xray ? this.materials.getXRayMaterial(systemSlug) : baseMat;
            mesh.castShadow = false;
            mesh.receiveShadow = false;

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
                tissueType,
                baseMaterial: baseMat,
                displayName: this._lookupDisplayName ? this._lookupDisplayName(meshKey, rawName) : formatReadableMeshName(rawName),
                restPosition,
                restCenter,
                worldRadius: Math.max(0.003, worldSphere.radius),
                systemVisible: state.visible,
                isXRay: state.xray,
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
                this._frameInitialBody();
            } else {
                this.bodyBounds.union(sysBounds);
            }
            const center = new THREE.Vector3();
            this.bodyBounds.getCenter(center);
            this.contactShadowMesh.position.set(center.x, this.bodyBounds.min.y - 0.006, center.z);
        }

        state.loadedQuality = qualityTier;
        state.loading = false;
        sysGroup.visible = state.visible;

        this._rebuildPickableList();

        // Re-apply active selection highlight, explode offsets, and layer peel if active
        if (this.selectedMeshKey && this.meshRegistry.has(this.selectedMeshKey)) {
            this._applyHighlight(this.selectedMeshKey, 'selected');
        }
        if (this.explodeAmount > 0) {
            this.setExplode(this.explodeAmount, this.explodeRegion);
        }
        if (this.layerPeel > 0) {
            this._applyLayerPeelVisibility();
        }
    }

    setDisplayNameResolver(fn) {
        this._lookupDisplayName = fn;
        for (const entry of this.meshRegistry.values()) {
            entry.displayName = fn(entry.meshKey, entry.meshKey);
        }
    }

    _frameInitialBody() {
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        this.bodyBounds.getCenter(center);
        this.bodyBounds.getSize(size);

        const maxDim = Math.max(size.x, size.y, size.z, 0.5);
        const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
        const dist = (maxDim * 0.635) / Math.tan(fovRad * 0.5);

        this.controls.minDistance = Math.max(0.01, maxDim * 0.008);
        this.controls.maxDistance = Math.max(8.0, dist * 3.0);

        // Shift target slightly downward so standing feet stay comfortably clear of the bottom floating tool dock
        this.controls.target.set(center.x, center.y - size.y * 0.045, center.z);
        // In glTF Y-up from Z-Anatomy, +Z is Anterior (Sternum / Face) and -Z is Posterior (Spine / Coccyx)
        this.camera.position.set(center.x, center.y + size.y * 0.015, center.z + dist * 1.06);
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

    _rebuildPickableList() {
        this.pickableMeshes = [];
        for (const entry of this.meshRegistry.values()) {
            const st = this.systemStates.get(entry.systemSlug);
            entry.systemVisible = Boolean(st && st.visible);
            entry.isXRay = Boolean(st && st.xray);
            if (entry.systemVisible && entry.mesh.visible) {
                this.pickableMeshes.push(entry.mesh);
            }
        }
    }

    async setSystemVisibility(systemSlug, visible) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return;

        if (this.isolatedSystem && this.isolatedSystem !== systemSlug && visible) {
            this.isolatedSystem = null;
            this._preIsolateVisibility = null;
        }

        state.visible = Boolean(visible);
        const group = this.systemGroups.get(systemSlug);
        if (group) group.visible = state.visible;

        if (state.visible && !state.loadedQuality && !state.loading) {
            await this.loadSystem(systemSlug, this.quality);
        }
        this._rebuildPickableList();
    }

    async toggleIsolateSystem(systemSlug) {
        if (this.isolatedSystem === systemSlug) {
            // Restore prior visibility state
            this.isolatedSystem = null;
            if (this._preIsolateVisibility) {
                for (const [slug, wasVis] of this._preIsolateVisibility.entries()) {
                    const st = this.systemStates.get(slug);
                    const grp = this.systemGroups.get(slug);
                    if (st && grp) {
                        st.visible = wasVis;
                        grp.visible = wasVis;
                    }
                }
            }
            this._preIsolateVisibility = null;
            this._rebuildPickableList();
            return null;
        }

        if (!this._preIsolateVisibility) {
            this._preIsolateVisibility = new Map();
            for (const [slug, st] of this.systemStates.entries()) {
                this._preIsolateVisibility.set(slug, st.visible);
            }
        }

        this.isolatedSystem = systemSlug;
        for (const [slug, st] of this.systemStates.entries()) {
            const isTarget = slug === systemSlug;
            st.visible = isTarget;
            if (isTarget) st.xray = false;
            const grp = this.systemGroups.get(slug);
            if (grp) grp.visible = isTarget;
            this._refreshSystemMaterials(slug);
        }

        const targetState = this.systemStates.get(systemSlug);
        if (targetState && !targetState.loadedQuality && !targetState.loading) {
            await this.loadSystem(systemSlug, this.quality);
        }
        this._rebuildPickableList();
        return systemSlug;
    }

    async toggleSystemXRay(systemSlug) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return false;
        if (!state.visible) {
            await this.setSystemVisibility(systemSlug, true);
        }
        state.xray = !state.xray;
        this._refreshSystemMaterials(systemSlug);
        this._rebuildPickableList();
        return state.xray;
    }

    _refreshSystemMaterials(systemSlug) {
        const state = this.systemStates.get(systemSlug);
        if (!state) return;
        for (const entry of this.meshRegistry.values()) {
            if (entry.systemSlug !== systemSlug) continue;
            entry.isXRay = state.xray;
            if (entry.meshKey === this.selectedMeshKey) {
                entry.mesh.material = this.materials.createHighlightMaterial(entry.baseMaterial, 'selected');
            } else if (state.xray) {
                entry.mesh.material = this.materials.getXRayMaterial(systemSlug);
            } else {
                entry.mesh.material = entry.baseMaterial;
            }
        }
    }

    async setQuality(newQuality) {
        if (!['low', 'medium', 'high'].includes(newQuality) || newQuality === this.quality) return;
        this.quality = newQuality;
        const visibleLoaded = [];
        for (const [slug, st] of this.systemStates.entries()) {
            if (st.visible && st.loadedQuality && st.loadedQuality !== newQuality) {
                visibleLoaded.push(slug);
            }
        }
        for (const slug of visibleLoaded) {
            await this._fetchAndMountGLB(slug, newQuality, { isPreview: false });
        }
    }

    /**
     * Rule 23: Layer depth slider — peel smoothly from Skin (0) -> Muscles (33) -> Organs/Vessels (66) -> Skeleton (100).
     */
    async setLayerDepth(percent0to100, autoLoadLayers = false) {
        this.layerPeel = Math.max(0, Math.min(100, Number(percent0to100) || 0));

        if (autoLoadLayers) {
            const needed = ['skeleton'];
            if (this.layerPeel < 28) needed.push('skin', 'muscles');
            else if (this.layerPeel < 58) needed.push('muscles', 'cardiovascular', 'respiratory', 'digestive');
            else if (this.layerPeel < 86) needed.push('cardiovascular', 'respiratory', 'digestive', 'urinary');

            for (const slug of needed) {
                const st = this.systemStates.get(slug);
                if (st && !st.loadedQuality && !st.loading) {
                    await this.loadSystem(slug, this.quality);
                } else if (st && !st.visible) {
                    st.visible = true;
                    this.systemGroups.get(slug).visible = true;
                }
            }
        }

        this._applyLayerPeelVisibility();
    }

    _applyLayerPeelVisibility() {
        const p = this.layerPeel;
        // Layer bands:
        // 0: skin (peels out between 5 and 25)
        // 1: muscles (peels out between 25 and 55)
        // 2: vessels, nerves, lymphatic (peels out between 58 and 82)
        // 3: respiratory, digestive, urinary organs (peels out between 65 and 90)
        // 4: skeleton (always visible through 100)
        const thresholds = {
            skin: 22,
            muscles: 52,
            lymphatic: 76,
            nervous: 80,
            cardiovascular: 84,
            respiratory: 88,
            digestive: 90,
            urinary: 92,
            skeleton: 105
        };

        for (const [slug, st] of this.systemStates.entries()) {
            if (!st.loadedQuality) continue;
            const grp = this.systemGroups.get(slug);
            if (!grp) continue;

            if (p === 0) {
                grp.visible = st.visible;
                if (!st.xray) this._refreshSystemMaterials(slug);
                continue;
            }

            const cutoff = thresholds[slug] ?? 85;
            const xrayBandStart = cutoff - 14;

            if (!st.visible) {
                grp.visible = false;
            } else if (p >= cutoff) {
                grp.visible = false;
            } else if (p >= xrayBandStart && slug !== 'skeleton') {
                grp.visible = true;
                for (const entry of this.meshRegistry.values()) {
                    if (entry.systemSlug === slug && entry.meshKey !== this.selectedMeshKey) {
                        entry.mesh.material = this.materials.getXRayMaterial(slug);
                        entry.isXRay = true;
                    }
                }
            } else {
                grp.visible = true;
                this._refreshSystemMaterials(slug);
            }
        }
        this._rebuildPickableList();
    }

    /**
     * Rule 28: Movable Scalpel Cross-Section Plane
     */
    setScalpel({ enabled, axis, offset, inverted }) {
        if (typeof enabled === 'boolean') this.scalpelState.enabled = enabled;
        if (axis) this.scalpelState.axis = axis;
        if (typeof offset === 'number') this.scalpelState.offset = Math.max(-1, Math.min(1, offset));
        if (typeof inverted === 'boolean') this.scalpelState.inverted = inverted;

        if (!this.scalpelState.enabled) {
            this.activeClippingPlanes = [];
            this.materials.setClippingPlanes([]);
            this.scalpelGizmo.visible = false;
            return;
        }

        const min = this.bodyBounds.min;
        const max = this.bodyBounds.max;
        const center = new THREE.Vector3();
        this.bodyBounds.getCenter(center);

        const t = (this.scalpelState.offset + 1) * 0.5; // 0..1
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
    }

    /**
     * Rule 29: Regional Explode View that separates and reassembles anatomical regions.
     */
    setExplode(amount0to1, region = this.explodeRegion) {
        this.explodeAmount = Math.max(0, Math.min(1, Number(amount0to1) || 0));
        this.explodeRegion = region || 'all';

        if (this.explodeAmount === 0) {
            for (const entry of this.meshRegistry.values()) {
                entry.mesh.position.copy(entry.restPosition);
            }
            return;
        }

        // Compute centroid of matching visible structures
        const matching = [];
        const centroid = new THREE.Vector3();
        for (const entry of this.meshRegistry.values()) {
            if (!entry.systemVisible) continue;
            const c = entry.restCenter;
            let inRegion = true;
            if (this.explodeRegion === 'head') inRegion = c.y >= 1.42;
            else if (this.explodeRegion === 'thorax') inRegion = c.y >= 1.08 && c.y < 1.42 && Math.abs(c.x) < 0.22;
            else if (this.explodeRegion === 'abdomen') inRegion = c.y >= 0.78 && c.y < 1.12 && Math.abs(c.x) < 0.22;
            else if (this.explodeRegion === 'upper_limb') inRegion = Math.abs(c.x) >= 0.20 && c.y >= 0.72;
            else if (this.explodeRegion === 'lower_limb') inRegion = c.y < 0.80;

            if (inRegion) {
                matching.push(entry);
                centroid.add(c);
            } else {
                entry.mesh.position.copy(entry.restPosition);
            }
        }

        if (matching.length === 0) return;
        centroid.divideScalar(matching.length);

        const maxDisp = this.explodeRegion === 'head' ? 0.24 : 0.42;
        const dir = new THREE.Vector3();

        for (const entry of matching) {
            dir.subVectors(entry.restCenter, centroid);
            const dist = dir.length();
            if (dist < 0.0005) {
                dir.set(0, 0.05, -0.05);
            } else {
                dir.normalize();
            }
            // Scale radial displacement smoothly by normalized distance from regional core
            const factor = this.explodeAmount * maxDisp * (0.35 + Math.min(1.1, dist * 3.2));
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

        // Filter out intersections clipped away by scalpel plane, prioritizing non-X-ray meshes
        let fallbackXRayHit = null;
        for (const hit of hits) {
            if (this.activeClippingPlanes.length > 0) {
                if (this.activeClippingPlanes[0].distanceToPoint(hit.point) < 0) {
                    continue;
                }
            }
            const mk = hit.object.userData.meshKey;
            const entry = this.meshRegistry.get(mk);
            if (!entry) continue;
            if (!entry.isXRay) {
                return entry;
            }
            if (!fallbackXRayHit) {
                fallbackXRayHit = entry;
            }
        }
        return fallbackXRayHit;
    }

    _handleHover(e) {
        const entry = this._raycastVisible(e.clientX, e.clientY);
        const nextKey = entry ? entry.meshKey : null;
        if (nextKey === this.hoveredMeshKey) return;

        if (this.hoveredMeshKey && this.hoveredMeshKey !== this.selectedMeshKey) {
            this._clearHighlight(this.hoveredMeshKey);
        }
        this.hoveredMeshKey = nextKey;
        this.canvas.style.cursor = nextKey ? 'pointer' : 'grab';

        if (nextKey && nextKey !== this.selectedMeshKey) {
            this._applyHighlight(nextKey, 'hover');
        }
        this.onHover(entry ? { meshKey: entry.meshKey, displayName: entry.displayName, systemSlug: entry.systemSlug } : null, e);
    }

    _handleClick(e) {
        const entry = this._raycastVisible(e.clientX, e.clientY);
        if (this.quizActive && this.onQuizPick) {
            if (entry) {
                this.onQuizPick(entry);
            }
            return;
        }

        if (!entry) {
            this.clearSelection();
            return;
        }
        this.selectStructure(entry.meshKey, { fly: true, notify: true });
    }

    _applyHighlight(meshKey, mode = 'selected') {
        const entry = this.meshRegistry.get(meshKey);
        if (!entry) return;
        entry.mesh.material = this.materials.createHighlightMaterial(entry.baseMaterial, mode);
    }

    _clearHighlight(meshKey) {
        const entry = this.meshRegistry.get(meshKey);
        if (!entry) return;
        const st = this.systemStates.get(entry.systemSlug);
        entry.mesh.material = st && st.xray
            ? this.materials.getXRayMaterial(entry.systemSlug)
            : entry.baseMaterial;
    }

    flashQuizFeedback(meshKey, isCorrect) {
        this._applyHighlight(meshKey, isCorrect ? 'quiz_correct' : 'quiz_wrong');
        setTimeout(() => {
            if (this.selectedMeshKey !== meshKey) {
                this._clearHighlight(meshKey);
            }
        }, 700);
    }

    clearSelection(notify = true) {
        if (this.selectedMeshKey) {
            this._clearHighlight(this.selectedMeshKey);
            this.selectedMeshKey = null;
        }
        if (notify) {
            this.onSelect(null);
        }
    }

    async selectStructure(meshKey, { fly = true, notify = true, systemHint = null } = {}) {
        if (!this.meshRegistry.has(meshKey) && systemHint) {
            await this.setSystemVisibility(systemHint, true);
        }

        let entry = this.meshRegistry.get(meshKey);
        if (!entry) {
            // Try case-insensitive or base-name match (e.g. from search or journey stop)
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

        // Ensure its system is visible
        const st = this.systemStates.get(entry.systemSlug);
        if (st && !st.visible) {
            await this.setSystemVisibility(entry.systemSlug, true);
        }
        entry.mesh.visible = true;

        if (this.selectedMeshKey && this.selectedMeshKey !== entry.meshKey) {
            this._clearHighlight(this.selectedMeshKey);
        }
        this.selectedMeshKey = entry.meshKey;
        this._applyHighlight(entry.meshKey, 'selected');

        if (fly) {
            this.flyToEntry(entry);
        }
        if (notify) {
            this.onSelect(entry);
        }
        return true;
    }

    flyToEntry(entry) {
        const target = entry.getWorldCenter().clone();
        const radius = Math.max(0.025, entry.worldRadius);
        const viewDist = Math.max(0.11, Math.min(2.3, radius * 3.4));

        // Maintain user's general azimuth while elevating slightly for unobstructed clinical framing
        const currentDir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
        if (currentDir.lengthSq() < 0.0001) {
            currentDir.set(0, 0.15, 1);
        }
        currentDir.normalize();
        currentDir.y = THREE.MathUtils.clamp(currentDir.y, -0.25, 0.42);
        currentDir.normalize();

        const destPos = target.clone().addScaledVector(currentDir, viewDist);
        this.flyToPosition(destPos, target);
    }

    flyToPosition(destPosition, destTarget, durationMs = 380) {
        if (this.reducedMotion || durationMs <= 10) {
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

    restoreCameraSnapshot(snap) {
        if (!snap || !Array.isArray(snap.pos) || !Array.isArray(snap.target)) return;
        const pos = new THREE.Vector3().fromArray(snap.pos);
        const target = new THREE.Vector3().fromArray(snap.target);
        this.flyToPosition(pos, target);
    }

    /**
     * Rule 22: Dynamically adapt camera near/far planes to target distance so zooming down
     * to millimeter structures never clips through the model or causes z-fighting.
     */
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
        let lastCamSig = '';
        let lastLabelTime = 0;

        const tick = (now) => {
            requestAnimationFrame(tick);

            if (this._cameraFlight) {
                const f = this._cameraFlight;
                const elapsed = now - f.startTime;
                const t = Math.min(1, elapsed / f.duration);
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
                const p = this.camera.position;
                const t = this.controls.target;
                const camSig = `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}|${t.x.toFixed(3)},${t.y.toFixed(3)}|${this.selectedMeshKey}|${this.pickableMeshes.length}|${this.explodeAmount}`;
                if (camSig !== lastCamSig && now - lastLabelTime >= 42) {
                    lastCamSig = camSig;
                    lastLabelTime = now;
                    this.labelManager.update();
                }
            }

            this.renderer.render(this.scene, this.camera);

            this._fpsFrames++;
            if (now - this._fpsLastTime >= 1000) {
                this.currentFps = Math.round((this._fpsFrames * 1000) / (now - this._fpsLastTime));
                this._fpsFrames = 0;
                this._fpsLastTime = now;
                this.onFpsUpdate(this.currentFps);
            }
        };
        requestAnimationFrame(tick);
    }
}
