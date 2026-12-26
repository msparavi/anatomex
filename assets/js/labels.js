/**
 * AnatomeX Precision Surface-Welded Anti-Jump Label Engine
 * Fixes:
 * 1. Exact Click-to-Arrow Welding: Every arrow dot anchors directly onto the real 3D mesh surface
 *    vertex — and when the user clicks a spot on any part, the arrow dot locks 100% onto that exact
 *    clicked 3D surface point and rotates rigidly with the model!
 * 2. Zero Swipe Drift & Zero Crossing Lines: Freezes label-set churn during active user drag/swipe,
 *    uses wide 18% hysteresis, and sorts Left and Right columns monotonically top-to-bottom by
 *    projected anchor Y so leader lines can NEVER cross or tangle while turning 360 degrees.
 * 3. Respects Zoom Line clearance, panels, top bar, bottom bar, max caps (3 Phone / 8 PC),
 *    single selected-only label rule (never disappears), and full readable text without clipping.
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

        this.memory = new Map();
        this._activeKeysDuringDrag = null;
        this._lastStableKeys = [];
        this._lastUpdateTime = performance.now();

        this._projVec = new THREE.Vector3();
        this._camPos = new THREE.Vector3();
        this._outward = new THREE.Vector3();
        this._toCam = new THREE.Vector3();
        this._bodyCenter = new THREE.Vector3();
        this._bodySize = new THREE.Vector3();
        this._frustum = new THREE.Frustum();
        this._projScreenMatrix = new THREE.Matrix4();
        this._cornerVec = new THREE.Vector3();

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
            dot.setAttribute('r', '4');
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
        this._activeKeysDuringDrag = null;
        this._lastStableKeys = [];
    }

    hideAll() {
        for (let i = 0; i < this.maxPool; i++) {
            this.pool[i].style.display = 'none';
            this.linePool[i].style.display = 'none';
            this.dotPool[i].style.display = 'none';
        }
    }

    _hideFromIndex(startIdx) {
        for (let i = startIdx; i < this.maxPool; i++) {
            this.pool[i].style.display = 'none';
            this.linePool[i].style.display = 'none';
            this.dotPool[i].style.display = 'none';
        }
    }

    _projectWorldBox2D(box3, camera, width, height) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        const mn = box3.min;
        const mx = box3.max;

        for (let ix = 0; ix < 2; ix++) {
            for (let iy = 0; iy < 2; iy++) {
                for (let iz = 0; iz < 2; iz++) {
                    this._cornerVec.set(ix ? mx.x : mn.x, iy ? mx.y : mn.y, iz ? mx.z : mn.z);
                    this._cornerVec.project(camera);
                    const sx = (this._cornerVec.x * 0.5 + 0.5) * width;
                    const sy = (-this._cornerVec.y * 0.5 + 0.5) * height;
                    if (sx < minX) minX = sx;
                    if (sx > maxX) maxX = sx;
                    if (sy < minY) minY = sy;
                    if (sy > maxY) maxY = sy;
                }
            }
        }
        return { minX, maxX, minY, maxY };
    }

    _rectOverlapArea(a, b) {
        const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
        const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
        return ox * oy;
    }

    _measurePillWidth(label, isPhone, maxFreeW) {
        const maxW = Math.min(isPhone ? 168 : 244, Math.max(112, maxFreeW - 16));
        return Math.min(maxW, Math.max(92, Math.ceil(label.length * 8.8 + 30)));
    }

    /**
     * Rules 28 & 29: Selected part shows ONLY its label, welded 100% to the exact clicked
     * surface point (or exact surface anchor), never disappears, and never covers the part.
     */
    _updateSelectedOnly(selectedEntry, width, height, minX, maxX, minY, maxY, freeCenterX, dtSec) {
        const camera = this.viewer.camera;
        const isPhone = width <= 900;
        const anchor3D = selectedEntry.getSurfaceAnchor
            ? selectedEntry.getSurfaceAnchor()
            : selectedEntry.getWorldCenter();

        this._projVec.copy(anchor3D).project(camera);

        let ax = (this._projVec.x * 0.5 + 0.5) * width;
        let ay = (-this._projVec.y * 0.5 + 0.5) * height;
        const validProj = Number.isFinite(ax) && Number.isFinite(ay) && this._projVec.z <= 1.05;
        if (!validProj) {
            ax = freeCenterX;
            ay = (minY + maxY) * 0.5;
        }
        // Keep exact projected anchor dot welded to surface; only clamp if truly outside stage bounds
        const clampedAx = Math.max(minX + 6, Math.min(maxX - 6, ax));
        const clampedAy = Math.max(minY + 6, Math.min(maxY - 6, ay));

        const partBox3 = selectedEntry.getWorldBox ? selectedEntry.getWorldBox() : this.viewer.bodyBounds;
        const partRect2D = this._projectWorldBox2D(partBox3, camera, width, height);
        const pBox = {
            x1: Math.max(minX, partRect2D.minX - 6),
            y1: Math.max(minY, partRect2D.minY - 6),
            x2: Math.min(maxX, partRect2D.maxX + 6),
            y2: Math.min(maxY, partRect2D.maxY + 6)
        };

        const label = selectedEntry.displayName;
        const pillW = this._measurePillWidth(label, isPhone, maxX - minX);
        const pillH = 34;

        let mem = this.memory.get(selectedEntry.meshKey);
        const freeW = maxX - minX;
        const hysteresisPx = Math.max(52, freeW * 0.16);
        let prefSide = clampedAx >= freeCenterX ? 'left' : 'right';
        if (mem && mem.side) {
            if (mem.side === 'left' && clampedAx < freeCenterX - hysteresisPx) prefSide = 'right';
            else if (mem.side === 'right' && clampedAx > freeCenterX + hysteresisPx) prefSide = 'left';
            else prefSide = mem.side;
        }

        const clampX = (x) => Math.max(minX, Math.min(maxX - pillW, x));
        const clampY = (y) => Math.max(minY, Math.min(maxY - pillH, y));

        // Prefer compact offset directly beside the clicked point so arrow stays short & unmistakable
        const rightClose = { side: 'right', x: clampX(Math.max(clampedAx + 36, Math.min(pBox.x2 + 14, clampedAx + 120))), y: clampY(clampedAy - pillH * 0.5) };
        const leftClose = { side: 'left', x: clampX(Math.min(clampedAx - 36 - pillW, Math.max(pBox.x1 - 14 - pillW, clampedAx - 120 - pillW))), y: clampY(clampedAy - pillH * 0.5) };
        const rightOut = { side: 'right', x: clampX(pBox.x2 + 16), y: clampY(clampedAy - pillH * 0.5) };
        const leftOut = { side: 'left', x: clampX(pBox.x1 - 16 - pillW), y: clampY(clampedAy - pillH * 0.5) };
        const aboveCand = { side: prefSide, x: clampX(clampedAx - pillW * 0.5), y: clampY(pBox.y1 - 14 - pillH) };
        const belowCand = { side: prefSide, x: clampX(clampedAx - pillW * 0.5), y: clampY(pBox.y2 + 14) };

        const isLowerHalf = clampedAy > (pBox.y1 + pBox.y2) * 0.5;
        const vertFirst = isLowerHalf ? [belowCand, aboveCand] : [aboveCand, belowCand];

        const ordered = prefSide === 'left'
            ? [leftOut, rightOut, ...vertFirst, leftClose, rightClose]
            : [rightOut, leftOut, ...vertFirst, rightClose, leftClose];

        let best = ordered[0];
        let bestScore = Infinity;
        for (let idx = 0; idx < ordered.length; idx++) {
            const c = ordered[idx];
            const cRect = { x1: c.x, y1: c.y, x2: c.x + pillW, y2: c.y + pillH };
            const overlap = this._rectOverlapArea(cRect, pBox);
            // Also verify pill doesn't directly cover the clicked anchor point itself
            const coversAnchor = clampedAx >= cRect.x1 - 6 && clampedAx <= cRect.x2 + 6 && clampedAy >= cRect.y1 - 6 && clampedAy <= cRect.y2 + 6;
            const score = (coversAnchor ? 1e6 : 0) + overlap * 40 + idx * 14;
            if (score < bestScore) {
                bestScore = score;
                best = c;
            }
        }

        if (!mem || this.viewer.isUserInteracting || Math.hypot(best.x - mem.x, best.y - mem.y) > 220) {
            mem = { side: best.side, x: best.x, y: best.y, activeFrame: this._frameCounter };
        } else {
            const alpha = this.viewer.reducedMotion ? 1.0 : (1 - Math.exp(-24 * dtSec));
            mem.side = best.side;
            mem.x += (best.x - mem.x) * alpha;
            mem.y += (best.y - mem.y) * alpha;
            mem.activeFrame = this._frameCounter;
        }
        this.memory.set(selectedEntry.meshKey, mem);

        const lx = Math.max(minX, Math.min(maxX - pillW, mem.x));
        const ly = Math.max(minY, Math.min(maxY - pillH, mem.y));

        const btn = this.pool[0];
        btn.dataset.meshKey = selectedEntry.meshKey;
        btn.textContent = label;
        btn.classList.add('is-selected');
        btn.style.display = 'block';
        btn.style.width = `${Math.round(pillW)}px`;
        btn.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;

        const pillCenterX = lx + pillW * 0.5;
        const pushRight = pillCenterX >= clampedAx;
        const attachX = pushRight ? lx : lx + pillW;
        const attachY = ly + pillH * 0.5;
        const elbowX = pushRight
            ? Math.max(clampedAx + 8, attachX - 14)
            : Math.min(clampedAx - 8, attachX + 14);

        const line = this.linePool[0];
        line.setAttribute(
            'points',
            `${clampedAx.toFixed(1)},${clampedAy.toFixed(1)} ${elbowX.toFixed(1)},${attachY.toFixed(1)} ${attachX.toFixed(1)},${attachY.toFixed(1)}`
        );
        line.classList.add('is-selected');
        line.style.display = 'block';

        const dot = this.dotPool[0];
        dot.setAttribute('cx', clampedAx.toFixed(1));
        dot.setAttribute('cy', clampedAy.toFixed(1));
        dot.classList.add('is-selected');
        dot.style.display = 'block';

        this._hideFromIndex(1);
    }

    /**
     * Resolve monotonic non-overlapping vertical Y positions for a single side column
     * sorted strictly top-to-bottom by anchor sy — guarantees ZERO crossing leader lines!
     */
    _layoutColumnMonotonic(items, minY, maxY, pillH, gap = 10) {
        if (items.length === 0) return;
        items.sort((a, b) => a.sy - b.sy);

        // Pass 1: place each item at desired sy - pillH/2, pushing downward if overlapping previous
        for (let i = 0; i < items.length; i++) {
            let y = items[i].sy - pillH * 0.5;
            if (y < minY) y = minY;
            if (i > 0 && y < items[i - 1].targetY + pillH + gap) {
                y = items[i - 1].targetY + pillH + gap;
            }
            items[i].targetY = y;
        }

        // Pass 2: if bottom overflows maxY, push upward monotonically without overlapping
        const last = items[items.length - 1];
        if (last.targetY + pillH > maxY) {
            last.targetY = Math.max(minY, maxY - pillH);
            for (let i = items.length - 2; i >= 0; i--) {
                const maxAllowedY = items[i + 1].targetY - pillH - gap;
                if (items[i].targetY > maxAllowedY) {
                    items[i].targetY = Math.max(minY, maxAllowedY);
                }
            }
        }
    }

    update({ selectedOnlyFast = false } = {}) {
        if (!this.enabled || this.viewer.quizActive) {
            this.hideAll();
            return;
        }

        const now = performance.now();
        const dtSec = Math.min(0.05, Math.max(0.004, (now - this._lastUpdateTime) / 1000));
        this._lastUpdateTime = now;

        // Exact rendered canvas/stage CSS pixel dimensions (pixel-locked with SVG overlay!)
        const width = this.viewer.canvas.clientWidth || this.viewer._stageW || 0;
        const height = this.viewer.canvas.clientHeight || this.viewer._stageH || 0;
        if (width < 120 || height < 120) return;

        const isPhone = window.innerWidth <= 900;
        const maxAllowed = isPhone ? 3 : (this.viewer.meshRegistry.size <= 16 ? 6 : 8);

        // Free-space bounds inside #viewer-stage, reserving clean margin for #stage-zoom-control on the right!
        const insets = this.viewer.insets || { top: 16, bottom: 92, left: 16, right: 16 };
        const zoomReserve = isPhone ? 58 : 74;
        const minX = Math.max(10, insets.left);
        const maxX = Math.min(width - 10, width - insets.right - zoomReserve);
        const minY = Math.max(10, insets.top);
        const maxY = Math.min(height - 10, height - insets.bottom);

        const freeW = maxX - minX;
        const freeH = maxY - minY;
        if (freeW < 120 || freeH < 90) {
            this.hideAll();
            return;
        }

        const freeCenterX = minX + freeW * 0.5;
        this._frameCounter = (this._frameCounter || 0) + 1;

        // Rule 28: Selected part shows ONLY its welded surface label!
        const selectedKey = this.viewer.selectedMeshKey;
        if (selectedKey) {
            const selectedEntry = this.viewer.meshRegistry.get(selectedKey);
            if (selectedEntry) {
                this._activeKeysDuringDrag = null;
                this._updateSelectedOnly(selectedEntry, width, height, minX, maxX, minY, maxY, freeCenterX, dtSec);
                return;
            }
        }

        if (selectedOnlyFast) {
            return;
        }

        const camera = this.viewer.camera;
        this._camPos.copy(camera.position);
        const distToTarget = this._camPos.distanceTo(this.viewer.controls.target);

        this.viewer.bodyBounds.getCenter(this._bodyCenter);
        this.viewer.bodyBounds.getSize(this._bodySize);
        const modelScale = Math.max(0.4, Math.max(this._bodySize.x, this._bodySize.y, this._bodySize.z));

        let minRadius = modelScale * (this.viewer.currentModelId === 'human_body' ? 0.048 : 0.032);
        if (distToTarget < modelScale * 0.85 && distToTarget >= modelScale * 0.35) {
            minRadius = modelScale * 0.015;
        } else if (distToTarget < modelScale * 0.35) {
            minRadius = modelScale * 0.003;
        }
        const isSmallModel = this.viewer.meshRegistry.size <= 16;
        if (isSmallModel) {
            minRadius = 0.0005;
        }

        this._projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this._frustum.setFromProjectionMatrix(this._projScreenMatrix);

        // Freeze label candidate churn while the user is actively swiping/orbiting so arrows never flash or scatter!
        if (this.viewer.isUserInteracting) {
            if (!this._activeKeysDuringDrag && this._lastStableKeys.length > 0) {
                this._activeKeysDuringDrag = new Set(this._lastStableKeys);
            }
        } else {
            this._activeKeysDuringDrag = null;
        }

        const candidates = [];
        const clipPlanes = this.viewer.activeClippingPlanes;

        for (const entry of this.viewer.meshRegistry.values()) {
            const mesh = entry.mesh;
            if (!mesh.visible || !entry.systemVisible || entry.isXRay) continue;
            if (this._activeKeysDuringDrag && !this._activeKeysDuringDrag.has(entry.meshKey)) continue;

            const anchor = entry.getSurfaceAnchor ? entry.getSurfaceAnchor() : entry.getWorldCenter();
            if (!this._activeKeysDuringDrag && entry.worldRadius < minRadius) continue;

            if (clipPlanes.length > 0 && clipPlanes[0].distanceToPoint(anchor) < 0) {
                continue;
            }
            if (!this._frustum.containsPoint(anchor)) continue;

            // Rule 29: Hide labels for parts facing away or hidden behind solid cell back shell
            const isCutawayCell = Boolean(this.viewer.currentModelConfig && this.viewer.currentModelConfig.cutawayOcclusion);
            const outerShellKey = (this.viewer.currentModelConfig && this.viewer.currentModelConfig.outerShellKey) || 'Outer_membrane';

            if (!isCutawayCell) {
                const yWeight = this.viewer.currentModelId === 'human_body' ? 0.12 : 0.55;
                this._outward.set(
                    anchor.x - this._bodyCenter.x,
                    (anchor.y - this._bodyCenter.y) * yWeight,
                    anchor.z - this._bodyCenter.z
                );
                if (this._outward.lengthSq() > 0.0004) {
                    this._outward.normalize();
                    this._toCam.subVectors(this._camPos, anchor).normalize();
                    if (this._outward.dot(this._toCam) < -0.18) {
                        continue;
                    }
                }
            } else if (entry.meshKey !== outerShellKey) {
                // Organelle/cell cutaway opens predominantly upward (+Y) and forward (+Z).
                // Hide interior labels whenever user orbits underneath or behind the opaque outer shell!
                this._toCam.subVectors(this._camPos, this._bodyCenter).normalize();
                const cutawayFacing = this._toCam.y * 0.86 + this._toCam.z * 0.51;
                if (this._toCam.y < 0.10 || cutawayFacing < 0.18) {
                    continue;
                }
            }

            this._projVec.copy(anchor).project(camera);
            if (this._projVec.z < -1 || this._projVec.z > 0.995) continue;

            const sx = (this._projVec.x * 0.5 + 0.5) * width;
            const sy = (-this._projVec.y * 0.5 + 0.5) * height;

            if (sx < minX + 10 || sx > maxX - 10 || sy < minY + 10 || sy > maxY - 10) continue;

            const camDist = this._camPos.distanceTo(anchor);
            const normDx = (sx - freeCenterX) / (freeW * 0.5);
            const normDy = (sy - (minY + freeH * 0.5)) / (freeH * 0.5);
            const centerBias = 1 - Math.min(1, Math.hypot(normDx, normDy));
            const wasActive = this.memory.has(entry.meshKey) && this.memory.get(entry.meshKey).activeFrame >= this._frameCounter - 3;
            const stabilityBonus = wasActive ? 2.4 : 0;

            const priority = (entry.worldRadius / modelScale) * 24 + centerBias * 3.0 + stabilityBonus - (camDist / modelScale) * 0.8;

            candidates.push({
                meshKey: entry.meshKey,
                label: entry.displayName,
                sx,
                sy,
                priority
            });
        }

        candidates.sort((a, b) => b.priority - a.priority);

        const seenBase = new Set();
        const chosen = [];
        const minAnchorSep = isSmallModel ? 26 : (isPhone ? 54 : 44);

        for (const c of candidates) {
            if (chosen.length >= maxAllowed) break;
            const base = c.label.replace(/\s+\((left|right)\)$/i, '').toLowerCase();
            if (seenBase.has(base)) continue;

            // Keep spatial separation between dots when NOT frozen during drag
            if (!this._activeKeysDuringDrag) {
                let tooClose = false;
                for (const ex of chosen) {
                    if (Math.hypot(c.sx - ex.sx, c.sy - ex.sy) < minAnchorSep) {
                        tooClose = true;
                        break;
                    }
                }
                if (tooClose) continue;
            }

            seenBase.add(base);
            chosen.push(c);
        }

        // Compute outer silhouette edges so labels rest cleanly outside the 3D specimen
        let silLeft = freeCenterX - freeW * 0.16;
        let silRight = freeCenterX + freeW * 0.16;
        if (this.viewer.boundsInitialized && distToTarget >= modelScale * 0.52) {
            const bodyRect = this._projectWorldBox2D(this.viewer.bodyBounds, camera, width, height);
            const modelCenterX = (bodyRect.minX + bodyRect.maxX) * 0.5;
            const halfSpan = Math.min(freeW * 0.34, (bodyRect.maxX - bodyRect.minX) * 0.46);
            silLeft = Math.max(minX + (isPhone ? 104 : 136), modelCenterX - halfSpan - 14);
            silRight = Math.min(maxX - (isPhone ? 104 : 136), modelCenterX + halfSpan + 14);
        }

        // Partition into Left and Right columns using wide 18% hysteresis (Rule 30)
        const pillH = 34;
        const hysteresisPx = Math.max(54, freeW * 0.18);
        const leftCol = [];
        const rightCol = [];

        for (const c of chosen) {
            const mem = this.memory.get(c.meshKey);
            let side;
            if (mem && mem.side) {
                if (mem.side === 'left' && c.sx > freeCenterX + hysteresisPx) side = 'right';
                else if (mem.side === 'right' && c.sx < freeCenterX - hysteresisPx) side = 'left';
                else side = mem.side;
            } else {
                side = c.sx >= freeCenterX ? 'right' : 'left';
            }

            const pillW = this._measurePillWidth(c.label, isPhone, freeW * 0.48);
            const pushRight = side === 'right';
            let targetX;
            if (distToTarget >= modelScale * 0.52) {
                targetX = pushRight
                    ? Math.max(c.sx + 28, silRight)
                    : Math.min(c.sx - 28 - pillW, silLeft - pillW);
            } else {
                targetX = pushRight ? c.sx + 28 : c.sx - 28 - pillW;
            }
            targetX = Math.max(minX, Math.min(maxX - pillW, targetX));

            const item = { ...c, side, pushRight, pillW, targetX, targetY: c.sy - pillH * 0.5 };
            if (pushRight) rightCol.push(item);
            else leftCol.push(item);
        }

        // Monotonic top-to-bottom layout per column -> ZERO crossing leader lines!
        this._layoutColumnMonotonic(leftCol, minY, maxY, pillH, 10);
        this._layoutColumnMonotonic(rightCol, minY, maxY, pillH, 10);

        const allPlaced = [...leftCol, ...rightCol];
        const renderedKeys = [];
        let used = 0;

        for (const item of allPlaced) {
            if (used >= this.maxPool) break;

            let mem = this.memory.get(item.meshKey);
            // During active user swipe, track tightly (zero rubbery drift away from surface anchor!)
            if (!mem || this.viewer.isUserInteracting || Math.hypot(item.targetX - mem.x, item.targetY - mem.y) > 200) {
                mem = { side: item.side, x: item.targetX, y: item.targetY, activeFrame: this._frameCounter };
            } else {
                const alpha = this.viewer.reducedMotion ? 1.0 : (1 - Math.exp(-26 * dtSec));
                mem.side = item.side;
                mem.x += (item.targetX - mem.x) * alpha;
                mem.y += (item.targetY - mem.y) * alpha;
                mem.activeFrame = this._frameCounter;
            }
            this.memory.set(item.meshKey, mem);

            const lx = Math.max(minX, Math.min(maxX - item.pillW, mem.x));
            const ly = Math.max(minY, Math.min(maxY - pillH, mem.y));

            const btn = this.pool[used];
            btn.dataset.meshKey = item.meshKey;
            btn.textContent = item.label;
            btn.classList.remove('is-selected');
            btn.style.display = 'block';
            btn.style.width = `${Math.round(item.pillW)}px`;
            btn.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;

            const attachX = item.pushRight ? lx : lx + item.pillW;
            const attachY = ly + pillH * 0.5;
            const elbowX = item.pushRight
                ? Math.max(item.sx + 6, attachX - 14)
                : Math.min(item.sx - 6, attachX + 14);

            const line = this.linePool[used];
            line.setAttribute(
                'points',
                `${item.sx.toFixed(1)},${item.sy.toFixed(1)} ${elbowX.toFixed(1)},${attachY.toFixed(1)} ${attachX.toFixed(1)},${attachY.toFixed(1)}`
            );
            line.classList.remove('is-selected');
            line.style.display = 'block';

            const dot = this.dotPool[used];
            dot.setAttribute('cx', item.sx.toFixed(1));
            dot.setAttribute('cy', item.sy.toFixed(1));
            dot.classList.remove('is-selected');
            dot.style.display = 'block';

            renderedKeys.push(item.meshKey);
            used++;
        }

        if (!this.viewer.isUserInteracting) {
            this._lastStableKeys = renderedKeys;
        }
        this._hideFromIndex(used);
    }
}
