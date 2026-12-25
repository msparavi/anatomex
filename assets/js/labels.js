/**
 * AnatomeX Anti-Jump Spatial Label Engine
 * Rules 49 & 50:
 * - Labels never jump when the model turns: persistent side memory with wide center
 *   hysteresis (only switches side once anchor passes 10% beyond free-space center)
 *   and smooth exponential position interpolation.
 * - Hides labels for parts facing away from the camera.
 * - Shows at most 8 labels on PC and 4 labels on Phone.
 * - Strictly respects free-space panel/sheet insets so labels never cover panels.
 */

import * as THREE from 'three';

export class SmartLabelManager {
    constructor(viewer, containerEl, svgEl, onSelectStructure) {
        this.viewer = viewer;
        this.container = containerEl;
        this.svg = svgEl;
        this.onSelect = onSelectStructure;
        this.enabled = true;

        this.maxPool = 8;
        this.pool = [];
        this.linePool = [];
        this.dotPool = [];

        // Persistent state per meshKey -> { side: 'left'|'right', x: number, y: number, initialized: boolean }
        this.memory = new Map();

        this._projVec = new THREE.Vector3();
        this._camPos = new THREE.Vector3();
        this._outward = new THREE.Vector3();
        this._toCam = new THREE.Vector3();
        this._bodyCenter = new THREE.Vector3();
        this._frustum = new THREE.Frustum();
        this._projScreenMatrix = new THREE.Matrix4();

        this._initPool();
    }

