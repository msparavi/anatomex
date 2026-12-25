/**
 * AnatomeX Smart 3D Leader-Line Label Engine
 * Rule 26: Smart 3D labels with leader lines that never overlap, shown by zoom level.
 */

import * as THREE from 'three';

export class SmartLabelManager {
    constructor(viewer, containerEl, svgEl, onSelectStructure) {
        this.viewer = viewer;
        this.container = containerEl;
        this.svg = svgEl;
        this.onSelect = onSelectStructure;
        this.enabled = true;

        this.pool = [];
        this.linePool = [];
        this.dotPool = [];
        this.maxPool = 18;

        this._projVec = new THREE.Vector3();
        this._camPos = new THREE.Vector3();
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
            btn.className = 'spatial-label';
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

            const path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
            path.setAttribute('class', 'spatial-leader-line');
            path.style.display = 'none';
            this.svg.appendChild(path);
            this.linePool.push(path);

            const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            dot.setAttribute('class', 'spatial-leader-dot');
            dot.setAttribute('r', '2.6');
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

        const camera = this.viewer.camera;
        const rect = this.viewer.canvas.getBoundingClientRect();
        const width = rect.width;
        const height = rect.height;
        if (width < 100 || height < 100) return;

        this._camPos.copy(camera.position);
        const distToTarget = this._camPos.distanceTo(this.viewer.controls.target);

        // Zoom-level thresholds: macro -> regional -> micro
        let minRadius = 0.085;
        let maxLabels = 8;
        if (distToTarget < 1.35 && distToTarget >= 0.55) {
            minRadius = 0.032;
            maxLabels = 12;
        } else if (distToTarget < 0.55 && distToTarget >= 0.22) {
            minRadius = 0.011;
            maxLabels = 14;
        } else if (distToTarget < 0.22) {
            minRadius = 0.002;
            maxLabels = 16;
        }

        if (width < 640) {
            maxLabels = Math.min(maxLabels, 6);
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
            const radius = entry.worldRadius;
            const isSelected = entry.meshKey === selectedKey;

            if (!isSelected && radius < minRadius) continue;

            // Skip structures clipped away by scalpel plane
            if (clipPlanes.length > 0 && clipPlanes[0].distanceToPoint(center) < 0) {
                continue;
            }

            if (!this._frustum.containsPoint(center)) continue;

            const camDist = this._camPos.distanceTo(center);
            if (!isSelected && camDist > distToTarget * 1.65) continue;

            this._projVec.copy(center).project(camera);
            if (this._projVec.z < -1 || this._projVec.z > 0.995) continue;

            const sx = (this._projVec.x * 0.5 + 0.5) * width;
            const sy = (-this._projVec.y * 0.5 + 0.5) * height;

            // Keep anchors inside safe viewport margins
            if (sx < 56 || sx > width - 56 || sy < 56 || sy > height - 56) continue;

            // Priority favors selected item, proximity to view center, and anatomical prominence
            const centerBias = 1 - Math.min(1, Math.hypot(this._projVec.x, this._projVec.y));
            const priority = (isSelected ? 1000 : 0) + radius * 18 + centerBias * 3.5 - camDist * 0.6;

            candidates.push({
                meshKey: entry.meshKey,
                label: entry.displayName,
                isSelected,
                sx,
                sy,
                priority
            });
        }

        candidates.sort((a, b) => b.priority - a.priority);

        // Balance bilateral structures across left and right outer columns so labels frame both sides symmetrically
        const seenNames = new Map();
        const filtered = [];
        let preferPositiveX = false;
        for (const c of candidates) {
            const baseName = c.label.replace(/\s+\((left|right)\)$/i, '').toLowerCase();
            if (!c.isSelected && seenNames.has(baseName)) {
                const prevIdx = seenNames.get(baseName);
                const prev = filtered[prevIdx];
                const prevRight = prev.sx >= width * 0.5;
                const currRight = c.sx >= width * 0.5;
                if (currRight === prev.wantRight && prevRight !== prev.wantRight) {
                    filtered[prevIdx] = { ...c, wantRight: prev.wantRight };
                }
                continue;
            }
            const idx = filtered.length;
            seenNames.set(baseName, idx);
            filtered.push({ ...c, wantRight: preferPositiveX });
            preferPositiveX = !preferPositiveX;
            if (filtered.length >= maxLabels * 2) break;
        }

        const placedBoxes = [];
        const marginPad = 8;
        let used = 0;

        // Reserve UI HUD exclusion margins and project body silhouette X-columns so labels sit cleanly outside the body
        const minX = width > 1024 ? 18 : 10;
        const maxX = width > 1024 ? width - 18 : width - 10;
        const minY = 58;
        const maxY = height - 88;

        let silhouetteLeftX = width * 0.36;
        let silhouetteRightX = width * 0.64;
        if (this.viewer.boundsInitialized && distToTarget >= 0.85) {
            const bb = this.viewer.bodyBounds;
            const midY = (bb.min.y + bb.max.y) * 0.5;
            const midZ = (bb.min.z + bb.max.z) * 0.5;
            this._projVec.set(bb.min.x, midY, midZ).project(camera);
            const xA = (this._projVec.x * 0.5 + 0.5) * width;
            this._projVec.set(bb.max.x, midY, midZ).project(camera);
            const xB = (this._projVec.x * 0.5 + 0.5) * width;
            silhouetteLeftX = Math.min(xA, xB) - 18;
            silhouetteRightX = Math.max(xA, xB) + 18;
        }

        for (const c of filtered) {
            if (used >= maxLabels || used >= this.maxPool) break;

            // Reject anchors clustered too tightly to already-labeled anchors
            let anchorTooClose = false;
            for (const pb of placedBoxes) {
                if (!c.isSelected && Math.hypot(c.sx - pb.ax, c.sy - pb.ay) < 34) {
                    anchorTooClose = true;
                    break;
                }
            }
            if (anchorTooClose) continue;

            const estWidth = Math.min(188, Math.max(84, c.label.length * 6.8 + 22));
            const estHeight = 26;
            const pushRight = c.sx >= width * 0.5;

            let targetLeftX;
            if (distToTarget >= 0.85) {
                targetLeftX = pushRight
                    ? Math.max(c.sx + 38, silhouetteRightX)
                    : Math.min(c.sx - 38 - estWidth, silhouetteLeftX - estWidth);
            } else {
                targetLeftX = pushRight ? c.sx + 46 : c.sx - (46 + estWidth);
            }

            // Try 5 vertical offsets to find a zero-overlap slot
            const yOffsets = [0, -26, 26, -52, 52];
            let chosenBox = null;

            for (const dy of yOffsets) {
                const lx = Math.max(minX, Math.min(maxX - estWidth, targetLeftX));
                const ly = Math.max(minY, Math.min(maxY - estHeight, c.sy - estHeight * 0.5 + dy));

                const box = {
                    x1: lx - marginPad,
                    y1: ly - marginPad,
                    x2: lx + estWidth + marginPad,
                    y2: ly + estHeight + marginPad,
                    lx,
                    ly,
                    w: estWidth,
                    h: estHeight,
                    ax: c.sx,
                    ay: c.sy,
                    pushRight
                };

                // Also ensure label box doesn't cover its own or existing 3D anchor dots
                let overlaps = false;
                if (c.sx >= box.x1 && c.sx <= box.x2 && c.sy >= box.y1 && c.sy <= box.y2) {
                    overlaps = true;
                }
                if (!overlaps) {
                    for (const existing of placedBoxes) {
                        const rectHit = !(
                            box.x2 < existing.x1 ||
                            box.x1 > existing.x2 ||
                            box.y2 < existing.y1 ||
                            box.y1 > existing.y2
                        );
                        if (rectHit) {
                            overlaps = true;
                            break;
                        }
                    }
                }

                if (!overlaps) {
                    chosenBox = box;
                    break;
                }
            }

            if (!chosenBox) continue;

            placedBoxes.push(chosenBox);

            const btn = this.pool[used];
            btn.dataset.meshKey = c.meshKey;
            btn.textContent = c.label;
            btn.classList.toggle('is-selected', c.isSelected);
            btn.style.display = 'inline-flex';
            btn.style.width = `${Math.round(chosenBox.w)}px`;
            btn.style.transform = `translate3d(${Math.round(chosenBox.lx)}px, ${Math.round(chosenBox.ly)}px, 0)`;

            const attachX = chosenBox.pushRight ? chosenBox.lx : chosenBox.lx + chosenBox.w;
            const attachY = chosenBox.ly + chosenBox.h * 0.5;
            const elbowX = chosenBox.pushRight ? attachX - 14 : attachX + 14;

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
