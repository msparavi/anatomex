/**
 * AnatomeX Main Application Controller
 * Connects 3D WebGL Viewer, Smart 3D Labels, Instant Search, Dissection Tools,
 * Guided Journeys, Quiz Mode, and PHP/MySQL Study Backend.
 */

import { AnatomyViewer, SYSTEM_DEFINITIONS } from './viewer.js?v=20261225f';
import { SmartLabelManager } from './labels.js?v=20261225f';
import { AnatomyApiClient } from './api.js?v=20261225f';
import { JourneyController } from './journeys.js?v=20261225f';
import { QuizController } from './quiz.js?v=20261225f';
import { icon } from './icons.js?v=20261225f';

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
}

class AnatomeXApp {
    constructor() {
        this.api = new AnatomyApiClient();
        this.catalogMap = new Map(); // mesh_key -> structure record from DB
        this.catalogList = [];
        this.catalogState = { loading: true, error: null, source: 'none' };
        this.bookmarks = [];
        this.notes = [];

        this.introActive = true;
        this.authMode = 'login';
        this.searchResults = [];
        this.searchActiveIndex = -1;

        this._mountStaticIcons();
        this._initToast();
        this._initViewer();
        this._renderSystemRows();
        this._bindTopbarAndSearch();
        this._bindDissectionControls();
        this._bindModalsAndMobileSheets();
        this._renderIdleInspector();
        this._boot();
    }

    _mountStaticIcons() {
        document.getElementById('brand-icon-slot').innerHTML = icon('skeleton');
        document.getElementById('search-icon-slot').innerHTML = icon('search');
        document.getElementById('saved-icon-slot').innerHTML = icon('bookmark');
        document.getElementById('user-icon-slot').innerHTML = icon('user');

        document.querySelectorAll('[data-icon]').forEach((el) => {
            el.innerHTML = icon(el.dataset.icon);
        });

        // Rule 51: Thin top bar feedback on page navigation links
        const routeBar = document.getElementById('route-bar');
        document.querySelectorAll('.nav-link-tracked').forEach((link) => {
            link.addEventListener('click', () => {
                routeBar.classList.add('is-active');
            });
        });
    }

    _initToast() {
        const el = document.createElement('div');
        el.id = 'toast-notice';
        el.className = 'toast-notice';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
        this._toastEl = el;
        this._toastTimer = null;
    }