    _initPool() {
        this.container.innerHTML = '';
        this.svg.innerHTML = '';

        for (let i = 0; i < this.maxPool; i++) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'stage-label';
            btn.style.display = 'none';
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const mk = btn.dataset.meshKey;
                if (mk && this.onSelect) {
                    this.onSelect(mk);
                }
            });
            this.container.appendChild(btn);
            this.pool.push(btn);

            const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
            line.setAttribute('class', 'stage-leader-line');
            line.style.display = 'none';
            this.svg.appendChild(line);
            this.linePool.push(line);

            const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            dot.setAttribute('class', 'stage-leader-dot');
            dot.setAttribute('r', '3');
            dot.style.display = 'none';
            this.svg.appendChild(dot);
            this.dotPool.push(dot);
        }
    }

    setEnabled(flag) {
        this.enabled = Boolean(flag);
        if (!this.enabled) {
            this.hideAll();
        }
    }

    resetMemory() {
        this.memory.clear();
    }

    hideAll() {
        for (let i = 0; i < this.maxPool; i++) {
            this.pool[i].style.display = 'none';
            this.linePool[i].style.display = 'none';
            this.dotPool[i].style.display = 'none';
        }
    }

    update() {
        if (!this.enabled || this.viewer.quizActive) {
            this.hideAll();
            return;
        }

        const rect = this.viewer.canvas.getBoundingClientRect();
        const width = rect.width;
        const height = rect.height;
        if (width < 120 || height < 120) return;

        const isPhone = width <= 900;
        // Rule 50: At most 8 on PC and 4 on phone
        const maxAllowed = isPhone ? 4 : 8;

        // Free-space bounds so labels NEVER cover open panels, top bar, bottom bar, or open sheets
        const insets = this.viewer.insets || { top: 64, bottom: 76, left: 0, right: 0 };
        const minX = insets.left + 16;
        const maxX = width - insets.right - 16;
        const minY = insets.top + 16;
        const maxY = height - Math.max(insets.bottom, 76) - 16;

        const freeW = maxX - minX;
        const freeH = maxY - minY;
        if (freeW < 150 || freeH < 120) {
            this.hideAll();
            return;
        }

        const freeCenterX = minX + freeW * 0.5;
        const camera = this.viewer.camera;
        this._camPos.copy(camera.position);
        const distToTarget = this._camPos.distanceTo(this.viewer.controls.target);

        this.viewer.bodyBounds.getCenter(this._bodyCenter);
        const bodySize = new THREE.Vector3();
        this.viewer.bodyBounds.getSize(bodySize);
        const modelScale = Math.max(0.4, Math.max(bodySize.x, bodySize.y, bodySize.z));

        let minRadius = modelScale * 0.048;
        if (distToTarget < modelScale * 0.85 && distToTarget >= modelScale * 0.35) {
            minRadius = modelScale * 0.018;
        } else if (distToTarget < modelScale * 0.35) {
            minRadius = modelScale * 0.003;
        }
        // Single-GLB cell models have only 8-9 parts, allow all visible parts up to maxAllowed
        if (this.viewer.meshRegistry.size <= 16) {
            minRadius = 0.0005;
        }

        this._projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this._frustum.setFromProjectionMatrix(this._projScreenMatrix);

        const candidates = [];
        const selectedKey = this.viewer.selectedMeshKey;
        const clipPlanes = this.viewer.activeClippingPlanes;

        for (const entry of this.viewer.meshRegistry.values()) {
            const mesh = entry.mesh;
            if (!mesh.visible || !entry.systemVisible || entry.isXRay) continue;

            const center = entry.getWorldCenter();
            const isSelected = entry.meshKey === selectedKey;

            if (!isSelected && entry.worldRadius < minRadius) continue;

            if (clipPlanes.length > 0 && clipPlanes[0].distanceToPoint(center) < 0) {
                continue;
            }

            if (!this._frustum.containsPoint(center)) continue;

            // Rule 50: Hide labels for parts facing away from the viewer (back hemisphere on Human Body)
            if (!isSelected && this.viewer.currentModelId === 'human_body') {
                this._outward.set(center.x - this._bodyCenter.x, (center.y - this._bodyCenter.y) * 0.12, center.z - this._bodyCenter.z);
                if (this._outward.lengthSq() > 0.0004) {
                    this._outward.normalize();
                    this._toCam.subVectors(this._camPos, center).normalize();
                    const facing = this._outward.dot(this._toCam);
                    if (facing < -0.22) {
                        continue;
                    }
                }
            }

            this._projVec.copy(center).project(camera);
            if (this._projVec.z < -1 || this._projVec.z > 0.995) continue;

            const sx = (this._projVec.x * 0.5 + 0.5) * width;
            const sy = (-this._projVec.y * 0.5 + 0.5) * height;

            if (sx < minX + 20 || sx > maxX - 20 || sy < minY + 14 || sy > maxY - 14) continue;

            const camDist = this._camPos.distanceTo(center);
            const normDx = (sx - freeCenterX) / (freeW * 0.5);
            const normDy = (sy - (minY + freeH * 0.5)) / (freeH * 0.5);
            const centerBias = 1 - Math.min(1, Math.hypot(normDx, normDy));

            // Slight bonus for already-visible labels so label membership doesn't flicker
            const wasActive = this.memory.has(entry.meshKey) && this.memory.get(entry.meshKey).activeFrame >= this._frameCounter - 2;
            const stabilityBonus = wasActive ? 1.4 : 0;

            const priority = (isSelected ? 1000 : 0) + (entry.worldRadius / modelScale) * 26 + centerBias * 3.0 + stabilityBonus - (camDist / modelScale) * 0.8;

            candidates.push({
                meshKey: entry.meshKey,
                label: entry.displayName,
                isSelected,
                sx,
                sy,
                priority
            });
        }

        this._frameCounter = (this._frameCounter || 0) + 1;
        candidates.sort((a, b) => b.priority - a.priority);

        // Deduplicate bilateral base names while balancing left and right sides
        const seenBase = new Set();
        const filtered = [];
        for (const c of candidates) {
            const base = c.label.replace(/\s+\((left|right)\)$/i, '').toLowerCase();
            if (!c.isSelected && seenBase.has(base)) continue;
            seenBase.add(base);
            filtered.push(c);
            if (filtered.length >= maxAllowed * 2) break;
        }

        // Compute outer silhouette columns in screen space when viewing whole model
        let silLeft = freeCenterX - freeW * 0.16;
        let silRight = freeCenterX + freeW * 0.16;
        if (this.viewer.boundsInitialized && distToTarget >= modelScale * 0.55) {
            const bb = this.viewer.bodyBounds;
            const midY = (bb.min.y + bb.max.y) * 0.5;
            const midZ = (bb.min.z + bb.max.z) * 0.5;
            this._projVec.set(bb.min.x, midY, midZ).project(camera);
            const xA = (this._projVec.x * 0.5 + 0.5) * width;
            this._projVec.set(bb.max.x, midY, midZ).project(camera);
            const xB = (this._projVec.x * 0.5 + 0.5) * width;
            silLeft = Math.max(minX + 110, Math.min(xA, xB) - 18);
            silRight = Math.min(maxX - 110, Math.max(xA, xB) + 18);
        }

        const placed = [];
        const pad = 10;
        let used = 0;

        for (const c of filtered) {
            if (used >= maxAllowed) break;

            const minAnchorSep = this.viewer.meshRegistry.size <= 16 ? 16 : 38;
            let tooCloseAnchor = false;
            for (const p of placed) {
                if (!c.isSelected && Math.hypot(c.sx - p.ax, c.sy - p.ay) < minAnchorSep) {
                    tooCloseAnchor = true;
                    break;
                }
            }
            if (tooCloseAnchor) continue;

            // Rule 49: Wide hysteresis band around freeCenterX so labels don't jump sides
            let mem = this.memory.get(c.meshKey);
            const hysteresisPx = Math.max(36, freeW * 0.095);
            let side;
            if (mem && mem.side) {
                if (mem.side === 'left' && c.sx > freeCenterX + hysteresisPx) {
                    side = 'right';
                } else if (mem.side === 'right' && c.sx < freeCenterX - hysteresisPx) {
                    side = 'left';
                } else {
                    side = mem.side;
                }
            } else {
                side = c.sx >= freeCenterX ? 'right' : 'left';
            }

            const pillW = Math.min(isPhone ? 164 : 244, Math.max(92, c.label.length * 8.1 + 26));
            const pillH = 32;
            const pushRight = side === 'right';

            let desiredX;
            if (distToTarget >= modelScale * 0.55 && !isPhone) {
                desiredX = pushRight
                    ? Math.max(c.sx + 36, silRight)
                    : Math.min(c.sx - 36 - pillW, silLeft - pillW);
            } else {
                desiredX = pushRight ? c.sx + 32 : c.sx - 32 - pillW;
            }

            const yTries = [0, -34, 34, -68, 68];
            let slot = null;

            for (const dy of yTries) {
                const lx = Math.max(minX, Math.min(maxX - pillW, desiredX));
                const ly = Math.max(minY, Math.min(maxY - pillH, c.sy - pillH * 0.5 + dy));

                const box = {
                    x1: lx - pad,
                    y1: ly - pad,
                    x2: lx + pillW + pad,
                    y2: ly + pillH + pad,
                    lx,
                    ly,
                    w: pillW,
                    h: pillH,
                    ax: c.sx,
                    ay: c.sy,
                    pushRight
                };

                let hit = c.sx >= box.x1 && c.sx <= box.x2 && c.sy >= box.y1 && c.sy <= box.y2;
                if (!hit) {
                    for (const ex of placed) {
                        if (!(box.x2 < ex.x1 || box.x1 > ex.x2 || box.y2 < ex.y1 || box.y1 > ex.y2)) {
                            hit = true;
                            break;
                        }
                    }
                }
                if (!hit) {
                    slot = box;
                    break;
                }
            }

            if (!slot) continue;

            // Smooth exponential glide so labels move fluidly without snapping
            if (!mem || Math.hypot(slot.lx - mem.x, slot.ly - mem.y) > 220) {
                mem = { side, x: slot.lx, y: slot.ly, activeFrame: this._frameCounter };
            } else {
                const alpha = this.viewer.reducedMotion ? 1.0 : 0.26;
                mem.side = side;
                mem.x = mem.x + (slot.lx - mem.x) * alpha;
                mem.y = mem.y + (slot.ly - mem.y) * alpha;
                mem.activeFrame = this._frameCounter;
            }
            this.memory.set(c.meshKey, mem);

            slot.lx = mem.x;
            slot.ly = mem.y;
            placed.push(slot);

            const btn = this.pool[used];
            btn.dataset.meshKey = c.meshKey;
            btn.textContent = c.label;
            btn.classList.toggle('is-selected', c.isSelected);
            btn.style.display = 'block';
            btn.style.width = `${Math.round(slot.w)}px`;
            btn.style.transform = `translate3d(${slot.lx.toFixed(1)}px, ${slot.ly.toFixed(1)}px, 0)`;

            const attachX = slot.pushRight ? slot.lx : slot.lx + slot.w;
            const attachY = slot.ly + slot.h * 0.5;
            const elbowX = slot.pushRight ? attachX - 14 : attachX + 14;

            const line = this.linePool[used];
            line.setAttribute(
                'points',
                `${c.sx.toFixed(1)},${c.sy.toFixed(1)} ${elbowX.toFixed(1)},${attachY.toFixed(1)} ${attachX.toFixed(1)},${attachY.toFixed(1)}`
            );
            line.classList.toggle('is-selected', c.isSelected);
            line.style.display = 'block';

            const dot = this.dotPool[used];
            dot.setAttribute('cx', c.sx.toFixed(1));
            dot.setAttribute('cy', c.sy.toFixed(1));
            dot.classList.toggle('is-selected', c.isSelected);
            dot.style.display = 'block';

            used++;
        }

        for (let i = used; i < this.maxPool; i++) {
            this.pool[i].style.display = 'none';
            this.linePool[i].style.display = 'none';
            this.dotPool[i].style.display = 'none';
        }
    }
}