    showToast(msg, isError = false) {
        if (!this._toastEl) return;
        this._toastEl.textContent = msg;
        this._toastEl.classList.toggle('is-error', Boolean(isError));
        this._toastEl.classList.add('is-visible');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            this._toastEl.classList.remove('is-visible');
        }, 3000);
    }

    _initViewer() {
        const canvas = document.getElementById('atlas-canvas');
        const hoverPill = document.getElementById('hover-pill');

        this.viewer = new AnatomyViewer({
            canvas,
            onProgress: (p) => this._handleModelProgress(p),
            onSelect: (entry) => this._handleStructureSelect(entry),
            onHover: (info) => {
                if (info) {
                    hoverPill.textContent = info.displayName;
                    hoverPill.classList.add('is-visible');
                } else {
                    hoverPill.classList.remove('is-visible');
                }
            },
            onFpsUpdate: (fps) => {
                document.getElementById('telemetry-fps').textContent = `${fps} FPS`;
                document.getElementById('telemetry-meshes').textContent = `${this.viewer.pickableMeshes.length} parts`;
                document.getElementById('telemetry-quality').textContent = this.viewer.quality.toUpperCase();
            }
        });

        this.viewer.setDisplayNameResolver((meshKey) => {
            const rec = this.catalogMap.get(meshKey);
            if (rec && rec.display_name) return rec.display_name;
            let s = String(meshKey || '').trim();
            if (s.endsWith('__R') || s.endsWith('.r')) {
                const b = s.endsWith('__R') ? s.slice(0, -3) : s.slice(0, -2);
                return `${b.replace(/_/g, ' ').trim()} (Right)`;
            }
            if (s.endsWith('__L') || s.endsWith('.l')) {
                const b = s.endsWith('__L') ? s.slice(0, -3) : s.slice(0, -2);
                return `${b.replace(/_/g, ' ').trim()} (Left)`;
            }
            return s.replace(/_/g, ' ').trim();
        });

        this.labels = new SmartLabelManager(
            this.viewer,
            document.getElementById('spatial-labels'),
            document.getElementById('spatial-svg'),
            (meshKey) => this.viewer.selectStructure(meshKey, { fly: true, notify: true })
        );
        this.viewer.labelManager = this.labels;

        this.journeys = new JourneyController(this.viewer, (st) => this._renderJourneyState(st));
        this.quiz = new QuizController(this.viewer, this.api, (st) => this._renderQuizState(st));
    }

    async _boot() {
        // Start loading initial Skeleton 3D view & backend catalog in parallel
        const skeletonPromise = this.viewer.loadSystem('skeleton', 'medium', {
            progressive: true,
            trackInitial: true
        });

        const sessionPromise = this.api.initSession().then(() => this._syncAuthUI());
        const catalogPromise = this._loadCatalogData();

        try {
            await skeletonPromise;
        } catch (err) {
            const readout = document.getElementById('intro-readout');
            readout.textContent = `Model load error: ${err.message}`;
        }

        // Dismiss intro loader smoothly once initial 3D skeleton is mounted
        this.introActive = false;
        document.getElementById('intro-loader').classList.add('is-hidden');
        this._refreshSystemRowsUI();
        document.getElementById('telemetry-meshes').textContent = `${this.viewer.pickableMeshes.length} parts`;

        await Promise.allSettled([sessionPromise, catalogPromise]);
        if (this.api.user) {
            this._refreshUserSavedData();
        }
    }

    async _loadCatalogData() {
        this.catalogState = { loading: true, error: null, source: 'none' };
        try {
            const res = await this.api.fetchCatalog();
            this.catalogList = Array.isArray(res.structures) ? res.structures : [];
            this.catalogMap.clear();
            for (const item of this.catalogList) {
                this.catalogMap.set(item.mesh_key, item);
            }
            this.catalogState = {
                loading: false,
                error: res.warning || null,
                source: res.source || 'live'
            };
            // Update any already-mounted mesh display names from verified DB records
            this.viewer.setDisplayNameResolver((meshKey) => {
                const rec = this.catalogMap.get(meshKey);
                if (rec && rec.display_name) return rec.display_name;
                let s = String(meshKey || '').trim();
                if (s.endsWith('__R') || s.endsWith('.r')) {
                    const b = s.endsWith('__R') ? s.slice(0, -3) : s.slice(0, -2);
                    return `${b.replace(/_/g, ' ').trim()} (Right)`;
                }
                if (s.endsWith('__L') || s.endsWith('.l')) {
                    const b = s.endsWith('__L') ? s.slice(0, -3) : s.slice(0, -2);
                    return `${b.replace(/_/g, ' ').trim()} (Left)`;
                }
                return s.replace(/_/g, ' ').trim();
            });
        } catch (err) {
            this.catalogState = {
                loading: false,
                error: err.message || 'Database catalog unavailable.',
                source: 'offline_mesh_fallback'
            };
        }
        if (!this.viewer.selectedMeshKey) {
            this._renderIdleInspector();
        }
    }

    _handleModelProgress(p) {
        if (this.introActive) {
            const fillRect = document.getElementById('intro-fill-rect');
            const readout = document.getElementById('intro-readout');
            const pct = Math.max(5, Math.min(100, p.percent || 0));
            const y = Math.round(212 - (204 * pct) / 100);
            fillRect.setAttribute('y', String(y));
            const sizeTxt = p.totalBytes ? ` (${formatBytes(p.loadedBytes)} / ${formatBytes(p.totalBytes)})` : '';
            readout.textContent = `Loading ${p.systemName} [${p.quality.toUpperCase()}] — ${pct}%${sizeTxt}`;
            return;
        }

        // Rule 47: In-app progress bar with percentage, file size, and system name (never stacked with intro loader)
        const hud = document.getElementById('model-progress-hud');
        const titleEl = document.getElementById('model-progress-title');
        const metaEl = document.getElementById('model-progress-meta');
        const fillEl = document.getElementById('model-progress-fill');

        if (p.error) {
            hud.classList.add('is-visible');
            titleEl.textContent = p.error;
            metaEl.textContent = 'Error';
            setTimeout(() => hud.classList.remove('is-visible'), 2800);
            return;
        }

        if (p.active) {
            hud.classList.add('is-visible');
            const sizeStr = p.totalBytes > 0 ? `${formatBytes(p.totalBytes)} · ` : '';
            titleEl.textContent = `${p.systemName} (${p.quality})`;
            metaEl.textContent = `${sizeStr}${p.percent}%`;
            fillEl.style.width = `${p.percent}%`;
        } else {
            fillEl.style.width = '100%';
            setTimeout(() => {
                hud.classList.remove('is-visible');
            }, 220);
            this._refreshSystemRowsUI();
            document.getElementById('telemetry-meshes').textContent = `${this.viewer.pickableMeshes.length} parts`;
        }
    }

    _renderSystemRows() {
        const container = document.getElementById('systems-list');
        container.innerHTML = '';

        for (const sys of SYSTEM_DEFINITIONS) {
            const row = document.createElement('div');
            row.className = 'system-row';
            row.dataset.systemSlug = sys.slug;

            row.innerHTML = `
                <button type="button" class="system-toggle-main" data-action="toggle" aria-pressed="false">
                    <span class="system-swatch" style="background-color: var(${sys.colorVar});"></span>
                    <span class="system-name">${escapeHtml(sys.name)}</span>
                </button>
                <div class="system-modes">
                    <button type="button" class="btn btn-icon" data-action="isolate" title="Isolate ${escapeHtml(sys.name)}" aria-label="Isolate ${escapeHtml(sys.name)}">
                        ${icon('isolate')}
                    </button>
                    <button type="button" class="btn btn-icon" data-action="xray" title="X-Ray ${escapeHtml(sys.name)}" aria-label="X-Ray ${escapeHtml(sys.name)}">
                        ${icon('xray')}
                    </button>
                </div>
            `;

            row.querySelector('[data-action="toggle"]').addEventListener('click', async () => {
                const st = this.viewer.systemStates.get(sys.slug);
                await this.viewer.setSystemVisibility(sys.slug, !(st && st.visible));
                this._refreshSystemRowsUI();
            });

            row.querySelector('[data-action="isolate"]').addEventListener('click', async () => {
                await this.viewer.toggleIsolateSystem(sys.slug);
                this._refreshSystemRowsUI();
            });

            row.querySelector('[data-action="xray"]').addEventListener('click', async () => {
                await this.viewer.toggleSystemXRay(sys.slug);
                this._refreshSystemRowsUI();
            });

            container.appendChild(row);
        }
    }

    _refreshSystemRowsUI() {
        document.querySelectorAll('.system-row').forEach((row) => {
            const slug = row.dataset.systemSlug;
            const st = this.viewer.systemStates.get(slug);
            const isVis = Boolean(st && st.visible);
            const isIso = this.viewer.isolatedSystem === slug;
            const isXRay = Boolean(st && st.xray);

            row.classList.toggle('is-visible', isVis);
            const toggleBtn = row.querySelector('[data-action="toggle"]');
            toggleBtn.setAttribute('aria-pressed', String(isVis));

            row.querySelector('[data-action="isolate"]').classList.toggle('is-active', isIso);
            row.querySelector('[data-action="xray"]').classList.toggle('is-active', isXRay);
        });
    }

    _bindTopbarAndSearch() {
        // Quality selector
        document.querySelectorAll('[data-quality]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const q = btn.dataset.quality;
                document.querySelectorAll('[data-quality]').forEach((b) => b.classList.toggle('is-active', b === btn));
                await this.viewer.setQuality(q);
                document.getElementById('telemetry-quality').textContent = q.toUpperCase();
            });
        });

        // Instant keyboard search (Rule 27)
        const input = document.getElementById('global-search');
        const dropdown = document.getElementById('search-results');
        const combobox = input.closest('.search-wrap');

        window.addEventListener('keydown', (e) => {
            if ((e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) &&
                !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
                e.preventDefault();
                input.focus();
            }
        });

        input.addEventListener('input', () => {
            const q = input.value.trim().toLowerCase();
            if (!q) {
                dropdown.classList.remove('is-open');
                combobox.setAttribute('aria-expanded', 'false');
                return;
            }
            this._runInstantSearch(q);
        });

        input.addEventListener('keydown', async (e) => {
            if (!dropdown.classList.contains('is-open')) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                this.searchActiveIndex = Math.min(this.searchResults.length - 1, this.searchActiveIndex + 1);
                this._highlightSearchOption();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                this.searchActiveIndex = Math.max(0, this.searchActiveIndex - 1);
                this._highlightSearchOption();
            } else if (e.key === 'Enter') {
                e.preventDefault();
                const picked = this.searchResults[this.searchActiveIndex] || this.searchResults[0];
                if (picked) {
                    await this._chooseSearchResult(picked);
                }
            } else if (e.key === 'Escape') {
                dropdown.classList.remove('is-open');
                combobox.setAttribute('aria-expanded', 'false');
                input.blur();
            }
        });

        document.addEventListener('click', (e) => {
            if (!combobox.contains(e.target)) {
                dropdown.classList.remove('is-open');
                combobox.setAttribute('aria-expanded', 'false');
            }
        });
    }

    _runInstantSearch(queryLower) {
        const dropdown = document.getElementById('search-results');
        const combobox = dropdown.parentElement;

        // Combine DB catalog + any loaded 3D mesh entries so search works 100% offline even before DB setup
        const pool = new Map();
        for (const item of this.catalogList) {
            pool.set(item.mesh_key, {
                meshKey: item.mesh_key,
                displayName: item.display_name,
                latinName: item.latin_name || '',
                systemSlug: item.system_slug,
                systemName: item.system_name || item.system_slug,
                region: item.region || ''
            });
        }
        for (const entry of this.viewer.meshRegistry.values()) {
            if (!pool.has(entry.meshKey)) {
                pool.set(entry.meshKey, {
                    meshKey: entry.meshKey,
                    displayName: entry.displayName,
                    latinName: '',
                    systemSlug: entry.systemSlug,
                    systemName: entry.systemSlug,
                    region: ''
                });
            }
        }

        const matches = [];
        for (const item of pool.values()) {
            const dn = item.displayName.toLowerCase();
            const ln = item.latinName.toLowerCase();
            if (dn.includes(queryLower) || ln.includes(queryLower)) {
                const score = dn.startsWith(queryLower) ? 0 : 1;
                matches.push({ ...item, score });
            }
        }
        matches.sort((a, b) => a.score - b.score || a.displayName.localeCompare(b.displayName));
        this.searchResults = matches.slice(0, 24);
        this.searchActiveIndex = this.searchResults.length > 0 ? 0 : -1;

        if (this.searchResults.length === 0) {
            dropdown.innerHTML = `<div class="state-banner" style="margin: var(--space-2);">No matching anatomical structure found.</div>`;
        } else {
            dropdown.innerHTML = this.searchResults
                .map((r, idx) => `
                    <button
                        type="button"
                        id="search-opt-${idx}"
                        role="option"
                        aria-selected="${idx === 0}"
                        class="search-item ${idx === 0 ? 'is-active' : ''}"
                        data-idx="${idx}"
                    >
                        <div>
                            <div class="search-item-name">${escapeHtml(r.displayName)}</div>
                            ${r.latinName ? `<div class="search-item-sub">${escapeHtml(r.latinName)}</div>` : ''}
                        </div>
                        <span class="badge badge-neutral">${escapeHtml(r.systemName)}</span>
                    </button>
                `)
                .join('');

            dropdown.querySelectorAll('.search-item').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const item = this.searchResults[Number(btn.dataset.idx)];
                    if (item) this._chooseSearchResult(item);
                });
            });
        }

        dropdown.classList.add('is-open');
        combobox.setAttribute('aria-expanded', 'true');
    }

    _highlightSearchOption() {
        const dropdown = document.getElementById('search-results');
        const input = document.getElementById('global-search');
        dropdown.querySelectorAll('.search-item').forEach((el, idx) => {
            const active = idx === this.searchActiveIndex;
            el.classList.toggle('is-active', active);
            el.setAttribute('aria-selected', String(active));
            if (active) {
                input.setAttribute('aria-activedescendant', el.id);
                el.scrollIntoView({ block: 'nearest' });
            }
        });
    }

    async _chooseSearchResult(item) {
        const dropdown = document.getElementById('search-results');
        const input = document.getElementById('global-search');
        dropdown.classList.remove('is-open');
        dropdown.parentElement.setAttribute('aria-expanded', 'false');
        input.value = item.displayName;

        await this.viewer.selectStructure(item.meshKey, {
            fly: true,
            notify: true,
            systemHint: item.systemSlug
        });
        this._refreshSystemRowsUI();
    }

    _bindDissectionControls() {
        // Layer Peel Slider (Rule 23)
        const peelSlider = document.getElementById('layer-peel-slider');
        const peelLabel = document.getElementById('layer-peel-label');
        const stageButtons = document.querySelectorAll('.peel-stage-btn');

        const updatePeelUI = (val) => {
            if (val <= 0) peelLabel.textContent = 'Manual';
            else if (val < 22) peelLabel.textContent = `Skin (${val}%)`;
            else if (val < 52) peelLabel.textContent = `Muscles (${val}%)`;
            else if (val < 88) peelLabel.textContent = `Organs (${val}%)`;
            else peelLabel.textContent = `Skeleton (${val}%)`;
        };

        peelSlider.addEventListener('change', async () => {
            const val = Number(peelSlider.value);
            updatePeelUI(val);
            await this.viewer.setLayerDepth(val, true);
            this._refreshSystemRowsUI();
        });

        peelSlider.addEventListener('input', () => {
            const val = Number(peelSlider.value);
            updatePeelUI(val);
            this.viewer.setLayerDepth(val, false);
        });

        stageButtons.forEach((btn) => {
            btn.addEventListener('click', async () => {
                stageButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
                const val = Number(btn.dataset.peel);
                peelSlider.value = String(val);
                updatePeelUI(val);
                await this.viewer.setLayerDepth(val, true);
                this._refreshSystemRowsUI();
            });
        });

        document.getElementById('btn-show-all-core').addEventListener('click', async () => {
            peelSlider.value = '0';
            updatePeelUI(0);
            this.viewer.isolatedSystem = null;
            this.viewer._preIsolateVisibility = null;
            for (const sys of SYSTEM_DEFINITIONS) {
                const st = this.viewer.systemStates.get(sys.slug);
                if (st) {
                    st.xray = false;
                    const vis = sys.slug === 'skeleton';
                    st.visible = vis;
                    this.viewer.systemGroups.get(sys.slug).visible = vis;
                    this.viewer._refreshSystemMaterials(sys.slug);
                }
            }
            this.viewer._rebuildPickableList();
            this._refreshSystemRowsUI();
            this.viewer.resetView();
        });

        // Bottom Tool Dock & Popovers
        const popovers = ['scalpel', 'explode', 'journeys', 'quiz'];
        const openExclusivePopover = (target) => {
            for (const p of popovers) {
                const el = document.getElementById(`popover-${p}`);
                const btn = document.getElementById(`dock-${p}`);
                const isTarget = p === target && !el.classList.contains('is-open');
                el.classList.toggle('is-open', isTarget);
                if (btn) btn.classList.toggle('is-active', isTarget);
            }
        };

        document.querySelectorAll('[data-close-popover]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.closePopover;
                document.getElementById(`popover-${key}`).classList.remove('is-open');
                document.getElementById(`dock-${key}`)?.classList.remove('is-active');
            });
        });

        document.getElementById('dock-reset').addEventListener('click', () => this.viewer.resetView());

        const labelsBtn = document.getElementById('dock-labels');
        labelsBtn.addEventListener('click', () => {
            const next = !this.labels.enabled;
            this.labels.setEnabled(next);
            labelsBtn.classList.toggle('is-active', next);
        });

        document.getElementById('dock-scalpel').addEventListener('click', () => openExclusivePopover('scalpel'));
        document.getElementById('dock-explode').addEventListener('click', () => openExclusivePopover('explode'));
        document.getElementById('dock-journeys').addEventListener('click', () => openExclusivePopover('journeys'));
        document.getElementById('dock-quiz').addEventListener('click', () => openExclusivePopover('quiz'));

        // Scalpel controls
        const scalpelSlider = document.getElementById('scalpel-slider');
        const scalpelVal = document.getElementById('scalpel-value');
        document.querySelectorAll('[data-scalpel-axis]').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-scalpel-axis]').forEach((b) => b.classList.toggle('is-active', b === btn));
                this.viewer.setScalpel({ enabled: true, axis: btn.dataset.scalpelAxis });
            });
        });
        scalpelSlider.addEventListener('input', () => {
            const norm = Number(scalpelSlider.value) / 100;
            scalpelVal.textContent = `${scalpelSlider.value}%`;
            this.viewer.setScalpel({ enabled: true, offset: norm });
        });
        document.getElementById('btn-scalpel-flip').addEventListener('click', () => {
            this.viewer.setScalpel({ enabled: true, inverted: !this.viewer.scalpelState.inverted });
        });
        document.getElementById('btn-scalpel-toggle').addEventListener('click', () => {
            this.viewer.setScalpel({ enabled: true, offset: Number(scalpelSlider.value) / 100 });
        });
        document.getElementById('btn-scalpel-reset').addEventListener('click', () => {
            this.viewer.setScalpel({ enabled: false });
        });

        // Explode controls
        const explodeSlider = document.getElementById('explode-slider');
        const explodeVal = document.getElementById('explode-value');
        const explodeRegion = document.getElementById('explode-region');
        explodeSlider.addEventListener('input', () => {
            const pct = Number(explodeSlider.value);
            explodeVal.textContent = `${pct}%`;
            this.viewer.setExplode(pct / 100, explodeRegion.value);
        });
        explodeRegion.addEventListener('change', () => {
            this.viewer.setExplode(Number(explodeSlider.value) / 100, explodeRegion.value);
        });
        document.getElementById('btn-explode-reassemble').addEventListener('click', () => {
            explodeSlider.value = '0';
            explodeVal.textContent = '0%';
            this.viewer.setExplode(0, explodeRegion.value);
        });

        // Journeys controls
        document.querySelectorAll('[data-start-journey]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await this.journeys.start(btn.dataset.startJourney);
                this._refreshSystemRowsUI();
            });
        });
        document.getElementById('btn-journey-play').addEventListener('click', () => this.journeys.togglePlayPause());
        document.getElementById('btn-journey-prev').addEventListener('click', () => this.journeys.prevStep());
        document.getElementById('btn-journey-next').addEventListener('click', () => this.journeys.nextStep());
        document.getElementById('btn-journey-stop').addEventListener('click', () => this.journeys.stop());
        document.getElementById('btn-journey-close').addEventListener('click', () => {
            this.journeys.stop();
            document.getElementById('popover-journeys').classList.remove('is-open');
            document.getElementById('dock-journeys').classList.remove('is-active');
        });

        // Quiz controls
        document.getElementById('btn-quiz-start').addEventListener('click', async () => {
            const sys = document.getElementById('quiz-system-select').value;
            try {
                await this.quiz.start({ systemFilter: sys, questionCount: 5 });
                this._refreshSystemRowsUI();
            } catch (err) {
                this.showToast(err.message, true);
            }
        });
        document.getElementById('btn-quiz-skip').addEventListener('click', () => this.quiz.skipCurrent());
        document.getElementById('btn-quiz-quit').addEventListener('click', () => this.quiz.stop());
        document.getElementById('btn-quiz-restart').addEventListener('click', () => this.quiz.stop());
        document.getElementById('btn-quiz-close').addEventListener('click', () => {
            this.quiz.stop();
            document.getElementById('popover-quiz').classList.remove('is-open');
            document.getElementById('dock-quiz').classList.remove('is-active');
        });

        document.getElementById('btn-clear-selection').addEventListener('click', () => {
            this.viewer.clearSelection(true);
        });
    }

    _renderJourneyState(st) {
        const player = document.getElementById('journey-player');
        document.querySelectorAll('[data-start-journey]').forEach((b) => {
            b.classList.toggle('is-active', Boolean(st.journey && b.dataset.startJourney === st.journey.id));
        });

        if (!st.active || !st.journey || !st.step) {
            player.style.display = 'none';
            return;
        }
        player.style.display = 'flex';
        document.getElementById('journey-step-title').textContent = st.step.title;
        document.getElementById('journey-step-counter').textContent = `${st.stepIndex + 1} / ${st.journey.steps.length}`;
        document.getElementById('journey-step-desc').textContent = st.step.description;
        document.getElementById('btn-journey-play').textContent = st.isPlaying ? 'Pause' : 'Play';
    }

    _renderQuizState(st) {
        const setupEl = document.getElementById('quiz-setup');
        const activeEl = document.getElementById('quiz-active');
        const resultsEl = document.getElementById('quiz-results');

        if (!st.active) {
            setupEl.style.display = 'flex';
            activeEl.style.display = 'none';
            resultsEl.style.display = 'none';
            return;
        }

        if (!st.finished) {
            setupEl.style.display = 'none';
            activeEl.style.display = 'flex';
            resultsEl.style.display = 'none';

            document.getElementById('quiz-progress').textContent = `Part ${st.currentIndex + 1} / ${st.total}`;
            document.getElementById('quiz-score-live').textContent = `Score: ${st.correctCount}`;
            document.getElementById('quiz-timer').textContent = formatTime(st.elapsedSeconds);
            document.getElementById('quiz-prompt-name').textContent = st.currentQuestion ? st.currentQuestion.displayName : '';
            document.getElementById('quiz-feedback').textContent = st.lastFeedback ? st.lastFeedback.message : '';
            return;
        }

        setupEl.style.display = 'none';
        activeEl.style.display = 'none';
        resultsEl.style.display = 'flex';

        const pct = st.total > 0 ? Math.round((st.correctCount / st.total) * 100) : 0;
        document.getElementById('quiz-final-headline').textContent = `Score: ${st.correctCount} / ${st.total} (${pct}%)`;
        document.getElementById('quiz-final-meta').textContent = `Completed in ${formatTime(st.elapsedSeconds)}`;

        const wrap = document.getElementById('quiz-mistakes-wrap');
        if (st.mistakes.length === 0) {
            wrap.innerHTML = `<div class="state-banner">Zero mistakes — every structure located accurately.</div>`;
        } else {
            wrap.innerHTML = `
                <span class="info-label">Review Mistakes (click to fly to structure)</span>
                ${st.mistakes
                    .map(
                        (m) => `
                        <button type="button" class="search-item" data-review-key="${escapeHtml(m.target_key)}">
                            <div>
                                <div class="search-item-name">${escapeHtml(m.target_name)}</div>
                                <div class="search-item-sub">Answered: ${escapeHtml(m.clicked_name)}</div>
                            </div>
                            <span class="badge badge-review">Inspect</span>
                        </button>
                    `
                    )
                    .join('')}
            `;
            wrap.querySelectorAll('[data-review-key]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    this.viewer.selectStructure(btn.dataset.reviewKey, { fly: true, notify: true });
                });
            });
        }
    }

    _renderIdleInspector() {
        const body = document.getElementById('inspector-body');
        document.getElementById('btn-clear-selection').style.display = 'none';

        let statusBanner = '';
        if (this.catalogState.error) {
            statusBanner = `
                <div class="state-banner is-warn">
                    <div><strong>Catalog Notice:</strong> ${escapeHtml(this.catalogState.error)}</div>
                    <div style="display: flex; gap: var(--space-2);">
                        <button type="button" id="btn-retry-catalog" class="btn btn-sm">Retry Connection</button>
                        <a href="./setup.php" class="btn btn-sm">Open Setup</a>
                    </div>
                </div>
            `;
        }

        const quickLandmarks = [
            { key: 'Frontal_bone', label: 'Frontal Bone', sys: 'skeleton' },
            { key: 'Body_of_sternum', label: 'Sternum', sys: 'skeleton' },
            { key: 'Atlas_C1', label: 'Atlas (C1)', sys: 'skeleton' },
            { key: 'Femur__R', label: 'Femur (Right)', sys: 'skeleton' },
            { key: 'Heart', label: 'Heart', sys: 'cardiovascular' },
            { key: 'Trachea', label: 'Trachea', sys: 'respiratory' },
            { key: 'Liver', label: 'Liver', sys: 'digestive' },
            { key: 'Kidney__R', label: 'Kidney (Right)', sys: 'urinary' }
        ];

        body.innerHTML = `
            ${statusBanner}
            <div class="control-card">
                <span class="info-label">Interactive Inspection</span>
                <p class="info-text">Click any bone, muscle, vessel, nerve, or organ on the 3D body to highlight it, fly the camera to it, and inspect verified clinical notes.</p>
            </div>
            <div class="info-section">
                <span class="info-label">Quick Anatomical Landmarks</span>
                <div class="chip-list">
                    ${quickLandmarks
                        .map(
                            (lm) => `<button type="button" class="chip-btn" data-quick-key="${lm.key}" data-quick-sys="${lm.sys}">${escapeHtml(lm.label)}</button>`
                        )
                        .join('')}
                </div>
            </div>
            <div class="disclaimer-box">
                For education only, not medical advice. Anatomical models derived from Z-Anatomy and BodyParts3D (CC BY-SA 4.0).
            </div>
        `;

        body.querySelector('#btn-retry-catalog')?.addEventListener('click', () => this._loadCatalogData());
        body.querySelectorAll('[data-quick-key]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await this.viewer.selectStructure(btn.dataset.quickKey, {
                    fly: true,
                    notify: true,
                    systemHint: btn.dataset.quickSys
                });
                this._refreshSystemRowsUI();
            });
        });
    }

    async _handleStructureSelect(entry) {
        const body = document.getElementById('inspector-body');
        const clearBtn = document.getElementById('btn-clear-selection');

        if (!entry) {
            this._renderIdleInspector();
            return;
        }

        clearBtn.style.display = 'inline-flex';

        // On mobile viewports, smoothly surface the Structure Info bottom sheet
        if (window.innerWidth <= 960) {
            this._openMobileSheet('panel-inspector');
        }

        // Rule 48: Skeleton screen while resolving structure record if not cached locally
        let record = this.catalogMap.get(entry.meshKey);
        if (!record && !this.api.isOffline) {
            body.innerHTML = `
                <div style="display: flex; flex-direction: column; gap: var(--space-3);">
                    <div class="skeleton-block skel-line-lg"></div>
                    <div class="skeleton-block skel-line-sm"></div>
                    <div class="skeleton-block skel-line-md"></div>
                    <div class="skeleton-block skel-line-md"></div>
                </div>
            `;
            try {
                const res = await this.api.fetchStructure(entry.meshKey);
                if (res && res.structure) {
                    record = res.structure;
                    this.catalogMap.set(entry.meshKey, record);
                }
            } catch (_) {
                // Fallback to mesh metadata cleanly
            }
        }

        const sysDef = SYSTEM_DEFINITIONS.find((s) => s.slug === entry.systemSlug);
        const displayName = (record && record.display_name) || entry.displayName;
        const latinName = (record && record.latin_name) || '';
        const ta2Id = (record && record.ta2_id) ? `TA2 #${record.ta2_id}` : '';
        const systemName = (record && record.system_name) || (sysDef ? sysDef.name : entry.systemSlug);
        const locationText = (record && record.location_text) || `Anatomical component within the ${systemName.toLowerCase()}.`;
        const functionText = (record && record.function_text) || 'Detailed clinical description pending review.';
        const reviewStatus = (record && record.review_status) || 'needs_review';
        const sourceName = (record && record.source_name) || 'Z-Anatomy / Terminologia Anatomica (TA2)';
        const sourceUrl = (record && record.source_url) || '';
        const relatedParts = ((record && record.related_parts) || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

        const isBookmarked = this.bookmarks.some((b) => b.mesh_key === entry.meshKey);
        const structureNotes = this.notes.filter((n) => n.mesh_key === entry.meshKey);

        body.innerHTML = `
            <div>
                <div style="display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); margin-bottom: var(--space-2);">
                    <span class="badge badge-neutral">${escapeHtml(systemName)}</span>
                    <span class="badge ${reviewStatus === 'verified' ? 'badge-verified' : 'badge-review'}">
                        ${reviewStatus === 'verified' ? 'Verified Source' : 'Needs review'}
                    </span>
                </div>
                <h3 class="structure-heading">${escapeHtml(displayName)}</h3>
                ${(latinName || ta2Id) ? `<p class="structure-latin">${escapeHtml([latinName, ta2Id].filter(Boolean).join(' · '))}</p>` : ''}
            </div>

            <div style="display: flex; gap: var(--space-2);">
                <button type="button" id="btn-bookmark-part" class="btn btn-sm ${isBookmarked ? 'is-active' : ''}">
                    ${icon('bookmark')}
                    <span>${isBookmarked ? 'Bookmarked' : 'Bookmark Part'}</span>
                </button>
                <button type="button" id="btn-recenter-part" class="btn btn-sm">
                    ${icon('focus')}
                    <span>Reframe</span>
                </button>
            </div>

            <div class="info-section">
                <span class="info-label">Location</span>
                <p class="info-text">${escapeHtml(locationText)}</p>
            </div>

            <div class="info-section">
                <span class="info-label">Function &amp; Description</span>
                <p class="info-text">${escapeHtml(functionText)}</p>
            </div>

            ${relatedParts.length > 0 ? `
            <div class="info-section">
                <span class="info-label">Related Parts</span>
                <div class="chip-list">
                    ${relatedParts.map((rp) => `<button type="button" class="chip-btn" data-related-name="${escapeHtml(rp)}">${escapeHtml(rp)}</button>`).join('')}
                </div>
            </div>
            ` : ''}

            <div class="info-section">
                <span class="info-label">Personal Study Notes</span>
                <div id="part-notes-list" style="display: flex; flex-direction: column; gap: var(--space-2);">
                    ${structureNotes.length === 0
                        ? `<span class="search-item-sub">No saved notes for this structure yet.</span>`
                        : structureNotes.map((n) => `
                            <div class="saved-item">
                                <div class="control-label-row">
                                    <strong style="font-size: var(--text-xs);">${escapeHtml(n.title || displayName)}</strong>
                                    <button type="button" class="btn btn-sm" data-delete-note="${n.id}">Delete</button>
                                </div>
                                <p class="info-text" style="font-size: var(--text-xs);">${escapeHtml(n.body)}</p>
                            </div>
                        `).join('')}
                </div>
                <form id="form-part-note" style="display: flex; flex-direction: column; gap: var(--space-2); margin-top: var(--space-2);">
                    <textarea id="note-body-input" class="form-textarea" placeholder="Write your clinical or study note for ${escapeHtml(displayName)}..." required></textarea>
                    <button type="submit" id="btn-save-note" class="btn btn-sm btn-accent">Save Note</button>
                </form>
            </div>

            <div class="info-section">
                <span class="info-label">Medical Source</span>
                <p class="info-text" style="font-size: var(--text-xs); color: var(--color-text-secondary);">
                    ${escapeHtml(sourceName)}
                    ${sourceUrl ? ` — <a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">Reference link</a>` : ''}
                </p>
                <div class="disclaimer-box">For education only, not medical advice.</div>
            </div>
        `;

        body.querySelector('#btn-recenter-part')?.addEventListener('click', () => this.viewer.flyToEntry(entry));

        body.querySelectorAll('[data-related-name]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.viewer.selectStructure(btn.dataset.relatedName, { fly: true, notify: true });
            });
        });

        body.querySelector('#btn-bookmark-part')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            if (!this.api.user) {
                this._openModal('modal-auth');
                return;
            }
            const origHtml = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = `<span class="btn-spinner"></span><span>Saving...</span>`;
            try {
                if (isBookmarked) {
                    await this.api.deleteBookmark(entry.meshKey);
                } else {
                    await this.api.saveBookmark({
                        mesh_key: entry.meshKey,
                        label: displayName,
                        system_slug: entry.systemSlug,
                        camera: this.viewer.getCameraSnapshot()
                    });
                }
                await this._refreshUserSavedData();
                this._handleStructureSelect(entry);
            } catch (err) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
                this.showToast(err.message, true);
            }
        });

        body.querySelectorAll('[data-delete-note]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await this.api.deleteNote(Number(btn.dataset.deleteNote));
                await this._refreshUserSavedData();
                this._handleStructureSelect(entry);
            });
        });

        body.querySelector('#form-part-note')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!this.api.user) {
                this._openModal('modal-auth');
                return;
            }
            const saveBtn = body.querySelector('#btn-save-note');
            const textVal = body.querySelector('#note-body-input').value.trim();
            if (!textVal) return;

            saveBtn.disabled = true;
            saveBtn.innerHTML = `<span class="btn-spinner"></span><span>Saving...</span>`;
            try {
                await this.api.saveNote({
                    mesh_key: entry.meshKey,
                    structure_label: displayName,
                    title: displayName,
                    body: textVal
                });
                await this._refreshUserSavedData();
                this._handleStructureSelect(entry);
            } catch (err) {
                saveBtn.disabled = false;
                saveBtn.textContent = 'Save Note';
                this.showToast(err.message, true);
            }
        });
    }

    _bindModalsAndMobileSheets() {
        document.getElementById('btn-auth').addEventListener('click', async () => {
            if (this.api.user) {
                const name = this.api.user.name;
                await this.api.logout();
                this.bookmarks = [];
                this.notes = [];
                this._syncAuthUI();
                this.showToast(`Signed out (${name}).`);
                if (this.viewer.selectedMeshKey) {
                    const entry = this.viewer.meshRegistry.get(this.viewer.selectedMeshKey);
                    if (entry) this._handleStructureSelect(entry);
                }
                return;
            }
            this._openModal('modal-auth');
        });

        document.getElementById('btn-open-saved').addEventListener('click', () => {
            this._openModal('modal-saved');
            this._renderSavedModal();
        });

        document.querySelectorAll('[data-close-modal]').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.getElementById(btn.dataset.closeModal).classList.remove('is-open');
            });
        });

        document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
            tab.addEventListener('click', () => {
                this.authMode = tab.dataset.authTab;
                document.querySelectorAll('[data-auth-tab]').forEach((t) => t.classList.toggle('is-active', t === tab));
                document.getElementById('auth-name-wrap').style.display = this.authMode === 'register' ? 'flex' : 'none';
                document.getElementById('btn-auth-submit').textContent = this.authMode === 'register' ? 'Create Account' : 'Sign In';
                document.getElementById('auth-error').style.display = 'none';
            });
        });

        document.getElementById('form-auth').addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = document.getElementById('btn-auth-submit');
            const errBox = document.getElementById('auth-error');
            errBox.style.display = 'none';

            const name = document.getElementById('auth-name').value.trim();
            const email = document.getElementById('auth-email').value.trim();
            const password = document.getElementById('auth-password').value;

            submitBtn.disabled = true;
            submitBtn.innerHTML = `<span class="btn-spinner"></span><span>Processing...</span>`;

            try {
                if (this.authMode === 'register') {
                    await this.api.register(name, email, password);
                } else {
                    await this.api.login(email, password);
                }
                this._syncAuthUI();
                await this._refreshUserSavedData();
                document.getElementById('modal-auth').classList.remove('is-open');
                if (this.viewer.selectedMeshKey) {
                    const entry = this.viewer.meshRegistry.get(this.viewer.selectedMeshKey);
                    if (entry) this._handleStructureSelect(entry);
                }
            } catch (err) {
                errBox.textContent = err.message;
                errBox.style.display = 'flex';
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = this.authMode === 'register' ? 'Create Account' : 'Sign In';
            }
        });

        // Mobile bottom sheets (Rule 43)
        document.querySelectorAll('[data-sheet-target]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.dataset.sheetTarget;
                const panel = document.getElementById(targetId);
                const alreadyOpen = panel.classList.contains('is-sheet-open');
                document.querySelectorAll('.side-panel').forEach((p) => p.classList.remove('is-sheet-open'));
                document.querySelectorAll('[data-sheet-target]').forEach((b) => b.classList.remove('is-active'));
                if (!alreadyOpen) {
                    panel.classList.add('is-sheet-open');
                    btn.classList.add('is-active');
                }
            });
        });

        // Touch swipe-down on bottom-sheet handle
        document.querySelectorAll('.side-panel').forEach((panel) => {
            let startY = 0;
            panel.addEventListener('touchstart', (e) => {
                startY = e.touches[0].clientY;
            }, { passive: true });
            panel.addEventListener('touchend', (e) => {
                const dy = e.changedTouches[0].clientY - startY;
                if (dy > 65 && panel.scrollTop <= 0) {
                    panel.classList.remove('is-sheet-open');
                    document.querySelectorAll('[data-sheet-target]').forEach((b) => b.classList.remove('is-active'));
                }
            }, { passive: true });
        });
    }

    _openMobileSheet(panelId) {
        document.querySelectorAll('.side-panel').forEach((p) => {
            p.classList.toggle('is-sheet-open', p.id === panelId);
        });
        document.querySelectorAll('[data-sheet-target]').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.sheetTarget === panelId);
        });
    }

    _openModal(id) {
        document.getElementById(id).classList.add('is-open');
    }

    _syncAuthUI() {
        const label = document.getElementById('auth-btn-label');
        const btn = document.getElementById('btn-auth');
        if (this.api.user) {
            label.textContent = `${this.api.user.name} · Sign out`;
            btn.title = `Signed in as ${this.api.user.email}. Click to sign out.`;
        } else {
            label.textContent = 'Sign in';
            btn.title = 'Sign in or create an account';
        }
    }

    async _refreshUserSavedData() {
        if (!this.api.user) return;
        try {
            const [bmRes, noteRes] = await Promise.all([this.api.getBookmarks(), this.api.getNotes()]);
            this.bookmarks = bmRes.bookmarks || [];
            this.notes = noteRes.notes || [];
        } catch (_) {
            // Keep existing cached lists on error
        }
    }

    async _renderSavedModal() {
        const container = document.getElementById('saved-modal-content');
        if (!this.api.user) {
            container.innerHTML = `
                <div class="state-banner">
                    <div>Sign in to save anatomical bookmarks, camera viewpoints, and personal study notes to your account.</div>
                    <button type="button" id="btn-saved-signin" class="btn btn-sm btn-accent">Sign In or Create Account</button>
                </div>
            `;
            container.querySelector('#btn-saved-signin')?.addEventListener('click', () => {
                document.getElementById('modal-saved').classList.remove('is-open');
                this._openModal('modal-auth');
            });
            return;
        }

        // Rule 48: Skeleton screen while loading bookmarks & notes
        container.innerHTML = `
            <div class="skeleton-block skel-line-lg"></div>
            <div class="skeleton-block skel-line-md"></div>
            <div class="skeleton-block skel-line-md"></div>
        `;

        try {
            await this._refreshUserSavedData();
        } catch (err) {
            container.innerHTML = `
                <div class="state-banner is-error">
                    <div>${escapeHtml(err.message)}</div>
                    <button type="button" id="btn-retry-saved" class="btn btn-sm">Retry</button>
                </div>
            `;
            container.querySelector('#btn-retry-saved')?.addEventListener('click', () => this._renderSavedModal());
            return;
        }

        container.innerHTML = `
            <div>
                <span class="info-label">Saved Bookmarks (${this.bookmarks.length})</span>
                <div style="display: flex; flex-direction: column; gap: var(--space-2); margin-top: var(--space-2);">
                    ${this.bookmarks.length === 0
                        ? `<div class="state-banner">No bookmarks saved yet. Select any structure and click Bookmark Part.</div>`
                        : this.bookmarks.map((b) => `
                            <div class="saved-item">
                                <div class="control-label-row">
                                    <button type="button" class="system-toggle-main" data-fly-bm="${escapeHtml(b.mesh_key)}" data-fly-sys="${escapeHtml(b.system_slug)}">
                                        <strong style="font-size: var(--text-sm); color: var(--color-accent);">${escapeHtml(b.label)}</strong>
                                    </button>
                                    <button type="button" class="btn btn-sm" data-del-bm="${b.id}">Remove</button>
                                </div>
                            </div>
                        `).join('')}
                </div>
            </div>
            <div class="info-section">
                <span class="info-label">Personal Notes (${this.notes.length})</span>
                <div style="display: flex; flex-direction: column; gap: var(--space-2); margin-top: var(--space-2);">
                    ${this.notes.length === 0
                        ? `<div class="state-banner">No study notes written yet.</div>`
                        : this.notes.map((n) => `
                            <div class="saved-item">
                                <div class="control-label-row">
                                    <button type="button" class="system-toggle-main" data-fly-note="${escapeHtml(n.mesh_key)}">
                                        <strong style="font-size: var(--text-xs); color: var(--color-accent);">${escapeHtml(n.structure_label)}</strong>
                                    </button>
                                    <span class="search-item-sub">${escapeHtml(n.updated_at || '')}</span>
                                </div>
                                <p class="info-text" style="font-size: var(--text-xs);">${escapeHtml(n.body)}</p>
                            </div>
                        `).join('')}
                </div>
            </div>
        `;

        container.querySelectorAll('[data-fly-bm]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                document.getElementById('modal-saved').classList.remove('is-open');
                await this.viewer.selectStructure(btn.dataset.flyBm, {
                    fly: true,
                    notify: true,
                    systemHint: btn.dataset.flySys
                });
                this._refreshSystemRowsUI();
            });
        });

        container.querySelectorAll('[data-del-bm]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await this.api.deleteBookmark(Number(btn.dataset.delBm));
                this._renderSavedModal();
            });
        });

        container.querySelectorAll('[data-fly-note]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                document.getElementById('modal-saved').classList.remove('is-open');
                await this.viewer.selectStructure(btn.dataset.flyNote, { fly: true, notify: true });
            });
        });
    }
}

window.anatomexApp = new AnatomeXApp();
