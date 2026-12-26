/**
 * AnatomeX Redesigned Application Controller — "A Quiet Science Museum"
 * Implements Final Master Prompt Sections A, B & C:
 * - Zero-layout-shift overlay Info Panel (320 ms cubic-bezier(0.22, 1, 0.36, 1) open, 220 ms close),
 *   immediate skeleton on open followed by 40 ms staggered line reveal, smooth cross-fade when already open,
 *   cancellation safety on rapid clicks or halfway close.
 * - Phone 1:1 finger-tracking bottom sheet settling with spring physics.
 * - Complete loading states (Rules 13-20): app-start outline animation, slim model progress + low->medium
 *   cross-fade, Home card image shimmer, Info text skeleton, Search row skeletons, Menu/Sheet row skeletons
 *   strictly while data loads, Saved/Notes/Quiz-history list skeletons, inline button spinner + disabled,
 *   thin top page-change bar, failure message + Retry, and localhost-only ?slow=1 verification mode.
 */

import { AnatomyViewer, formatReadableMeshName } from './viewer.js?v=20261226r21';
import { SmartLabelManager } from './labels.js?v=20261226r20';
import { AnatomyApiClient, isSlowMode, isFailMode, maybeSlowDelay } from './api.js?v=20261226r11';
import { JourneyController } from './journeys.js?v=20261226r11';
import { QuizController } from './quiz.js?v=20261226r11';
import { icon } from './icons.js?v=20261226r15';

const HINTS_SEEN_KEY = 'anatomex_hints_seen_v2';
const SEARCH_HISTORY_KEY = 'anatomex_search_history_v1';

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function fmtClock(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
}

function waitMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildInfoSkeletonHtml() {
    return `
        <div class="ui-skeleton-stack" aria-label="Loading part details">
            <div class="ui-skeleton" style="width: 62%; height: 28px;"></div>
            <div style="display: flex; gap: var(--space-8); padding-top: var(--space-4);">
                <div class="ui-skeleton" style="width: 96px; height: 42px;"></div>
                <div class="ui-skeleton" style="width: 88px; height: 42px;"></div>
            </div>
            <div style="padding-top: var(--space-12);" class="ui-skeleton-stack">
                <div class="ui-skeleton" style="width: 38%; height: 20px;"></div>
                <div class="ui-skeleton" style="width: 100%;"></div>
                <div class="ui-skeleton" style="width: 92%;"></div>
            </div>
            <div style="padding-top: var(--space-12);" class="ui-skeleton-stack">
                <div class="ui-skeleton" style="width: 34%; height: 20px;"></div>
                <div class="ui-skeleton" style="width: 95%;"></div>
                <div class="ui-skeleton" style="width: 74%;"></div>
            </div>
        </div>
    `;
}

function buildRowSkeletonsHtml(count = 4, withSwitch = false) {
    const widths = ['58%', '72%', '49%', '66%', '54%'];
    let rows = '';
    for (let i = 0; i < count; i++) {
        const w = widths[i % widths.length];
        rows += `
            <div class="ui-skeleton-row" aria-hidden="true">
                <div style="display: flex; align-items: center; gap: var(--space-12); flex: 1;">
                    ${withSwitch ? `<div class="ui-skeleton" style="width: 14px; height: 14px; border-radius: 999px; flex-shrink: 0;"></div>` : ''}
                    <div style="display: flex; flex-direction: column; gap: var(--space-8); flex: 1;">
                        <div class="ui-skeleton" style="width: ${w}; height: 18px;"></div>
                        ${!withSwitch ? `<div class="ui-skeleton" style="width: 32%; height: 14px;"></div>` : ''}
                    </div>
                </div>
                <div class="ui-skeleton" style="width: ${withSwitch ? '48px' : '72px'}; height: ${withSwitch ? '26px' : '16px'}; border-radius: ${withSwitch ? '999px' : '8px'};"></div>
            </div>
        `;
    }
    return `<div class="ui-list" role="status" aria-label="Loading rows">${rows}</div>`;
}

class AnatomeXRedesignApp {
    constructor() {
        this.api = new AnatomyApiClient();
        this.models = [];
        this.modelsById = new Map();
        this.currentModel = null;
        this.activeHomeCategory = 'all';

        this.modelsLoading = true;
        this.catalogLoading = true;
        this.catalogPromise = null;
        this.modelDataLoading = false;

        this.dbStructures = [];
        this.dbStructureMap = new Map();
        this.bookmarks = [];
        this.notes = [];
        this.quizAttempts = [];

        this.viewer = null;
        this.labels = null;
        this.journeys = null;
        this.quiz = null;

        this.pcLayersCollapsed = false;
        this.pcInfoOpen = false;
        this.activeToolMode = null; // 'cut' | 'pull' | 'tour' | 'quiz' | null
        this.phoneSheetKind = null; // 'layers' | 'tools' | 'search' | 'quiz' | 'info' | null
        this.phoneSheetSnap = null; // 'peek' | 'half' | 'full' | null
        this.savedTab = 'bookmarks'; // 'bookmarks' | 'notes' | 'quiz'

        this.authMode = 'login';
        this._partSelectSeq = 0;
        this._savedLoadSeq = 0;
        this._loaderTimeout = null;
        this._toastTimer = null;
        this._topBarTimer = null;

        this._restoreTheme();
        this._mountIcons();
        this._bindGlobalControls();
        this._boot();
    }

    _restoreTheme() {
        const params = new URLSearchParams(window.location.search);
        const designParam = (params.get('design') || '').toLowerCase();
        const paletteParam = (params.get('palette') || '').toLowerCase();

        // Dark mode is permanently removed — force crisp daylight clinical light mode and wipe any old saved dark preference
        try { localStorage.removeItem('anatomex_theme_v2'); } catch (_) {}
        document.documentElement.setAttribute('data-theme', 'light');
        document.documentElement.setAttribute(
            'data-palette',
            ['teal', 'clinical-blue'].includes(paletteParam) ? paletteParam : 'teal'
        );
        document.documentElement.setAttribute(
            'data-design',
            (designParam === 'b' || designParam === 'option-b') ? 'option-b' : 'option-a'
        );
    }

    _mountIcons() {
        document.querySelectorAll('[data-icon]').forEach((el) => {
            el.innerHTML = icon(el.dataset.icon);
        });
    }

    _startTopPageBar() {
        const bar = document.getElementById('top-page-loader');
        if (!bar) return;
        clearTimeout(this._topBarTimer);
        bar.classList.remove('is-done');
        bar.classList.add('is-active');
    }

    _finishTopPageBar() {
        const bar = document.getElementById('top-page-loader');
        if (!bar) return;
        clearTimeout(this._topBarTimer);
        bar.classList.remove('is-active');
        bar.classList.add('is-done');
        this._topBarTimer = setTimeout(() => {
            bar.classList.remove('is-done');
        }, 240);
    }

    showToast(text, kind = 'default') {
        const el = document.getElementById('app-toast');
        el.className = `ui-toast is-open ${kind === 'error' ? 'is-error' : (kind === 'success' ? 'is-success' : '')}`;
        el.textContent = text;
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            el.classList.remove('is-open');
        }, 3200);
    }

    async _loadModelsCatalog() {
        this.modelsLoading = true;
        if (isSlowMode()) {
            await maybeSlowDelay(1500);
        }
        if (isFailMode() && !new URLSearchParams(window.location.search).get('model')) {
            throw new Error('Could not load the exhibit catalog right now.');
        }
        const res = await fetch('./models.json?v=20261226r20');
        if (!res.ok) throw new Error('Could not load the exhibit catalog right now.');
        const data = await res.json();
        this.models = Array.isArray(data.models) ? data.models : [];
        this.modelsById.clear();
        for (const m of this.models) {
            this.modelsById.set(m.id, m);
        }
        this.modelsLoading = false;
    }

    async _boot() {
        const appStartLoader = document.getElementById('app-start-loader');

        // 1. Load models.json catalog with App-Start Outline Animation (Rule 13 & Rule 19)
        try {
            await this._loadModelsCatalog();
            this._renderHomeExhibits();
        } catch (_) {
            this.modelsLoading = false;
            this._renderHomeFailure();
        } finally {
            if (appStartLoader) {
                appStartLoader.classList.add('is-hidden');
            }
        }

        // 2. Load session & anatomical database catalog quietly in background
        this.sessionLoading = true;
        this.sessionPromise = this.api.initSession().then(() => {
            this._syncAuthButtons();
            if (this.api.user) this._refreshSavedData().catch(() => {});
        }).finally(() => {
            this.sessionLoading = false;
        });

        this.catalogLoading = true;
        this.catalogPromise = this.api.fetchCatalog().then((res) => {
            this.dbStructures = Array.isArray(res.structures) ? res.structures : [];
            this.dbStructureMap.clear();
            for (const st of this.dbStructures) {
                this.dbStructureMap.set(st.mesh_key, st);
            }
        }).catch(() => {
            // Silently fall back to built-in model structure names
        }).finally(() => {
            this.catalogLoading = false;
        });

        // Support deep-linking straight to viewer via ?model=human_body
        const params = new URLSearchParams(window.location.search);
        const initialModel = params.get('model');
        if (initialModel && this.modelsById.has(initialModel)) {
            await this.openExhibit(initialModel);
        }
    }

    _renderHomeFailure() {
        const grid = document.getElementById('exhibit-grid');
        grid.innerHTML = `
            <div class="ui-error-box" style="grid-column: 1 / -1;">
                <div>
                    <strong>Could not load the 3D exhibits right now.</strong>
                    <p style="color: var(--text-secondary); margin-top: var(--space-4);">Check your connection and try loading the exhibit list again.</p>
                </div>
                <button type="button" id="btn-retry-home-catalog" class="ui-btn ui-btn-primary">Retry</button>
            </div>
        `;
        grid.querySelector('#btn-retry-home-catalog')?.addEventListener('click', async () => {
            this._startTopPageBar();
            try {
                await this._loadModelsCatalog();
                this._renderHomeExhibits();
            } catch (_) {
                this._renderHomeFailure();
            } finally {
                this._finishTopPageBar();
            }
        });
    }

    _renderHomeExhibits() {
        const filterBar = document.getElementById('exhibit-filter-bar');
        const categories = [
            { id: 'all', label: 'All exhibits' },
            { id: 'anatomy', label: 'Human anatomy' },
            { id: 'cell', label: 'Cells & organelles' },
            { id: 'molecular', label: 'DNA & viruses' }
        ];
        if (filterBar) {
            filterBar.innerHTML = categories.map((cat) => {
                const count = cat.id === 'all'
                    ? this.models.length
                    : this.models.filter((m) => (m.category || 'anatomy') === cat.id).length;
                const isSel = this.activeHomeCategory === cat.id;
                return `
                    <button type="button" role="tab" aria-selected="${isSel ? 'true' : 'false'}" class="exhibit-filter-pill ${isSel ? 'is-selected' : ''}" data-filter-cat="${esc(cat.id)}">
                        <span>${esc(cat.label)}</span>
                        <span class="exhibit-filter-count">${count}</span>
                    </button>
                `;
            }).join('');

            filterBar.querySelectorAll('[data-filter-cat]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    this.activeHomeCategory = btn.dataset.filterCat;
                    this._renderHomeExhibits();
                });
            });
        }

        const visibleModels = this.activeHomeCategory === 'all'
            ? this.models
            : this.models.filter((m) => (m.category || 'anatomy') === this.activeHomeCategory);

        const grid = document.getElementById('exhibit-grid');
        grid.innerHTML = visibleModels.map((m, idx) => {
            const plateNum = String(this.models.indexOf(m) + 1).padStart(2, '0');
            const layerCount = Array.isArray(m.layers) ? m.layers.length : 0;
            const unitLabel = m.unitLabel || (m.id === 'human_body' ? 'body systems' : (m.category === 'anatomy' ? 'organ layers' : 'parts'));
            return `
            <button type="button" class="exhibit-choice" style="--card-idx: ${idx};" data-open-model="${esc(m.id)}">
                <div class="exhibit-stage is-img-loading">
                    <span class="exhibit-floor-shadow" aria-hidden="true"></span>
                    <img class="exhibit-render" src="${esc(m.render)}?v=20261226r20" alt="3D render of ${esc(m.name)}" loading="lazy">
                </div>
                <div class="exhibit-placard">
                    <div class="exhibit-meta-row">
                        <span class="exhibit-index">${plateNum}</span>
                        <span>&middot;</span>
                        <span>${layerCount} ${esc(unitLabel)}</span>
                    </div>
                    <div class="exhibit-title-row">
                        <h2 class="exhibit-title">${esc(m.name)}</h2>
                    </div>
                    <p class="exhibit-subtitle">${esc(m.subtitle || m.description || '')}</p>
                    <div class="exhibit-card-footer">
                        <span>Open in 3D</span>
                        <span class="exhibit-arrow">${icon('chevronRight')}</span>
                    </div>
                    <span class="exhibit-cta"><span>Explore ${esc(m.name)}</span>${icon('chevronRight')}</span>
                </div>
            </button>`;
        }).join('');

        // Bind quick-jump medical study chips on Home
        document.querySelectorAll('[data-quick-model]').forEach((chip) => {
            if (chip.dataset.boundQuick) return;
            chip.dataset.boundQuick = '1';
            chip.addEventListener('click', async () => {
                const modelId = chip.dataset.quickModel;
                const partKey = chip.dataset.quickPart;
                const sysHint = chip.dataset.quickSys || null;
                const modelObj = this.modelsById.get(modelId);
                this._addSearchHistory({
                    modelId,
                    meshKey: partKey,
                    displayName: chip.textContent.trim(),
                    contextLabel: modelObj ? modelObj.name : 'Anatomy',
                    systemSlug: sysHint || partKey
                });
                await this.openExhibit(modelId);
                if (partKey && this.viewer) {
                    await this.viewer.selectStructure(partKey, {
                        fly: true,
                        notify: true,
                        systemHint: sysHint
                    });
                    this._renderLayersControls(document.getElementById('pc-layers-body'));
                }
            });
        });

        // Section C Rule 15: Home card image shimmer until render loads (delayed only under localhost ?slow=1)
        grid.querySelectorAll('.exhibit-stage').forEach((stageEl) => {
            const img = stageEl.querySelector('img');
            const reveal = async () => {
                if (isSlowMode()) {
                    await maybeSlowDelay(1800);
                }
                stageEl.classList.remove('is-img-loading');
            };
            if (img.complete && img.naturalWidth > 0) {
                reveal();
            } else {
                img.addEventListener('load', reveal, { once: true });
                img.addEventListener('error', () => stageEl.classList.remove('is-img-loading'), { once: true });
            }
        });

        grid.querySelectorAll('[data-open-model]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.openExhibit(btn.dataset.openModel);
            });
        });
    }

    _saveLastVisit() {
        // Removed per user preference ("Continue where you stopped" disabled)
    }

    _ensureViewerInitialized() {
        if (this.viewer) return;

        const canvas = document.getElementById('atlas-canvas');
        const hoverTip = document.getElementById('stage-hover-tip');

        this.viewer = new AnatomyViewer({
            canvas,
            onProgress: (p) => this._handleLoaderProgress(p),
            onSelect: (entry, opts) => this._handlePartSelected(entry, opts),
            onHover: (info) => {
                if (info && window.innerWidth > 900) {
                    hoverTip.textContent = info.displayName;
                    hoverTip.classList.add('is-visible');
                } else {
                    hoverTip.classList.remove('is-visible');
                }
            }
        });

        this.viewer.setDisplayNameResolver((meshKey) => this._resolvePartName(meshKey));

        this.labels = new SmartLabelManager(
            this.viewer,
            document.getElementById('stage-labels-layer'),
            document.getElementById('stage-leaders-svg'),
            (meshKey) => this.viewer.selectStructure(meshKey, { fly: true, notify: true })
        );
        this.viewer.labelManager = this.labels;

        this.journeys = new JourneyController(this.viewer, (st) => this._renderActiveModeBar(st));
        this.quiz = new QuizController(this.viewer, this.api, (st) => this._renderQuizUI(st));
        this._bindZoomLineControls();
    }

    _bindZoomLineControls() {
        const rangeEl = document.getElementById('viewer-zoom-range');
        const trackEl = document.getElementById('zoom-line-track');
        const fillEl = document.getElementById('zoom-line-fill');
        const thumbEl = document.getElementById('zoom-line-thumb');
        const readoutEl = document.getElementById('zoom-percent-readout');
        const btnIn = document.getElementById('btn-zoom-in');
        const btnOut = document.getElementById('btn-zoom-out');
        if (!trackEl || !this.viewer) return;

        const paintZoomUI = (norm, pct) => {
            const pctPos = `${(Math.max(0, Math.min(1, norm)) * 100).toFixed(1)}%`;
            if (fillEl) fillEl.style.height = pctPos;
            if (thumbEl) thumbEl.style.bottom = pctPos;
            if (rangeEl) rangeEl.value = String(Math.round(norm * 100));
            if (readoutEl) readoutEl.textContent = `${pct}%`;
        };

        this.viewer.onZoomChange = (norm, pct) => paintZoomUI(norm, pct);

        const applyFromClientY = (clientY) => {
            const rect = trackEl.getBoundingClientRect();
            const norm = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
            this.viewer.setZoomNormalized(norm, { animate: false });
        };

        let draggingZoom = false;
        trackEl.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            draggingZoom = true;
            trackEl.classList.add('is-dragging');
            trackEl.setPointerCapture(e.pointerId);
            applyFromClientY(e.clientY);
        });
        trackEl.addEventListener('pointermove', (e) => {
            if (!draggingZoom) return;
            e.preventDefault();
            applyFromClientY(e.clientY);
        });
        const stopDrag = () => {
            if (!draggingZoom) return;
            draggingZoom = false;
            trackEl.classList.remove('is-dragging');
        };
        trackEl.addEventListener('pointerup', stopDrag);
        trackEl.addEventListener('pointercancel', stopDrag);

        btnIn?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.viewer.zoomStep(0.14);
        });
        btnOut?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.viewer.zoomStep(-0.14);
        });
        rangeEl?.addEventListener('input', () => {
            this.viewer.setZoomNormalized(Number(rangeEl.value) / 100, { animate: false });
        });
    }

    _resolvePartName(meshKey) {
        if (this.currentModel && this.currentModel.parts && this.currentModel.parts[meshKey]) {
            return this.currentModel.parts[meshKey].display_name;
        }
        const dbRec = this.dbStructureMap.get(meshKey);
        if (dbRec && dbRec.display_name) return dbRec.display_name;
        return formatReadableMeshName(meshKey);
    }

    _resolveLayerFriendlyName(slug) {
        if (this.currentModel) {
            const l = this.currentModel.layers.find((item) => item.slug === slug);
            if (l) return l.name;
        }
        const map = {
            skeleton: 'Bones',
            muscles: 'Muscles',
            cardiovascular: 'Heart and blood',
            nervous: 'Nerves and brain',
            respiratory: 'Breathing',
            digestive: 'Digestion',
            urinary: 'Urinary',
            lymphatic: 'Lymph',
            skin: 'Skin'
        };
        return map[slug] || formatReadableMeshName(slug);
    }

    _resolveLayerColorToken(slug) {
        if (this.currentModel) {
            const l = this.currentModel.layers.find((item) => item.slug === slug);
            if (l && l.colorToken) return l.colorToken;
        }
        return '--sys-skeleton';
    }

    async openExhibit(modelId, { startQuiz = false } = {}) {
        const model = this.modelsById.get(modelId);
        if (!model) return;

        this._startTopPageBar();
        this.currentModel = model;
        this.activeToolMode = null;
        this.pcInfoOpen = false;
        this.modelDataLoading = true;
        this._partSelectSeq++;
        this._closePhoneSheet(false);

        const homeEl = document.getElementById('home-screen');
        const viewerEl = document.getElementById('viewer-screen');
        homeEl.hidden = true;
        viewerEl.hidden = false;
        document.body.classList.add('is-viewer-mode');

        document.getElementById('viewer-model-name').textContent = model.name;
        const scaleNoteEl = document.getElementById('viewer-scale-note');
        if (model.scaleNote) {
            scaleNoteEl.textContent = model.scaleNote;
            scaleNoteEl.hidden = false;
        } else {
            scaleNoteEl.hidden = true;
        }

        const tourBtn = document.getElementById('tool-tour');
        tourBtn.hidden = !(Array.isArray(model.tours) && model.tours.length > 0);

        document.getElementById('pc-info-panel').classList.add('is-closed');
        document.getElementById('active-mode-bar').classList.remove('is-open');
        this._syncToolbarSelection();

        // Section C Rule 16: Show menu row skeletons ONLY while model data is loading!
        this._renderLayersControls(document.getElementById('pc-layers-body'));

        // Section C Rule 14: Self-drawing outline + slim progress line (no MB or filenames)
        this._showModelLoader(model.outline === 'cell' ? 'cell' : 'body');

        this._ensureViewerInitialized();
        this.viewer.resize();
        this._syncStageToolbarCenter();
        this._syncViewerCameraInsets({ durationMs: 0, syncWithCameraFlight: false });

        try {
            if (isSlowMode()) {
                await maybeSlowDelay(650);
            }
            await this.viewer.openModel(model);
            this.modelDataLoading = false;
            this._hideModelLoader();
            this._finishTopPageBar();

            this._renderLayersControls(document.getElementById('pc-layers-body'));
            if (this.phoneSheetKind === 'layers') {
                this._renderLayersControls(document.getElementById('phone-sheet-body'));
            } else if (this.phoneSheetKind === 'tools') {
                this._renderPhoneToolsSheet(document.getElementById('phone-sheet-body'));
            }
            this._saveLastVisit(null);

            if (!localStorage.getItem(HINTS_SEEN_KEY) && !startQuiz) {
                this._showHintsCard();
            }

            if (startQuiz) {
                this._activateToolMode('quiz');
            }
        } catch (_) {
            this.modelDataLoading = false;
            this._finishTopPageBar();
            this._showLoaderRetryState();
            this._renderLayersControls(document.getElementById('pc-layers-body'));
        }
    }

    async returnToHome() {
        this._startTopPageBar();
        if (this.journeys) this.journeys.stop(false);
        if (this.quiz) this.quiz.stop(false);
        this.activeToolMode = null;
        this._partSelectSeq++;
        this._closePhoneSheet(false);

        if (isSlowMode()) {
            await maybeSlowDelay(900);
        }

        document.body.classList.remove('is-viewer-mode');
        document.getElementById('viewer-screen').hidden = true;
        document.getElementById('home-screen').hidden = false;
        this._finishTopPageBar();
    }

    _showModelLoader(kind = 'body') {
        const overlay = document.getElementById('model-loader');
        const upgBar = document.getElementById('stage-upgrade-bar');
        if (upgBar) upgBar.classList.remove('is-active');

        document.getElementById('loader-svg-body').style.display = kind === 'body' ? 'block' : 'none';
        document.getElementById('loader-svg-cell').style.display = kind === 'cell' ? 'block' : 'none';
        document.getElementById('loader-message').textContent = 'Preparing the model';
        document.getElementById('loader-progress-wrap').hidden = false;
        document.getElementById('loader-progress-fill').style.width = '18%';
        document.getElementById('btn-loader-retry').hidden = true;
        overlay.classList.remove('is-hidden');

        clearTimeout(this._loaderTimeout);
        this._loaderTimeout = setTimeout(() => {
            if (!overlay.classList.contains('is-hidden')) {
                this._showLoaderRetryState();
            }
        }, 15000);
    }

    _handleLoaderProgress(p) {
        const overlay = document.getElementById('model-loader');
        const upgBar = document.getElementById('stage-upgrade-bar');
        const upgFill = document.getElementById('stage-upgrade-fill');

        // Background low -> detailed model upgrade slim line (Section C Rule 14: no MB or filenames)
        if (p.isUpgrade && overlay.classList.contains('is-hidden')) {
            if (!upgBar || !upgFill) return;
            if (p.active) {
                upgBar.classList.add('is-active');
                upgFill.style.width = `${Math.max(18, Math.min(100, p.percent || 50))}%`;
            } else {
                upgFill.style.width = '100%';
                setTimeout(() => {
                    upgBar.classList.remove('is-active');
                }, 260);
            }
            return;
        }

        if (overlay.classList.contains('is-hidden')) return;
        if (p.error) {
            this._showLoaderRetryState();
            return;
        }
        const pct = Math.max(18, Math.min(100, p.percent || 45));
        document.getElementById('loader-progress-fill').style.width = `${pct}%`;
    }

    _hideModelLoader() {
        clearTimeout(this._loaderTimeout);
        document.getElementById('loader-progress-fill').style.width = '100%';
        document.getElementById('model-loader').classList.add('is-hidden');
    }

    _showLoaderRetryState() {
        clearTimeout(this._loaderTimeout);
        document.getElementById('loader-message').textContent = 'Could not load this model right now.';
        document.getElementById('loader-progress-wrap').hidden = true;
        const retryBtn = document.getElementById('btn-loader-retry');
        retryBtn.hidden = false;
        retryBtn.onclick = () => {
            if (this.currentModel) {
                this.openExhibit(this.currentModel.id);
            }
        };
    }

    /**
     * Section E Rule 25: Single source of truth for phone sheet max height, visible height,
     * translateY snap offset, and camera bottom inset (matches app.css 40dvh / 20dvh / full).
     */
    _getSheetMetrics() {
        const h = window.innerHeight;
        const sheetMaxH = Math.max(160, h - 64 - 64);
        const halfVisH = Math.min(sheetMaxH, Math.round(h * 0.40));
        const peekVisH = Math.min(sheetMaxH, Math.round(h * 0.20));
        return {
            sheetMaxH,
            halfVisH,
            peekVisH,
            fullOffset: 0,
            halfOffset: Math.max(0, sheetMaxH - halfVisH),
            peekOffset: Math.max(0, sheetMaxH - peekVisH)
        };
    }

    /**
     * Keep floating stage toolbar anchored ONLY to left drawer state + window width
     * (horizontal slide on info panel open happens purely via transform translate3d!).
     */
    _syncStageToolbarCenter() {
        const w = window.innerWidth;
        const isPhone = w <= 900;
        const isDocked = document.documentElement.getAttribute('data-design') === 'option-b';
        const leftInset = (!isPhone && !this.pcLayersCollapsed) ? (isDocked ? 304 : 320) : 0;
        const freeCenterX = leftInset + (w - leftInset) * 0.5;
        document.documentElement.style.setProperty('--free-center-x', `${Math.round(freeCenterX)}px`);
    }

    /**
     * Section E Rules 20, 22 & 25: Exact stage-coordinate free-area insets passed to WebGL viewer
     * so whole tapped parts fit cleanly outside panels, toolbar, topbar, and phone sheet.
     */
    _syncViewerCameraInsets({ durationMs = 260, syncWithCameraFlight = false, deferTween = false } = {}) {
        if (!this.viewer) return;
        const w = window.innerWidth;
        const isPhone = w <= 900;
        const isDocked = document.documentElement.getAttribute('data-design') === 'option-b';

        let leftInset = 16;
        let rightInset = 16;
        const topInset = 18;
        let bottomInset = isPhone ? 16 : 94;

        if (!isPhone) {
            if (!this.pcLayersCollapsed) leftInset = isDocked ? 316 : 332;
            if (this.pcInfoOpen) rightInset = isDocked ? 356 : 372;
            const shiftPx = this.pcInfoOpen ? (isDocked ? '172px' : '180px') : '0px';
            const toolbarEl = document.getElementById('pc-toolbar');
            if (toolbarEl) toolbarEl.style.setProperty('--toolbar-shift-x', shiftPx);
            const modeBarEl = document.getElementById('active-mode-bar');
            if (modeBarEl) modeBarEl.style.setProperty('--toolbar-shift-x', shiftPx);
            const zoomEl = document.getElementById('stage-zoom-control');
            if (zoomEl) zoomEl.style.setProperty('--zoom-shift-x', this.pcInfoOpen ? (isDocked ? '356px' : '364px') : '0px');
        } else if (this.phoneSheetSnap) {
            const m = this._getSheetMetrics();
            const visH = this.phoneSheetSnap === 'full'
                ? m.sheetMaxH
                : (this.phoneSheetSnap === 'half' ? m.halfVisH : m.peekVisH);
            bottomInset = visH + 16;
        }

        this.viewer.setFreeSpaceInsets(
            { top: topInset, bottom: bottomInset, left: leftInset, right: rightInset },
            { durationMs, syncWithCameraFlight, deferTween }
        );
    }

    /**
     * Render "Show or hide" controls (or row skeletons strictly while model data is loading — Rule 16).
     */
    _renderLayersControls(container) {
        if (!container || !this.currentModel) return;

        // Section C Rule 16: Menus and sheets show row skeletons ONLY while their data is loading!
        if (this.modelDataLoading || !this.viewer) {
            container.innerHTML = buildRowSkeletonsHtml(5, true);
            return;
        }

        const model = this.currentModel;
        let depthHtml = '';
        if (model.hasDepthSlider) {
            const stops = model.depthStops || ['Skin', 'Muscles', 'Organs', 'Bones'];
            const idx = this.viewer.depthStopIndex ?? 3;
            depthHtml = `
                <div style="padding-bottom: var(--space-16); margin-bottom: var(--space-12); border-bottom: 1px solid var(--border-line);">
                    <div class="ui-slider-group">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <strong>Body depth</strong>
                            <span style="font-size: var(--type-14); color: var(--text-secondary);">${esc(stops[idx])}</span>
                        </div>
                        <input class="ui-range js-depth-slider" type="range" min="0" max="3" step="1" value="${idx}" aria-label="Body depth">
                        <div class="ui-depth-stops">
                            ${stops.map((word, i) => `
                                <button type="button" class="ui-depth-stop ${i === idx ? 'is-selected' : ''}" data-depth-stop="${i}">${esc(word)}</button>
                            `).join('')}
                        </div>
                    </div>
                </div>
            `;
        }

        const rowsHtml = model.layers.map((layer, idx) => {
            const isOn = this.viewer.isLayerVisible(layer.slug);
            const isSeeThrough = this.viewer.isLayerSeeThrough(layer.slug);
            const isOnlyThis = this.viewer.isolatedLayer === layer.slug;
            const sysSt = !this.viewer.meshLayerStates ? this.viewer.systemStates.get(layer.slug) : null;
            const rowLoading = Boolean(sysSt && sysSt.loading && !sysSt.loadedQuality);
            const delayMs = Math.min(idx * 25, 200);

            return `
                <div class="ui-list-row stagger-item" style="animation-delay: ${delayMs}ms;">
                    <div class="ui-list-row-main">
                        <label class="ui-system-label" for="sw-${esc(layer.slug)}-${container.id}">
                            <span class="ui-system-dot" style="background-color: var(${esc(layer.colorToken)});"></span>
                            <span>${esc(layer.name)}</span>
                        </label>
                        ${rowLoading ? `<span class="ui-spinner" aria-label="Loading layer"></span>` : ''}
                        <label class="ui-switch">
                            <input id="sw-${esc(layer.slug)}-${container.id}" type="checkbox" ${isOn ? 'checked' : ''} data-toggle-layer="${esc(layer.slug)}" aria-label="Show ${esc(layer.name)}">
                            <span class="ui-switch-track"><span class="ui-switch-thumb"></span></span>
                        </label>
                    </div>
                    ${rowLoading ? `
                        <div style="padding: var(--space-4) var(--space-8) var(--space-4) 26px;">
                            <div class="ui-skeleton" style="width: 72%; height: 14px;"></div>
                        </div>
                    ` : (isOn ? `
                        <div class="ui-row-subactions">
                            <button type="button" class="ui-btn ui-btn-compact ${isSeeThrough ? 'is-selected' : ''}" data-seethrough-layer="${esc(layer.slug)}">
                                ${icon('seeThrough')}
                                <span>See through</span>
                            </button>
                            <button type="button" class="ui-btn ui-btn-compact ${isOnlyThis ? 'is-selected' : ''}" data-only-layer="${esc(layer.slug)}">
                                ${icon('onlyThis')}
                                <span>Show only this</span>
                            </button>
                        </div>
                    ` : '')}
                </div>
            `;
        }).join('');

        const resetRowHtml = `
            <div style="padding-top: var(--space-16);">
                <button type="button" class="ui-btn js-reset-layers" style="width: 100%;">
                    ${icon('reset')}
                    <span>Reset layers</span>
                </button>
            </div>
        `;

        container.innerHTML = `${depthHtml}<div class="ui-list">${rowsHtml}</div>${resetRowHtml}`;

        const syncAllLayerViews = () => {
            this._renderLayersControls(document.getElementById('pc-layers-body'));
            if (this.phoneSheetKind === 'layers') {
                this._renderLayersControls(document.getElementById('phone-sheet-body'));
            }
        };

        container.querySelector('.js-depth-slider')?.addEventListener('change', async (e) => {
            const p = this.viewer.setDepthStop(Number(e.target.value));
            syncAllLayerViews();
            await p;
            syncAllLayerViews();
        });

        container.querySelectorAll('[data-depth-stop]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const p = this.viewer.setDepthStop(Number(btn.dataset.depthStop));
                syncAllLayerViews();
                await p;
                syncAllLayerViews();
            });
        });

        container.querySelectorAll('[data-toggle-layer]').forEach((chk) => {
            chk.addEventListener('change', async () => {
                const p = this.viewer.setLayerVisibility(chk.dataset.toggleLayer, chk.checked);
                syncAllLayerViews();
                await p;
                syncAllLayerViews();
            });
        });

        container.querySelectorAll('[data-seethrough-layer]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await this.viewer.toggleLayerSeeThrough(btn.dataset.seethroughLayer);
                syncAllLayerViews();
            });
        });

        container.querySelectorAll('[data-only-layer]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const p = this.viewer.toggleShowOnlyLayer(btn.dataset.onlyLayer);
                syncAllLayerViews();
                await p;
                syncAllLayerViews();
            });
        });

        container.querySelector('.js-reset-layers')?.addEventListener('click', async () => {
            this.modelDataLoading = true;
            syncAllLayerViews();
            await this.viewer.openModel(this.currentModel);
            this.modelDataLoading = false;
            syncAllLayerViews();
        });
    }

    /**
     * Section B Rules 5-10 & 12:
     * - Panel lies ON TOP of canvas; never resizes canvas or alters page layout.
     * - Opens at once with a skeleton (320 ms cubic-bezier(0.22, 1, 0.36, 1)), then fades in lines 40 ms apart.
     * - Clicking another part while open keeps panel open and cross-fades content.
     * - Rapid clicks or closing halfway cleanly cancel pending token without jump or freeze.
     */
    async _handlePartSelected(entry, opts = {}) {
        const seq = ++this._partSelectSeq;
        const pcPanel = document.getElementById('pc-info-panel');

        if (!entry) {
            this.pcInfoOpen = false;
            pcPanel.classList.add('is-closed');
            if (this.phoneSheetKind === 'info') {
                this._closePhoneSheet(false);
            }
            const searchInp = document.getElementById('viewer-search-input');
            if (searchInp) searchInp.value = '';
            const clearViewerBtn = document.getElementById('btn-clear-viewer-search');
            if (clearViewerBtn) clearViewerBtn.hidden = true;
            // Close motion = 220 ms (or unified with 700 ms pre-tap return flight!)
            this._syncViewerCameraInsets({
                durationMs: opts.restoringView ? 700 : 220,
                syncWithCameraFlight: false,
                deferTween: Boolean(opts.restoringView)
            });
            return;
        }

        this._saveLastVisit(entry);
        const isPhone = window.innerWidth <= 900;
        const wasAlreadyOpen = isPhone ? (this.phoneSheetKind === 'info') : this.pcInfoOpen;

        const sysSlug = this.currentModel.singleGlb
            ? (this.viewer?._resolveMeshLayerKey?.(entry.meshKey) || entry.meshKey)
            : entry.systemSlug;
        const sysName = this.currentModel.singleGlb
            ? (this.currentModel.meshGroups ? this._resolveLayerFriendlyName(sysSlug) : this.currentModel.name)
            : this._resolveLayerFriendlyName(entry.systemSlug);
        const sysColor = this._resolveLayerColorToken(sysSlug);

        document.getElementById('pc-info-system-badge').innerHTML =
            `<span class="ui-system-dot" style="background-color: var(${esc(sysColor)});"></span><span>${esc(sysName)}</span>`;

        if (!isPhone) {
            this.pcInfoOpen = true;
            pcPanel.classList.remove('is-closed');
            this._syncViewerCameraInsets({
                durationMs: 700,
                syncWithCameraFlight: false,
                deferTween: Boolean(opts.willFly)
            });
        } else {
            if (!wasAlreadyOpen) {
                this._openPhoneSheet('info', 'half', entry.displayName, { deferTween: Boolean(opts.willFly) });
            } else {
                document.getElementById('phone-sheet-title').textContent = entry.displayName;
                this._syncViewerCameraInsets({
                    durationMs: 700,
                    syncWithCameraFlight: false,
                    deferTween: Boolean(opts.willFly)
                });
            }
        }

        const contentWrap = isPhone
            ? this._ensurePhoneInfoWrap()
            : document.getElementById('pc-info-content');

        // Look up cached record (supports both model.parts and MySQL TA2/OpenStax anatomy DB for Human Body & all 6 Z-Anatomy organs!)
        const useDb = Boolean(this.currentModel && (this.currentModel.id === 'human_body' || this.currentModel.useAnatomyDb));
        let record = (this.currentModel && this.currentModel.parts && this.currentModel.parts[entry.meshKey]) || (useDb ? this.dbStructureMap.get(entry.meshKey) : null);
        const needsNetworkFetch = (!record && !this.api.isOffline && useDb) || isSlowMode();

        if (!wasAlreadyOpen) {
            // Rule 8: Open panel at once with a skeleton (and zero heavy DOM build during the opening slide — Rule 12)
            contentWrap.classList.remove('is-crossfading');
            contentWrap.innerHTML = buildInfoSkeletonHtml();

            const minSlideSkeletonWait = waitMs(this.viewer?.reducedMotion ? 60 : 200);
            if (needsNetworkFetch) {
                if (!record && !this.api.isOffline && useDb) {
                    try {
                        const [res] = await Promise.all([this.api.fetchStructure(entry.meshKey), minSlideSkeletonWait]);
                        if (res && res.structure) {
                            record = res.structure;
                            this.dbStructureMap.set(entry.meshKey, record);
                        }
                    } catch (_) {}
                } else {
                    await Promise.all([maybeSlowDelay(1400), minSlideSkeletonWait]);
                }
            } else {
                await minSlideSkeletonWait;
            }
        } else {
            // Rule 9: Panel is ALREADY open — keep panel open and cross-fade content!
            contentWrap.classList.add('is-crossfading');
            await waitMs(125);
            if (seq !== this._partSelectSeq) return;

            if (needsNetworkFetch) {
                contentWrap.innerHTML = buildInfoSkeletonHtml();
                contentWrap.classList.remove('is-crossfading');
                if (!record && !this.api.isOffline && useDb) {
                    try {
                        const res = await this.api.fetchStructure(entry.meshKey);
                        if (res && res.structure) {
                            record = res.structure;
                            this.dbStructureMap.set(entry.meshKey, record);
                        }
                    } catch (_) {}
                } else {
                    await maybeSlowDelay(1400);
                }
                if (seq !== this._partSelectSeq) return;
                contentWrap.classList.add('is-crossfading');
                await waitMs(100);
            }
        }

        if (seq !== this._partSelectSeq) return;
        this._populateInfoContent(contentWrap, entry, record, { isPhone, sysName, sysColor });
        requestAnimationFrame(() => {
            if (seq === this._partSelectSeq) {
                contentWrap.classList.remove('is-crossfading');
            }
        });
    }

    _ensurePhoneInfoWrap() {
        const sheetBody = document.getElementById('phone-sheet-body');
        let wrap = sheetBody.querySelector('.info-content-wrap');
        if (!wrap) {
            sheetBody.innerHTML = `<div class="info-content-wrap"></div>`;
            wrap = sheetBody.querySelector('.info-content-wrap');
        }
        return wrap;
    }

    _populateInfoContent(targetContainer, entry, record, { isPhone, sysName, sysColor }) {
        const partName = (record && record.display_name) || entry.displayName;
        if (isPhone) {
            document.getElementById('phone-sheet-title').textContent = partName;
        }

        const whatItDoes = (record && record.function_text) || 'Some details are not available right now.';
        const whereItIs = (record && record.location_text) || `Part of ${sysName.toLowerCase()} inside the ${this.currentModel.name.toLowerCase()}.`;
        const nearby = ((record && record.related_parts) || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 5);
        const needsReview = !record || record.review_status === 'needs_review';
        const isSaved = this.bookmarks.some((b) => b.mesh_key === entry.meshKey);
        const partNotes = this.notes.filter((n) => n.mesh_key === entry.meshKey);

        // Rule 8: Fade in text lines 40 ms apart (--line-idx: 0, 1, 2, 3, 4, 5)
        targetContainer.innerHTML = `
            <div class="info-block info-stagger-line" style="padding-top: 0; --line-idx: 0;">
                ${!isPhone ? `<h3 style="font-size: var(--type-28);">${esc(partName)}</h3>` : ''}
                <div style="display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8);">
                    ${isPhone ? `<span class="ui-status-tag" style="background: var(--bg-subtle);"><span class="ui-system-dot" style="background-color: var(${esc(sysColor)});"></span><span>${esc(sysName)}</span></span>` : ''}
                    ${needsReview ? `<span class="ui-status-tag ui-status-warning">Needs review</span>` : ''}
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: var(--space-8); padding-top: var(--space-8);">
                    <button type="button" class="ui-btn ${isSaved ? 'is-selected' : ''} js-btn-save-part">
                        ${icon('save')}
                        <span>${isSaved ? 'Saved' : 'Save'}</span>
                    </button>
                    <button type="button" class="ui-btn js-btn-toggle-note">
                        ${icon('note')}
                        <span>Note</span>
                    </button>
                </div>
            </div>

            <div class="info-block" id="inline-note-editor" hidden>
                <label for="part-note-textarea" class="info-heading">Your note</label>
                <textarea id="part-note-textarea" class="ui-search-field" style="min-height: 92px; padding: var(--space-12); box-shadow: none;" placeholder="Write a short note to remember about ${esc(partName)}..."></textarea>
                <div style="display: flex; gap: var(--space-8);">
                    <button type="button" class="ui-btn ui-btn-primary js-submit-note">Save note</button>
                    <button type="button" class="ui-btn ui-btn-quiet js-cancel-note">Cancel</button>
                </div>
            </div>

            <div class="info-block info-stagger-line" style="--line-idx: 1;">
                <h4 class="info-heading">What it does</h4>
                <p>${esc(whatItDoes)}</p>
            </div>

            <div class="info-block info-stagger-line" style="--line-idx: 2;">
                <h4 class="info-heading">Where it is</h4>
                <p>${esc(whereItIs)}</p>
            </div>

            ${nearby.length > 0 ? `
                <div class="info-block info-stagger-line" style="--line-idx: 3;">
                    <h4 class="info-heading">Nearby parts</h4>
                    <div class="nearby-pills">
                        ${nearby.map((np) => `<button type="button" class="ui-btn ui-btn-compact" data-nearby-part="${esc(np)}">${esc(np)}</button>`).join('')}
                    </div>
                </div>
            ` : ''}

            ${partNotes.length > 0 ? `
                <div class="info-block info-stagger-line" style="--line-idx: 4;">
                    <h4 class="info-heading">Your saved notes</h4>
                    ${partNotes.map((n) => `<p style="color: var(--text-secondary);">${esc(n.body)}</p>`).join('')}
                </div>
            ` : ''}

            <div class="info-stagger-line" style="padding-top: var(--space-12); font-size: var(--type-14); color: var(--text-secondary); --line-idx: 5;">
                For education only, not medical advice.
            </div>
        `;

        targetContainer.querySelector('.js-btn-close-part')?.addEventListener('click', () => {
            this.viewer.clearSelection(true);
        });

        targetContainer.querySelectorAll('[data-nearby-part]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.viewer.selectStructure(btn.dataset.nearbyPart, { fly: true, notify: true });
            });
        });

        const noteBlock = targetContainer.querySelector('#inline-note-editor');
        targetContainer.querySelector('.js-btn-toggle-note')?.addEventListener('click', () => {
            if (!this.api.user) {
                this._openDialog('dialog-auth');
                return;
            }
            noteBlock.hidden = !noteBlock.hidden;
            if (!noteBlock.hidden) {
                targetContainer.querySelector('#part-note-textarea')?.focus();
            }
        });
        targetContainer.querySelector('.js-cancel-note')?.addEventListener('click', () => {
            noteBlock.hidden = true;
        });

        // Section C Rule 18: Inline spinner AND disabled while saving note
        targetContainer.querySelector('.js-submit-note')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            const bodyVal = targetContainer.querySelector('#part-note-textarea').value.trim();
            if (!bodyVal) return;
            btn.disabled = true;
            btn.classList.add('is-loading');
            btn.innerHTML = `<span class="ui-spinner"></span><span>Saving</span>`;
            try {
                await this.api.saveNote({
                    mesh_key: entry.meshKey,
                    structure_label: partName,
                    title: partName,
                    body: bodyVal
                });
                await this._refreshSavedData();
                this.showToast('Note saved.', 'success');
                this._populateInfoContent(targetContainer, entry, record, { isPhone, sysName, sysColor });
            } catch (_) {
                btn.disabled = false;
                btn.classList.remove('is-loading');
                btn.textContent = 'Save note';
                this.showToast('Could not save your note right now.', 'error');
            }
        });

        // Section C Rule 18: Inline spinner AND disabled while saving bookmark
        targetContainer.querySelector('.js-btn-save-part')?.addEventListener('click', async (e) => {
            if (!this.api.user) {
                this._openDialog('dialog-auth');
                return;
            }
            const btn = e.currentTarget;
            btn.disabled = true;
            btn.classList.add('is-loading');
            btn.innerHTML = `<span class="ui-spinner"></span><span>Saving</span>`;
            try {
                if (isSaved) {
                    await this.api.deleteBookmark(entry.meshKey);
                    this.showToast('Removed from Saved.');
                } else {
                    await this.api.saveBookmark({
                        mesh_key: entry.meshKey,
                        label: partName,
                        system_slug: entry.systemSlug,
                        camera: this.viewer.getCameraSnapshot()
                    });
                    this.showToast('Saved to your list.', 'success');
                }
                await this._refreshSavedData();
                this._populateInfoContent(targetContainer, entry, record, { isPhone, sysName, sysColor });
            } catch (_) {
                btn.disabled = false;
                btn.classList.remove('is-loading');
                btn.innerHTML = `${icon('save')}<span>${isSaved ? 'Saved' : 'Save'}</span>`;
                this.showToast('Could not update saved list right now.', 'error');
            }
        });
    }

    /* =========================================================================
       ACTIVE TOOL MODES (Cut view, Pull apart, Guided tour, Quiz) — Rule 28
       ========================================================================= */
    _syncToolbarSelection() {
        document.getElementById('tool-cut').classList.toggle('is-selected', this.activeToolMode === 'cut');
        document.getElementById('tool-pull').classList.toggle('is-selected', this.activeToolMode === 'pull');
        document.getElementById('tool-tour').classList.toggle('is-selected', this.activeToolMode === 'tour');
        document.getElementById('tool-quiz').classList.toggle('is-selected', this.activeToolMode === 'quiz');
    }

    _exitActiveToolMode() {
        if (this.activeToolMode === 'cut' && this.viewer) {
            this.viewer.setScalpel({ enabled: false });
        } else if (this.activeToolMode === 'pull' && this.viewer) {
            this.viewer.setExplode(0, 'all');
        } else if (this.activeToolMode === 'tour' && this.journeys) {
            this.journeys.stop(false);
        } else if (this.activeToolMode === 'quiz' && this.quiz) {
            this.quiz.stop(false);
        }
        this.activeToolMode = null;
        document.getElementById('active-mode-bar').classList.remove('is-open');
        this._syncToolbarSelection();
    }

    _activateToolMode(mode) {
        if (this.activeToolMode === mode) {
            this._exitActiveToolMode();
            return;
        }
        this._exitActiveToolMode();
        this.activeToolMode = mode;
        this._syncToolbarSelection();

        if (mode === 'cut') {
            this.viewer.setScalpel({ enabled: true, axis: 'y', offset: 0.15 });
            this._renderCutModeBar();
        } else if (mode === 'pull') {
            this.viewer.setExplode(0.45, 'all');
            this._renderPullModeBar();
        } else if (mode === 'tour') {
            this._renderTourChooserBar();
        } else if (mode === 'quiz') {
            this._startModelQuiz();
        }
    }

    _renderCutModeBar() {
        const bar = document.getElementById('active-mode-bar');
        const st = this.viewer.scalpelState;
        bar.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);">
                <strong class="serif-heading" style="font-size: var(--type-18);">Cut view</strong>
                <button type="button" class="ui-btn ui-btn-compact js-exit-mode">
                    ${icon('close')}
                    <span>Exit</span>
                </button>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: var(--space-8);">
                <button type="button" class="ui-btn ui-btn-compact ${st.axis === 'y' ? 'is-selected' : ''}" data-cut-axis="y">Top to bottom</button>
                <button type="button" class="ui-btn ui-btn-compact ${st.axis === 'x' ? 'is-selected' : ''}" data-cut-axis="x">Left to right</button>
                <button type="button" class="ui-btn ui-btn-compact ${st.axis === 'z' ? 'is-selected' : ''}" data-cut-axis="z">Front to back</button>
                <button type="button" class="ui-btn ui-btn-compact js-cut-flip">Flip side</button>
            </div>
            <div class="ui-slider-group">
                <label for="cut-depth-range" style="font-size: var(--type-14); color: var(--text-secondary);">Move cut line</label>
                <input id="cut-depth-range" class="ui-range" type="range" min="-100" max="100" value="${Math.round(st.offset * 100)}">
            </div>
        `;
        bar.classList.add('is-open');

        bar.querySelector('.js-exit-mode').addEventListener('click', () => this._exitActiveToolMode());
        bar.querySelectorAll('[data-cut-axis]').forEach((b) => {
            b.addEventListener('click', () => {
                this.viewer.setScalpel({ enabled: true, axis: b.dataset.cutAxis });
                this._renderCutModeBar();
            });
        });
        bar.querySelector('.js-cut-flip').addEventListener('click', () => {
            this.viewer.setScalpel({ enabled: true, inverted: !this.viewer.scalpelState.inverted });
        });
        bar.querySelector('#cut-depth-range').addEventListener('input', (e) => {
            this.viewer.setScalpel({ enabled: true, offset: Number(e.target.value) / 100 });
        });
    }

    _renderPullModeBar() {
        const bar = document.getElementById('active-mode-bar');
        const pct = Math.round(this.viewer.explodeAmount * 100);
        bar.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);">
                <strong class="serif-heading" style="font-size: var(--type-18);">Pull apart</strong>
                <button type="button" class="ui-btn ui-btn-compact js-exit-mode">
                    ${icon('close')}
                    <span>Exit</span>
                </button>
            </div>
            <div class="ui-slider-group">
                <div style="display: flex; justify-content: space-between; font-size: var(--type-14); color: var(--text-secondary);">
                    <label for="pull-range">Spread parts outward</label>
                    <span id="pull-pct">${pct}%</span>
                </div>
                <input id="pull-range" class="ui-range" type="range" min="0" max="100" value="${pct}">
            </div>
            <div>
                <button type="button" class="ui-btn ui-btn-compact js-put-together">Put back together</button>
            </div>
        `;
        bar.classList.add('is-open');

        bar.querySelector('.js-exit-mode').addEventListener('click', () => this._exitActiveToolMode());
        const range = bar.querySelector('#pull-range');
        range.addEventListener('input', () => {
            document.getElementById('pull-pct').textContent = `${range.value}%`;
            this.viewer.setExplode(Number(range.value) / 100, 'all');
        });
        bar.querySelector('.js-put-together').addEventListener('click', () => {
            range.value = '0';
            document.getElementById('pull-pct').textContent = '0%';
            this.viewer.setExplode(0, 'all');
        });
    }

    _renderTourChooserBar() {
        const bar = document.getElementById('active-mode-bar');
        const tours = (this.currentModel && this.currentModel.tours) || [];
        bar.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <strong class="serif-heading" style="font-size: var(--type-18);">Guided tour</strong>
                <button type="button" class="ui-btn ui-btn-compact js-exit-mode">
                    ${icon('close')}
                    <span>Exit</span>
                </button>
            </div>
            <p style="color: var(--text-secondary);">Choose a short guided journey:</p>
            <div style="display: flex; flex-wrap: wrap; gap: var(--space-8);">
                ${tours.map((t) => `<button type="button" class="ui-btn" data-begin-tour="${esc(t.id)}">${esc(t.name)}</button>`).join('')}
            </div>
        `;
        bar.classList.add('is-open');
        bar.querySelector('.js-exit-mode').addEventListener('click', () => this._exitActiveToolMode());
        bar.querySelectorAll('[data-begin-tour]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await this.journeys.start(btn.dataset.beginTour);
                this._renderLayersControls(document.getElementById('pc-layers-body'));
            });
        });
    }

    _renderActiveModeBar(st) {
        if (this.activeToolMode !== 'tour') return;
        if (!st.active || !st.journey || !st.step) {
            this._renderTourChooserBar();
            return;
        }
        const bar = document.getElementById('active-mode-bar');
        bar.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);">
                <strong class="serif-heading" style="font-size: var(--type-18);">${esc(st.step.title)}</strong>
                <button type="button" class="ui-btn ui-btn-compact js-exit-mode">
                    ${icon('close')}
                    <span>Exit</span>
                </button>
            </div>
            <p>${esc(st.step.description)}</p>
            <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-8);">
                <div style="display: flex; gap: var(--space-8);">
                    <button type="button" class="ui-btn ui-btn-compact js-tour-prev">Back</button>
                    <button type="button" class="ui-btn ui-btn-compact ui-btn-primary js-tour-play">${st.isPlaying ? 'Pause' : 'Play'}</button>
                    <button type="button" class="ui-btn ui-btn-compact js-tour-next">Next</button>
                </div>
                <span style="font-size: var(--type-14); color: var(--text-secondary);">Step ${st.stepIndex + 1} of ${st.journey.steps.length}</span>
            </div>
        `;
        bar.classList.add('is-open');
        bar.querySelector('.js-exit-mode').addEventListener('click', () => this._exitActiveToolMode());
        bar.querySelector('.js-tour-prev').addEventListener('click', () => this.journeys.prevStep());
        bar.querySelector('.js-tour-play').addEventListener('click', () => this.journeys.togglePlayPause());
        bar.querySelector('.js-tour-next').addEventListener('click', () => this.journeys.nextStep());
    }

    async _startModelQuiz() {
        try {
            await this.quiz.start({ systemFilter: 'visible', questionCount: 5 });
        } catch (_) {
            this.showToast('Turn on at least one layer to start a quiz.', 'error');
            this._exitActiveToolMode();
        }
    }

    _renderQuizUI(st) {
        const isPhone = window.innerWidth <= 900;
        const bar = document.getElementById('active-mode-bar');

        if (!st.active) {
            if (this.activeToolMode === 'quiz') {
                bar.classList.remove('is-open');
            }
            return;
        }

        let html = '';
        if (!st.finished) {
            html = `
                <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);">
                    <span style="font-size: var(--type-14); color: var(--text-secondary);">Question ${st.currentIndex + 1} of ${st.total} · ${fmtClock(st.elapsedSeconds)}</span>
                    <button type="button" class="ui-btn ui-btn-compact js-exit-quiz">
                        ${icon('close')}
                        <span>Exit</span>
                    </button>
                </div>
                <div>
                    <p style="font-size: var(--type-14); color: var(--text-secondary);">Tap this part on the 3D model:</p>
                    <h3 style="font-size: var(--type-22); margin-top: var(--space-4);">${esc(st.currentQuestion ? st.currentQuestion.displayName : '')}</h3>
                </div>
                ${st.lastFeedback ? `<p style="font-size: var(--type-14); color: var(--text-secondary);">${esc(st.lastFeedback.message)}</p>` : ''}
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <strong>Score: ${st.correctCount}</strong>
                    <button type="button" class="ui-btn ui-btn-compact js-skip-quiz">Skip this part</button>
                </div>
            `;
        } else {
            html = `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <h3 style="font-size: var(--type-22);">You got ${st.correctCount} out of ${st.total}</h3>
                    <button type="button" class="ui-btn ui-btn-compact js-exit-quiz">
                        ${icon('close')}
                        <span>Exit</span>
                    </button>
                </div>
                <p style="color: var(--text-secondary);">Time: ${fmtClock(st.elapsedSeconds)}${this.api.user ? ' · Saved to quiz history.' : ' · Sign in to save your score.'}</p>
                ${st.mistakes.length > 0 ? `
                    <div style="display: flex; flex-direction: column; gap: var(--space-8); max-height: 160px; overflow-y: auto;">
                        <strong style="font-size: var(--type-14);">Tap a missed part to see where it is:</strong>
                        ${st.mistakes.map((m) => `
                            <button type="button" class="ui-btn ui-btn-compact" style="justify-content: space-between;" data-review-part="${esc(m.target_key)}">
                                <span>${esc(m.target_name)}</span>
                                <span style="color: var(--text-secondary);">Show me</span>
                            </button>
                        `).join('')}
                    </div>
                ` : `<p>Great job — you found every part!</p>`}
                <div>
                    <button type="button" class="ui-btn ui-btn-primary js-restart-quiz">Play again</button>
                </div>
            `;
        }

        if (isPhone && this.phoneSheetKind === 'quiz') {
            const sheetBody = document.getElementById('phone-sheet-body');
            sheetBody.innerHTML = `<div style="display: flex; flex-direction: column; gap: var(--space-16);">${html}</div>`;
            this._bindQuizButtons(sheetBody);
            bar.classList.remove('is-open');
        } else {
            bar.innerHTML = html;
            bar.classList.add('is-open');
            this._bindQuizButtons(bar);
        }
    }

    _bindQuizButtons(root) {
        root.querySelector('.js-exit-quiz')?.addEventListener('click', () => {
            this._exitActiveToolMode();
            if (this.phoneSheetKind === 'quiz') this._closePhoneSheet();
        });
        root.querySelector('.js-skip-quiz')?.addEventListener('click', () => this.quiz.skipCurrent());
        root.querySelector('.js-restart-quiz')?.addEventListener('click', () => this._startModelQuiz());
        root.querySelectorAll('[data-review-part]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.viewer.selectStructure(btn.dataset.reviewPart, { fly: true, notify: false });
            });
        });
    }

    /* =========================================================================
       SEARCH (Home + Viewer + Phone Search Sheet with Row Skeletons — Rule 15)
       ========================================================================= */
    _queryParts(queryStr, modelFilterId = null) {
        const q = queryStr.trim().toLowerCase();
        if (!q) return [];

        const results = [];
        const seen = new Set();

        for (const m of this.models) {
            if (modelFilterId && m.id !== modelFilterId) continue;

            // Allow searching directly by 3D model / exhibit name on Home (e.g. "Heart", "DNA", "Neuron", "Skull")
            if (!modelFilterId && (m.name.toLowerCase().includes(q) || (m.subtitle || '').toLowerCase().includes(q))) {
                const modelKey = `${m.id}::__MODEL__`;
                if (!seen.has(modelKey)) {
                    seen.add(modelKey);
                    const nameLower = m.name.toLowerCase();
                    const rankVal = nameLower.startsWith(q) ? -3 : (nameLower.includes(q) ? -2 : 0);
                    results.push({
                        modelId: m.id,
                        meshKey: '__MODEL__',
                        displayName: m.name,
                        contextLabel: '3D Exhibit',
                        systemSlug: m.layers?.[0]?.slug || 'skeleton',
                        rank: rankVal
                    });
                }
            }

            if (m.parts) {
                for (const [mk, rec] of Object.entries(m.parts)) {
                    if (rec.display_name.toLowerCase().includes(q)) {
                        const k = `${m.id}::${mk}`;
                        if (seen.has(k)) continue;
                        seen.add(k);
                        results.push({
                            modelId: m.id,
                            meshKey: mk,
                            displayName: rec.display_name,
                            contextLabel: m.name,
                            systemSlug: m.singleGlb || mk,
                            rank: rec.display_name.toLowerCase().startsWith(q) ? 0 : 1
                        });
                    }
                }
            }

            // Search grouped Z-Anatomy organ meshes when browsing inside that organ OR from Home
            if (m.meshGroups && typeof m.meshGroups === 'object') {
                for (const [layerSlug, meshKeys] of Object.entries(m.meshGroups)) {
                    if (!Array.isArray(meshKeys)) continue;
                    for (const mk of meshKeys) {
                        const dbRec = this.dbStructureMap.get(mk);
                        const dn = (dbRec && dbRec.display_name) || formatReadableMeshName(mk);
                        if (dn.toLowerCase().includes(q)) {
                            const k = `${m.id}::${mk}`;
                            if (seen.has(k)) continue;
                            seen.add(k);
                            results.push({
                                modelId: m.id,
                                meshKey: mk,
                                displayName: dn,
                                contextLabel: m.name,
                                systemSlug: layerSlug,
                                rank: dn.toLowerCase().startsWith(q) ? 0 : 1
                            });
                        }
                    }
                }
            }
        }

        if (!modelFilterId || modelFilterId === 'human_body') {
            const seenHuman = new Set();
            for (const st of this.dbStructures) {
                const dn = st.display_name || '';
                if (dn.toLowerCase().includes(q)) {
                    seenHuman.add(st.mesh_key);
                    results.push({
                        modelId: 'human_body',
                        meshKey: st.mesh_key,
                        displayName: dn,
                        contextLabel: this._resolveLayerFriendlyName(st.system_slug),
                        systemSlug: st.system_slug,
                        rank: dn.toLowerCase().startsWith(q) ? 0 : 1
                    });
                    if (results.length >= 60) break;
                }
            }
            if (this.viewer && this.currentModel?.id === 'human_body') {
                for (const entry of this.viewer.meshRegistry.values()) {
                    if (!seenHuman.has(entry.meshKey) && entry.displayName.toLowerCase().includes(q)) {
                        results.push({
                            modelId: 'human_body',
                            meshKey: entry.meshKey,
                            displayName: entry.displayName,
                            contextLabel: this._resolveLayerFriendlyName(entry.systemSlug),
                            systemSlug: entry.systemSlug,
                            rank: entry.displayName.toLowerCase().startsWith(q) ? 0 : 1
                        });
                    }
                }
            }
        }

        results.sort((a, b) => a.rank - b.rank || a.displayName.localeCompare(b.displayName));
        return results.slice(0, 20);
    }

    /* =========================================================================
       PREMIUM MEDICAL SEARCH + PERSISTENT SEARCH HISTORY (Home, PC & Phone)
       ========================================================================= */
    _getSearchHistory(modelFilterId = null) {
        try {
            const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(arr)) return [];
            const valid = arr.filter((x) => x && x.meshKey && x.displayName && x.modelId);
            return modelFilterId ? valid.filter((x) => x.modelId === modelFilterId) : valid;
        } catch (_) {
            return [];
        }
    }

    _addSearchHistory(item) {
        if (!item || !item.meshKey || !item.displayName) return;
        try {
            const list = this._getSearchHistory(null).filter(
                (x) => !(x.modelId === item.modelId && x.meshKey === item.meshKey)
            );
            list.unshift({
                modelId: item.modelId || 'human_body',
                meshKey: item.meshKey,
                displayName: item.displayName,
                contextLabel: item.contextLabel || 'Structure',
                systemSlug: item.systemSlug || 'skeleton',
                ts: Date.now()
            });
            localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, 8)));
        } catch (_) {}
    }

    _removeSearchHistory(modelId, meshKey) {
        try {
            const next = this._getSearchHistory(null).filter(
                (x) => !(x.modelId === modelId && x.meshKey === meshKey)
            );
            localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
        } catch (_) {}
    }

    _clearSearchHistory() {
        try {
            localStorage.removeItem(SEARCH_HISTORY_KEY);
        } catch (_) {}
    }

    _getSuggestedSearchItems(modelFilterId = null) {
        if (modelFilterId && this.modelsById.has(modelFilterId)) {
            const m = this.modelsById.get(modelFilterId);
            if (m.parts && Object.keys(m.parts).length > 0) {
                return Object.entries(m.parts).slice(0, 6).map(([mk, rec]) => ({
                    modelId: m.id,
                    meshKey: mk,
                    displayName: rec.display_name,
                    contextLabel: m.name,
                    systemSlug: mk
                }));
            }
            if (m.meshGroups) {
                const picks = [];
                for (const [layerSlug, mks] of Object.entries(m.meshGroups)) {
                    if (Array.isArray(mks) && mks.length > 0) {
                        const mk = mks[0];
                        const dbRec = this.dbStructureMap.get(mk);
                        picks.push({
                            modelId: m.id,
                            meshKey: mk,
                            displayName: (dbRec && dbRec.display_name) || formatReadableMeshName(mk),
                            contextLabel: m.name,
                            systemSlug: layerSlug
                        });
                    }
                }
                if (picks.length > 0) return picks.slice(0, 6);
            }
        }
        const all = [
            { modelId: 'human_heart', meshKey: 'Left_ventricle', displayName: 'Left ventricle', contextLabel: 'Human Heart', systemSlug: 'cardiovascular' },
            { modelId: 'human_brain', meshKey: 'Corpus_callosum', displayName: 'Corpus callosum', contextLabel: 'Human Brain', systemSlug: 'nervous' },
            { modelId: 'human_skull', meshKey: 'Frontal_bone', displayName: 'Frontal bone', contextLabel: 'Human Skull', systemSlug: 'skeleton' },
            { modelId: 'human_body', meshKey: 'Femur__R', displayName: 'Femur (Right)', contextLabel: 'Bones', systemSlug: 'skeleton' },
            { modelId: 'neuron', meshKey: 'Myelin_sheath', displayName: 'Myelin sheath', contextLabel: 'Neuron', systemSlug: 'nervous' },
            { modelId: 'dna_helix', meshKey: 'Adenine', displayName: 'Adenine (DNA)', contextLabel: 'DNA Double Helix', systemSlug: 'genetic' },
            { modelId: 'mitochondrion', meshKey: 'Cristae', displayName: 'Cristae', contextLabel: 'Mitochondrion', systemSlug: 'Cristae' },
            { modelId: 'plastid', meshKey: 'Grana', displayName: 'Grana', contextLabel: 'Plastid', systemSlug: 'Grana' }
        ];
        return modelFilterId ? all.filter((x) => x.modelId === modelFilterId) : all;
    }

    _highlightSearchMatch(text, query) {
        const raw = String(text || '');
        const q = String(query || '').trim();
        if (!q) return esc(raw);
        const idx = raw.toLowerCase().indexOf(q.toLowerCase());
        if (idx === -1) return esc(raw);
        return `${esc(raw.slice(0, idx))}<mark class="ui-search-mark">${esc(raw.slice(idx, idx + q.length))}</mark>${esc(raw.slice(idx + q.length))}`;
    }

    _searchItemDotToken(item) {
        const model = this.modelsById.get(item.modelId);
        if (model) {
            const matchLayer = (model.layers || []).find((l) => l.slug === item.systemSlug || l.slug === item.meshKey);
            if (matchLayer && matchLayer.colorToken) return matchLayer.colorToken;
            if (model.layers?.[0]?.colorToken) return model.layers[0].colorToken;
        }
        const slug = String(item.systemSlug || 'skeleton');
        const map = {
            skeleton: '--sys-skeleton',
            muscles: '--sys-muscles',
            cardiovascular: '--sys-cardiovascular',
            nervous: '--sys-nervous',
            respiratory: '--sys-respiratory',
            digestive: '--sys-digestive',
            urinary: '--sys-urinary',
            lymphatic: '--sys-lymphatic',
            skin: '--sys-skin',
            genetic: '--sys-genetic'
        };
        return map[slug] || '--sys-skeleton';
    }

    _searchModelFriendlyName(modelId) {
        const m = this.modelsById.get(modelId);
        return m ? m.name : 'Human Body';
    }

    _buildSearchOptionRowHtml(item, idx, { isHistory = false, query = '', selected = false } = {}) {
        const dotVar = this._searchItemDotToken(item);
        const modelLabel = this._searchModelFriendlyName(item.modelId);
        const subText = item.contextLabel && item.contextLabel !== modelLabel
            ? `${modelLabel} · ${item.contextLabel}`
            : modelLabel;
        const badgeHtml = isHistory
            ? `<span class="ui-search-opt-badge">${icon('history')}</span>`
            : `<span class="ui-search-opt-badge"><span class="ui-system-dot" style="background-color: var(${dotVar});"></span></span>`;
        const titleHtml = isHistory ? esc(item.displayName) : this._highlightSearchMatch(item.displayName, query);

        return `
            <div class="ui-search-row-wrap ${selected ? 'is-selected' : ''}" data-row-idx="${idx}">
                <button type="button" class="ui-search-option ${selected ? 'is-selected' : ''}" data-idx="${idx}" role="option" aria-selected="${selected ? 'true' : 'false'}">
                    <span class="ui-search-opt-left">
                        ${badgeHtml}
                        <span class="ui-search-opt-text">
                            <span class="ui-search-opt-title">${titleHtml}</span>
                            <span class="ui-search-opt-sub">${esc(subText)}</span>
                        </span>
                    </span>
                    <span class="ui-search-opt-right">
                        <span class="ui-search-tag">${esc(item.contextLabel)}</span>
                        <span class="ui-search-opt-arrow">${icon('chevronRight')}</span>
                    </span>
                </button>
                ${isHistory ? `
                    <button type="button" class="ui-search-remove-btn" data-remove-hist="${idx}" title="Remove from history" aria-label="Remove ${esc(item.displayName)} from history">
                        ${icon('close')}
                    </button>
                ` : ''}
            </div>
        `;
    }

    _bindSearchDropdown(inputEl, resultsEl, getModelFilter) {
        let currentItems = [];
        let activeIdx = 0;
        let queryToken = 0;

        const clearBtn = inputEl.id === 'home-search-input'
            ? document.getElementById('btn-clear-home-search')
            : document.getElementById('btn-clear-viewer-search');

        const syncClearBtn = () => {
            if (clearBtn) clearBtn.hidden = inputEl.value.trim().length === 0;
        };

        const choose = async (item) => {
            resultsEl.classList.remove('is-open');
            inputEl.value = item.displayName;
            syncClearBtn();
            this._addSearchHistory(item);
            if (!this.currentModel || this.currentModel.id !== item.modelId || document.getElementById('viewer-screen').hidden) {
                await this.openExhibit(item.modelId);
            }
            if (item.meshKey && item.meshKey !== '__MODEL__') {
                await this.viewer.selectStructure(item.meshKey, {
                    fly: true,
                    notify: true,
                    systemHint: item.systemSlug
                });
            }
            this._renderLayersControls(document.getElementById('pc-layers-body'));
        };

        const renderEmptyOrHistory = () => {
            const filterId = getModelFilter();
            const history = this._getSearchHistory(filterId);
            const suggestions = this._getSuggestedSearchItems(filterId);
            currentItems = history.length > 0 ? history : suggestions;
            activeIdx = 0;

            const historyHtml = history.length > 0 ? `
                <div class="ui-search-section-head">
                    <span>Recent searches</span>
                    <button type="button" class="ui-search-clear-history js-clear-history">Clear all</button>
                </div>
                ${history.map((it, i) => this._buildSearchOptionRowHtml(it, i, { isHistory: true, selected: i === 0 })).join('')}
            ` : '';

            const suggestHtml = `
                <div class="ui-search-section-head">
                    <span>${history.length > 0 ? 'Quick study jumps' : 'Suggested structures'}</span>
                </div>
                <div class="ui-search-suggest-wrap">
                    ${suggestions.map((s, si) => `
                        <button type="button" class="ui-search-suggest-pill" data-sugg-idx="${si}">
                            <span class="ui-system-dot" style="width: 8px; height: 8px; background-color: var(${this._searchItemDotToken(s)});"></span>
                            <span>${esc(s.displayName)}</span>
                        </button>
                    `).join('')}
                </div>
            `;

            resultsEl.innerHTML = `
                <div class="ui-search-scroll">${historyHtml}${suggestHtml}</div>
                <div class="ui-search-footer">
                    <span class="ui-search-footer-keys"><span><kbd>&uarr;</kbd> <kbd>&darr;</kbd> Move</span><span><kbd>Enter</kbd> Open in 3D</span></span>
                    <span><kbd>Esc</kbd> Close</span>
                </div>
            `;

            resultsEl.querySelectorAll('.ui-search-option').forEach((btn) => {
                btn.addEventListener('click', () => choose(currentItems[Number(btn.dataset.idx)]));
            });
            resultsEl.querySelectorAll('[data-remove-hist]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const it = history[Number(btn.dataset.removeHist)];
                    if (it) this._removeSearchHistory(it.modelId, it.meshKey);
                    renderEmptyOrHistory();
                    inputEl.focus();
                });
            });
            resultsEl.querySelector('.js-clear-history')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this._clearSearchHistory();
                renderEmptyOrHistory();
                inputEl.focus();
            });
            resultsEl.querySelectorAll('[data-sugg-idx]').forEach((btn) => {
                btn.addEventListener('click', () => choose(suggestions[Number(btn.dataset.suggIdx)]));
            });

            resultsEl.classList.add('is-open');
        };

        const runQuery = async () => {
            const token = ++queryToken;
            syncClearBtn();
            const q = inputEl.value.trim();
            if (!q) {
                renderEmptyOrHistory();
                return;
            }

            // Section C Rule 15: Search row skeletons while catalog is loading or under ?slow=1
            if (this.catalogLoading || isSlowMode()) {
                resultsEl.innerHTML = `<div class="ui-search-scroll">${buildRowSkeletonsHtml(4, false)}</div>`;
                resultsEl.classList.add('is-open');
                if (this.catalogLoading && this.catalogPromise) {
                    await this.catalogPromise;
                }
                if (isSlowMode()) {
                    await maybeSlowDelay(1300);
                }
                if (token !== queryToken) return;
            }

            currentItems = this._queryParts(q, getModelFilter());
            activeIdx = 0;

            if (currentItems.length === 0) {
                const suggestions = this._getSuggestedSearchItems(getModelFilter()).slice(0, 4);
                resultsEl.innerHTML = `
                    <div class="ui-search-scroll">
                        <div class="ui-search-empty">
                            <strong>No structure matched "${esc(q)}"</strong>
                            <span>Try a simpler name like Femur, Rib, Frontal bone, Cristae, or Grana.</span>
                        </div>
                        <div class="ui-search-suggest-wrap" style="justify-content: center;">
                            ${suggestions.map((s, si) => `
                                <button type="button" class="ui-search-suggest-pill" data-empty-sugg="${si}">${esc(s.displayName)}</button>
                            `).join('')}
                        </div>
                    </div>
                `;
                resultsEl.querySelectorAll('[data-empty-sugg]').forEach((btn) => {
                    btn.addEventListener('click', () => choose(suggestions[Number(btn.dataset.emptySugg)]));
                });
            } else {
                const countLabel = currentItems.length === 1 ? '1 matching structure' : `${currentItems.length} matching structures`;
                resultsEl.innerHTML = `
                    <div class="ui-search-scroll">
                        <div class="ui-search-section-head"><span>${countLabel}</span></div>
                        ${currentItems.map((it, i) => this._buildSearchOptionRowHtml(it, i, { query: q, selected: i === 0 })).join('')}
                    </div>
                    <div class="ui-search-footer">
                        <span class="ui-search-footer-keys"><span><kbd>&uarr;</kbd> <kbd>&darr;</kbd> Move</span><span><kbd>Enter</kbd> Open in 3D</span></span>
                        <span><kbd>Esc</kbd> Close</span>
                    </div>
                `;
                resultsEl.querySelectorAll('.ui-search-option').forEach((btn) => {
                    btn.addEventListener('click', () => choose(currentItems[Number(btn.dataset.idx)]));
                });
            }
            resultsEl.classList.add('is-open');
        };

        inputEl.addEventListener('focus', () => {
            syncClearBtn();
            if (!inputEl.value.trim()) {
                renderEmptyOrHistory();
            } else {
                runQuery();
            }
        });
        inputEl.addEventListener('input', runQuery);

        clearBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            inputEl.value = '';
            syncClearBtn();
            inputEl.focus();
            renderEmptyOrHistory();
        });

        inputEl.addEventListener('keydown', (e) => {
            if (!resultsEl.classList.contains('is-open')) return;
            if (e.key === 'Escape') {
                resultsEl.classList.remove('is-open');
                inputEl.blur();
                return;
            }
            if (currentItems.length === 0) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                activeIdx = Math.min(currentItems.length - 1, activeIdx + 1);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                activeIdx = Math.max(0, activeIdx - 1);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                choose(currentItems[activeIdx] || currentItems[0]);
                return;
            } else {
                return;
            }
            resultsEl.querySelectorAll('.ui-search-row-wrap').forEach((row, i) => {
                row.classList.toggle('is-selected', i === activeIdx);
                const opt = row.querySelector('.ui-search-option');
                if (opt) {
                    opt.classList.toggle('is-selected', i === activeIdx);
                    opt.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false');
                }
                if (i === activeIdx) row.scrollIntoView({ block: 'nearest' });
            });
        });

        document.addEventListener('click', (e) => {
            if (!inputEl.closest('.ui-search')?.contains(e.target)) {
                resultsEl.classList.remove('is-open');
            }
        });
    }

    /* =========================================================================
       PHONE 1:1 FINGER-TRACKING SPRING BOTTOM SHEET (Section B Rule 11)
       ========================================================================= */
    _openPhoneSheet(kind, snap = 'half', customTitle = null, opts = {}) {
        this.phoneSheetKind = kind;
        this.phoneSheetSnap = snap;

        const sheet = document.getElementById('phone-sheet');
        const scrim = document.getElementById('phone-sheet-scrim');
        const titleEl = document.getElementById('phone-sheet-title');
        const bodyEl = document.getElementById('phone-sheet-body');

        document.querySelectorAll('[data-phone-sheet]').forEach((btn) => {
            btn.classList.toggle('is-selected', btn.dataset.phoneSheet === kind);
        });

        const titles = {
            layers: 'Show or hide',
            tools: 'Tools',
            search: 'Find a part',
            quiz: 'Quiz',
            info: customTitle || 'Part details'
        };
        titleEl.textContent = titles[kind] || 'Details';

        sheet.removeAttribute('aria-hidden');
        sheet.inert = false;
        sheet.classList.remove('is-closing', 'is-dragging');
        sheet.style.transform = '';
        sheet.setAttribute('data-snap', snap);
        scrim.classList.toggle('is-open', snap === 'full');

        if (kind === 'layers') {
            this._renderLayersControls(bodyEl);
        } else if (kind === 'tools') {
            this._renderPhoneToolsSheet(bodyEl);
        } else if (kind === 'search') {
            this._renderPhoneSearchSheet(bodyEl);
        } else if (kind === 'quiz') {
            this.activeToolMode = 'quiz';
            if (this.modelDataLoading) {
                bodyEl.innerHTML = buildRowSkeletonsHtml(3, false);
            } else {
                this._startModelQuiz();
            }
        }

        const deferTween = Boolean(opts && opts.deferTween);
        this._syncViewerCameraInsets({
            durationMs: deferTween ? 700 : 320,
            syncWithCameraFlight: false,
            deferTween
        });
    }

    _closePhoneSheet(updateLayout = true) {
        const sheet = document.getElementById('phone-sheet');
        const scrim = document.getElementById('phone-sheet-scrim');
        this.phoneSheetKind = null;
        this.phoneSheetSnap = null;

        sheet.classList.remove('is-dragging');
        sheet.style.transform = '';
        sheet.removeAttribute('data-snap');
        sheet.setAttribute('aria-hidden', 'true');
        sheet.inert = true;
        scrim.classList.remove('is-open');
        document.querySelectorAll('[data-phone-sheet]').forEach((btn) => btn.classList.remove('is-selected'));

        if (updateLayout) {
            this._syncViewerCameraInsets({ durationMs: 220, syncWithCameraFlight: false });
        }
    }

    _renderPhoneToolsSheet(container) {
        // Section C Rule 16: Row skeletons ONLY while model data is loading
        if (this.modelDataLoading || !this.viewer) {
            container.innerHTML = buildRowSkeletonsHtml(4, false);
            return;
        }

        const namesOn = this.labels ? this.labels.enabled : true;
        const hasTours = Array.isArray(this.currentModel?.tours) && this.currentModel.tours.length > 0;

        container.innerHTML = `
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-12);">
                <button type="button" class="ui-btn js-m-reset">${icon('reset')}<span>Reset</span></button>
                <button type="button" class="ui-btn ${namesOn ? 'is-selected' : ''} js-m-names">${icon('names')}<span>Show names</span></button>
                <button type="button" class="ui-btn ${this.activeToolMode === 'cut' ? 'is-selected' : ''} js-m-cut">${icon('cut')}<span>Cut view</span></button>
                <button type="button" class="ui-btn ${this.activeToolMode === 'pull' ? 'is-selected' : ''} js-m-pull">${icon('pullApart')}<span>Pull apart</span></button>
                ${hasTours ? `<button type="button" class="ui-btn ${this.activeToolMode === 'tour' ? 'is-selected' : ''} js-m-tour" style="grid-column: span 2;">${icon('tour')}<span>Guided tour</span></button>` : ''}
            </div>
        `;

        container.querySelector('.js-m-reset').addEventListener('click', () => {
            this._exitActiveToolMode();
            this.viewer.resetView();
            this._closePhoneSheet();
        });
        container.querySelector('.js-m-names').addEventListener('click', () => {
            const next = !this.labels.enabled;
            this.labels.setEnabled(next);
            document.getElementById('tool-names').classList.toggle('is-selected', next);
            this._renderPhoneToolsSheet(container);
        });
        container.querySelector('.js-m-cut').addEventListener('click', () => {
            this._closePhoneSheet();
            this._activateToolMode('cut');
        });
        container.querySelector('.js-m-pull').addEventListener('click', () => {
            this._closePhoneSheet();
            this._activateToolMode('pull');
        });
        container.querySelector('.js-m-tour')?.addEventListener('click', () => {
            this._closePhoneSheet();
            this._activateToolMode('tour');
        });
    }

    _renderPhoneSearchSheet(container) {
        const modelId = this.currentModel?.id || null;
        container.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 12px;">
                <div class="ui-search-field" style="min-height: 48px; box-shadow: none;">
                    <span class="ui-search-lead-icon">${icon('search')}</span>
                    <input id="phone-search-input" class="ui-search-input" type="text" placeholder="Search any structure..." autocomplete="off">
                    <button type="button" id="btn-clear-phone-search" class="ui-search-clear-btn" aria-label="Clear search" hidden>${icon('close')}</button>
                </div>
                <div id="phone-search-list" style="display: flex; flex-direction: column; gap: 4px;"></div>
            </div>
        `;
        const inp = container.querySelector('#phone-search-input');
        const list = container.querySelector('#phone-search-list');
        const clearBtn = container.querySelector('#btn-clear-phone-search');
        let queryToken = 0;

        const pickItem = async (picked) => {
            this._addSearchHistory(picked);
            this._closePhoneSheet();
            await this.viewer.selectStructure(picked.meshKey, {
                fly: true,
                notify: true,
                systemHint: picked.systemSlug
            });
        };

        const renderPhoneHistory = () => {
            if (this.catalogLoading) {
                list.innerHTML = buildRowSkeletonsHtml(4, false);
                return;
            }
            const history = this._getSearchHistory(modelId);
            const suggestions = this._getSuggestedSearchItems(modelId);
            const histHtml = history.length > 0 ? `
                <div class="ui-search-section-head">
                    <span>Recent searches</span>
                    <button type="button" class="ui-search-clear-history js-phone-clear-hist">Clear all</button>
                </div>
                ${history.map((it, i) => this._buildSearchOptionRowHtml(it, i, { isHistory: true })).join('')}
            ` : '';
            const suggHtml = `
                <div class="ui-search-section-head"><span>${history.length > 0 ? 'Quick study jumps' : 'Suggested structures'}</span></div>
                <div class="ui-search-suggest-wrap">
                    ${suggestions.map((s, si) => `
                        <button type="button" class="ui-search-suggest-pill" data-psugg="${si}">
                            <span class="ui-system-dot" style="width: 8px; height: 8px; background-color: var(${this._searchItemDotToken(s)});"></span>
                            <span>${esc(s.displayName)}</span>
                        </button>
                    `).join('')}
                </div>
            `;
            list.innerHTML = histHtml + suggHtml;
            list.querySelectorAll('.ui-search-option').forEach((btn) => {
                btn.addEventListener('click', () => pickItem(history[Number(btn.dataset.idx)]));
            });
            list.querySelectorAll('[data-remove-hist]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const it = history[Number(btn.dataset.removeHist)];
                    if (it) this._removeSearchHistory(it.modelId, it.meshKey);
                    renderPhoneHistory();
                });
            });
            list.querySelector('.js-phone-clear-hist')?.addEventListener('click', () => {
                this._clearSearchHistory();
                renderPhoneHistory();
            });
            list.querySelectorAll('[data-psugg]').forEach((btn) => {
                btn.addEventListener('click', () => pickItem(suggestions[Number(btn.dataset.psugg)]));
            });
        };

        renderPhoneHistory();
        setTimeout(() => inp.focus(), 60);

        clearBtn.addEventListener('click', () => {
            inp.value = '';
            clearBtn.hidden = true;
            renderPhoneHistory();
            inp.focus();
        });

        inp.addEventListener('input', async () => {
            const token = ++queryToken;
            const q = inp.value.trim();
            clearBtn.hidden = q.length === 0;
            if (!q) {
                renderPhoneHistory();
                return;
            }
            if (this.catalogLoading || isSlowMode()) {
                list.innerHTML = buildRowSkeletonsHtml(4, false);
                if (this.catalogLoading && this.catalogPromise) await this.catalogPromise;
                if (isSlowMode()) await maybeSlowDelay(1300);
                if (token !== queryToken) return;
            }
            const items = this._queryParts(q, modelId);
            if (items.length === 0) {
                list.innerHTML = `<div class="ui-search-empty"><strong>No matching structure</strong><span>Try another word like Femur, Rib, or DNA.</span></div>`;
                return;
            }
            list.innerHTML = `
                <div class="ui-search-section-head"><span>${items.length} matches</span></div>
                ${items.map((it, idx) => this._buildSearchOptionRowHtml(it, idx, { query: q })).join('')}
            `;
            list.querySelectorAll('.ui-search-option').forEach((btn) => {
                btn.addEventListener('click', () => pickItem(items[Number(btn.dataset.idx)]));
            });
        });
    }

    _getSnapOffsetPx(snap) {
        const m = this._getSheetMetrics();
        if (snap === 'full') return m.fullOffset;
        if (snap === 'half') return m.halfOffset;
        if (snap === 'peek') return m.peekOffset;
        return m.sheetMaxH + 40;
    }

    _bindSheetDragAndDismiss() {
        const sheet = document.getElementById('phone-sheet');
        const grabber = document.getElementById('phone-sheet-grabber');
        const header = document.getElementById('phone-sheet-header');
        const scrim = document.getElementById('phone-sheet-scrim');

        document.getElementById('btn-close-phone-sheet').addEventListener('click', (e) => {
            e.stopPropagation();
            if (this.phoneSheetKind === 'info' && this.viewer) {
                this.viewer.clearSelection(true, { restoreView: true });
            } else {
                this._closePhoneSheet();
            }
        });
        scrim.addEventListener('click', () => this._closePhoneSheet());

        document.getElementById('atlas-canvas').addEventListener('pointerdown', () => {
            if (document.getElementById('hints-card').classList.contains('is-open')) {
                this._dismissHintsCard();
            }
            if (window.innerWidth <= 900 && this.phoneSheetKind && ['layers', 'tools', 'search'].includes(this.phoneSheetKind)) {
                this._closePhoneSheet();
            }
        });

        // Section B Rule 11: Live 1:1 finger tracking + velocity spring snap
        let activePointerId = null;
        let startY = 0;
        let baseOffsetPx = 0;
        let currentTranslatePx = 0;
        let hasMoved = false;
        let lastY = 0;
        let lastTime = 0;
        let velocityY = 0; // px / ms

        const beginDrag = (e) => {
            if (!this.phoneSheetSnap) return;
            if (e.target.closest('button')) return;
            activePointerId = e.pointerId;
            startY = e.clientY;
            lastY = e.clientY;
            lastTime = performance.now();
            velocityY = 0;
            hasMoved = false;
            baseOffsetPx = this._getSnapOffsetPx(this.phoneSheetSnap);
            currentTranslatePx = baseOffsetPx;
            e.currentTarget.setPointerCapture(e.pointerId);
        };

        const moveDrag = (e) => {
            if (e.pointerId !== activePointerId) return;
            const dy = e.clientY - startY;
            if (!hasMoved && Math.abs(dy) > 3) {
                hasMoved = true;
                sheet.classList.add('is-dragging');
            }
            if (!hasMoved) return;

            const now = performance.now();
            const dt = Math.max(1, now - lastTime);
            const instVy = (e.clientY - lastY) / dt;
            velocityY = velocityY * 0.45 + instVy * 0.55;
            lastY = e.clientY;
            lastTime = now;

            const rawY = baseOffsetPx + dy;
            // Gentle rubber-band resistance when pulling above the 'full' top stop
            currentTranslatePx = rawY < 0 ? rawY * 0.22 : rawY;
            sheet.style.transform = `translate3d(0, ${currentTranslatePx.toFixed(1)}px, 0)`;
        };

        const endDrag = (e) => {
            if (e.pointerId !== activePointerId) return;
            activePointerId = null;

            if (!hasMoved) {
                // Tap on grabber cycles half -> full -> peek -> half with spring
                if (e.currentTarget === grabber) {
                    this.phoneSheetSnap = this.phoneSheetSnap === 'half'
                        ? 'full'
                        : (this.phoneSheetSnap === 'full' ? 'peek' : 'half');
                    sheet.setAttribute('data-snap', this.phoneSheetSnap);
                    scrim.classList.toggle('is-open', this.phoneSheetSnap === 'full');
                    this._syncViewerCameraInsets({ durationMs: 320, syncWithCameraFlight: false });
                }
                return;
            }

            // Release inline drag transform so CSS 360ms var(--ease-spring) settles smoothly!
            sheet.classList.remove('is-dragging');
            sheet.style.transform = '';

            const projectedY = currentTranslatePx + velocityY * 155;
            const fullY = 0;
            const halfY = this._getSnapOffsetPx('half');
            const peekY = this._getSnapOffsetPx('peek');
            const closeThreshold = peekY + Math.round(window.innerHeight * 0.11);

            if (projectedY > closeThreshold || (velocityY > 0.85 && currentTranslatePx > halfY)) {
                if (this.phoneSheetKind === 'info' && this.viewer) {
                    this.viewer.clearSelection(true, { restoreView: true });
                } else {
                    this._closePhoneSheet();
                }
                return;
            }

            const candidates = [
                { snap: 'full', dist: Math.abs(projectedY - fullY) },
                { snap: 'half', dist: Math.abs(projectedY - halfY) },
                { snap: 'peek', dist: Math.abs(projectedY - peekY) }
            ];
            candidates.sort((a, b) => a.dist - b.dist);
            this.phoneSheetSnap = candidates[0].snap;

            sheet.setAttribute('data-snap', this.phoneSheetSnap);
            scrim.classList.toggle('is-open', this.phoneSheetSnap === 'full');
            this._syncViewerCameraInsets({ durationMs: 340, syncWithCameraFlight: false });
        };

        for (const handleEl of [grabber, header]) {
            handleEl.addEventListener('pointerdown', beginDrag);
            handleEl.addEventListener('pointermove', moveDrag);
            handleEl.addEventListener('pointerup', endDrag);
            handleEl.addEventListener('pointercancel', endDrag);
        }
    }

    /* =========================================================================
       HINTS, AUTH, SAVED / NOTES / QUIZ HISTORY DIALOG (Section C Rules 17-19)
       ========================================================================= */
    _showHintsCard() {
        document.getElementById('hints-card').classList.add('is-open');
    }

    _dismissHintsCard() {
        document.getElementById('hints-card').classList.remove('is-open');
        try {
            localStorage.setItem(HINTS_SEEN_KEY, '1');
        } catch (_) {}
    }

    _openDialog(id) {
        document.getElementById(id).classList.add('is-open');
    }

    _syncAuthButtons() {
        const text = this.api.user ? `${this.api.user.name} · Sign out` : 'Sign in';
        document.querySelectorAll('.signin-label').forEach((el) => {
            el.textContent = text;
        });
    }

    async _refreshSavedData() {
        if (!this.api.user) return;
        const [bRes, nRes, qRes] = await Promise.all([
            this.api.getBookmarks(),
            this.api.getNotes(),
            this.api.getQuizAttempts()
        ]);
        this.bookmarks = bRes.bookmarks || [];
        this.notes = nRes.notes || [];
        this.quizAttempts = qRes.attempts || [];
    }

    async _openSavedDialog(tab = this.savedTab) {
        this.savedTab = tab || 'bookmarks';
        this._openDialog('dialog-saved');

        const tabsWrap = document.getElementById('saved-dialog-tabs');
        const body = document.getElementById('saved-dialog-body');

        tabsWrap.querySelectorAll('[data-saved-tab]').forEach((btn) => {
            const active = btn.dataset.savedTab === this.savedTab;
            btn.classList.toggle('is-selected', active);
            btn.setAttribute('aria-selected', String(active));
        });

        if (this.sessionLoading && this.sessionPromise) {
            tabsWrap.hidden = false;
            body.innerHTML = buildRowSkeletonsHtml(4, false);
            await this.sessionPromise;
        }

        if (!this.api.user) {
            if (isSlowMode()) {
                tabsWrap.hidden = false;
                body.innerHTML = buildRowSkeletonsHtml(4, false);
                await maybeSlowDelay(1400);
            }
            tabsWrap.hidden = true;
            body.innerHTML = `
                <p style="color: var(--text-secondary);">Sign in to keep saved parts, personal study notes, and your quiz history across sessions.</p>
                <div>
                    <button type="button" class="ui-btn ui-btn-primary" id="btn-saved-go-signin">Sign in or create account</button>
                </div>
            `;
            body.querySelector('#btn-saved-go-signin').addEventListener('click', () => {
                document.getElementById('dialog-saved').classList.remove('is-open');
                this._openDialog('dialog-auth');
            });
            return;
        }

        tabsWrap.hidden = false;
        const loadSeq = ++this._savedLoadSeq;

        // Section C Rule 17: List skeletons for Saved parts, Notes, and Quiz history
        body.innerHTML = buildRowSkeletonsHtml(4, false);

        try {
            await this._refreshSavedData();
            if (loadSeq !== this._savedLoadSeq) return;
            this._renderSavedTabContent(body);
        } catch (_) {
            if (loadSeq !== this._savedLoadSeq) return;
            // Section C Rule 19: Failure message and Retry
            body.innerHTML = `
                <div class="ui-error-box">
                    <div>
                        <strong>Could not load your saved items right now.</strong>
                        <p style="color: var(--text-secondary); margin-top: var(--space-4);">Please try again in a moment.</p>
                    </div>
                    <button type="button" id="btn-retry-saved" class="ui-btn ui-btn-primary">Retry</button>
                </div>
            `;
            body.querySelector('#btn-retry-saved')?.addEventListener('click', () => this._openSavedDialog(this.savedTab));
        }
    }

    _renderSavedTabContent(body) {
        if (this.savedTab === 'bookmarks') {
            if (this.bookmarks.length === 0) {
                body.innerHTML = `<p style="color: var(--text-secondary);">No saved parts yet. Tap any part on a 3D model and choose Save.</p>`;
                return;
            }
            body.innerHTML = `
                <div class="ui-list">
                    ${this.bookmarks.map((b) => `
                        <div class="ui-list-row">
                            <div class="ui-list-row-main">
                                <button type="button" class="ui-btn ui-btn-quiet" style="justify-content: flex-start; flex: 1;" data-open-saved-part="${esc(b.mesh_key)}" data-open-saved-sys="${esc(b.system_slug)}">
                                    <span>${esc(b.label)}</span>
                                </button>
                                <button type="button" class="ui-btn ui-btn-quiet ui-btn-compact" data-remove-bm="${b.id}">Remove</button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
            body.querySelectorAll('[data-open-saved-part]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    document.getElementById('dialog-saved').classList.remove('is-open');
                    const sys = btn.dataset.openSavedSys;
                    const modelId = (sys === 'mitochondrion' || sys === 'plastid') ? sys : 'human_body';
                    if (!this.currentModel || this.currentModel.id !== modelId || document.getElementById('viewer-screen').hidden) {
                        await this.openExhibit(modelId);
                    }
                    await this.viewer.selectStructure(btn.dataset.openSavedPart, { fly: true, notify: true, systemHint: sys });
                });
            });
            body.querySelectorAll('[data-remove-bm]').forEach((btn) => {
                btn.addEventListener('click', async (e) => {
                    const rmBtn = e.currentTarget;
                    rmBtn.disabled = true;
                    rmBtn.classList.add('is-loading');
                    rmBtn.innerHTML = `<span class="ui-spinner"></span>`;
                    await this.api.deleteBookmark(Number(rmBtn.dataset.removeBm));
                    this._openSavedDialog('bookmarks');
                });
            });
            return;
        }

        if (this.savedTab === 'notes') {
            if (this.notes.length === 0) {
                body.innerHTML = `<p style="color: var(--text-secondary);">No study notes yet. Tap any part on a 3D model and choose Note.</p>`;
                return;
            }
            body.innerHTML = `
                <div class="ui-list">
                    ${this.notes.map((n) => `
                        <div class="ui-list-row" style="padding: var(--space-12) var(--space-8);">
                            <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);">
                                <strong>${esc(n.structure_label)}</strong>
                                <button type="button" class="ui-btn ui-btn-quiet ui-btn-compact" data-remove-note="${n.id}">Delete</button>
                            </div>
                            <p style="color: var(--text-secondary); margin-top: var(--space-4);">${esc(n.body)}</p>
                        </div>
                    `).join('')}
                </div>
            `;
            body.querySelectorAll('[data-remove-note]').forEach((btn) => {
                btn.addEventListener('click', async (e) => {
                    const delBtn = e.currentTarget;
                    delBtn.disabled = true;
                    delBtn.classList.add('is-loading');
                    delBtn.innerHTML = `<span class="ui-spinner"></span>`;
                    await this.api.deleteNote(Number(delBtn.dataset.removeNote));
                    this._openSavedDialog('notes');
                });
            });
            return;
        }

        // Quiz history tab
        if (this.quizAttempts.length === 0) {
            body.innerHTML = `<p style="color: var(--text-secondary);">No saved quiz attempts yet. Complete a 3D quiz while signed in to track your scores here.</p>`;
            return;
        }
        body.innerHTML = `
            <div class="ui-list">
                ${this.quizAttempts.map((q) => `
                    <div class="ui-list-row" style="padding: var(--space-12) var(--space-8);">
                        <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);">
                            <strong>${Number(q.correct_answers)} / ${Number(q.total_questions)} correct (${Math.round(Number(q.score_percent))}%)</strong>
                            <span style="font-size: var(--type-14); color: var(--text-secondary);">${fmtClock(Number(q.duration_seconds || 0))}</span>
                        </div>
                        <span style="font-size: var(--type-14); color: var(--text-secondary); margin-top: var(--space-4);">
                            ${esc(this._resolveLayerFriendlyName(q.system_filter || 'all'))} · ${esc(String(q.created_at || '').slice(0, 16))}
                        </span>
                    </div>
                `).join('')}
            </div>
        `;
    }

    _bindGlobalControls() {
        document.getElementById('home-logo-link').addEventListener('click', (e) => {
            e.preventDefault();
            this.returnToHome();
        });

        // Show thin top page-change bar when navigating to Credits (Rule 19)
        document.querySelectorAll('a[href="./credits.html"]').forEach((link) => {
            link.addEventListener('click', () => this._startTopPageBar());
        });

        document.getElementById('btn-home-quiz').addEventListener('click', () => {
            this.openExhibit('human_body', { startQuiz: true });
        });
        document.getElementById('btn-nav-quiz')?.addEventListener('click', () => {
            this.openExhibit('human_body', { startQuiz: true });
        });
        const heroLaunch = document.getElementById('hero-specimen-launch');
        if (heroLaunch) {
            heroLaunch.addEventListener('click', () => this.openExhibit('human_body'));
            heroLaunch.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.openExhibit('human_body');
                }
            });
        }

        this._bindSearchDropdown(
            document.getElementById('home-search-input'),
            document.getElementById('home-search-results'),
            () => null
        );
        this._bindSearchDropdown(
            document.getElementById('viewer-search-input'),
            document.getElementById('viewer-search-results'),
            () => (this.currentModel ? this.currentModel.id : null)
        );

        document.getElementById('btn-viewer-back').addEventListener('click', () => this.returnToHome());
        document.getElementById('btn-viewer-help').addEventListener('click', () => this._showHintsCard());
        document.addEventListener('click', (e) => {
            if (e.target.closest('#btn-skip-hints') || e.target.closest('#btn-got-hints')) {
                this._dismissHintsCard();
            }
        });

        // PC Left Collapsible Panel ("Show or hide")
        document.getElementById('btn-collapse-layers').addEventListener('click', () => {
            this.pcLayersCollapsed = true;
            document.getElementById('pc-layers-panel').classList.add('is-collapsed');
            document.getElementById('btn-reopen-layers').hidden = false;
            this._syncStageToolbarCenter();
            this._syncViewerCameraInsets({ durationMs: 260, syncWithCameraFlight: false });
        });
        document.getElementById('btn-reopen-layers').addEventListener('click', () => {
            this.pcLayersCollapsed = false;
            document.getElementById('pc-layers-panel').classList.remove('is-collapsed');
            document.getElementById('btn-reopen-layers').hidden = true;
            this._syncStageToolbarCenter();
            this._syncViewerCameraInsets({ durationMs: 260, syncWithCameraFlight: false });
        });

        // PC Info Panel Close -> fly smoothly back to pre-tap view (Section E Rule 21)
        document.getElementById('btn-close-pc-info').addEventListener('click', () => {
            if (this.viewer) this.viewer.clearSelection(true, { restoreView: true });
        });

        // PC Bottom Tool Bar
        document.getElementById('tool-reset').addEventListener('click', () => {
            this._exitActiveToolMode();
            if (this.viewer) {
                this.viewer.clearSelection(true);
                this.viewer.resetView();
            }
        });
        document.getElementById('tool-names').addEventListener('click', (e) => {
            if (!this.labels) return;
            const next = !this.labels.enabled;
            this.labels.setEnabled(next);
            e.currentTarget.classList.toggle('is-selected', next);
            e.currentTarget.setAttribute('aria-pressed', String(next));
        });
        document.getElementById('tool-cut').addEventListener('click', () => this._activateToolMode('cut'));
        document.getElementById('tool-pull').addEventListener('click', () => this._activateToolMode('pull'));
        document.getElementById('tool-tour').addEventListener('click', () => this._activateToolMode('tour'));
        document.getElementById('tool-quiz').addEventListener('click', () => this._activateToolMode('quiz'));

        // Global '/' shortcut focuses the active search bar cleanly
        document.addEventListener('keydown', (e) => {
            if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
            const tag = (document.activeElement?.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
            const viewerHidden = document.getElementById('viewer-screen').hidden;
            const targetInput = viewerHidden
                ? document.getElementById('home-search-input')
                : document.getElementById('viewer-search-input');
            if (targetInput && targetInput.offsetParent !== null) {
                e.preventDefault();
                targetInput.focus();
            }
        });

        // Phone Bottom Bar
        document.querySelectorAll('[data-phone-sheet]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.phoneSheet;
                if (this.phoneSheetKind === target) {
                    this._closePhoneSheet();
                } else {
                    this._openPhoneSheet(target, 'half');
                }
            });
        });
        this._bindSheetDragAndDismiss();

        window.addEventListener('resize', () => {
            this._syncStageToolbarCenter();
            this._syncViewerCameraInsets({ durationMs: 0, syncWithCameraFlight: false });
        });

        // Saved, Notes & Quiz History dialog + tabs
        document.getElementById('btn-home-saved').addEventListener('click', () => this._openSavedDialog('bookmarks'));
        document.getElementById('btn-viewer-saved').addEventListener('click', () => this._openSavedDialog('bookmarks'));
        document.querySelectorAll('[data-saved-tab]').forEach((tabBtn) => {
            tabBtn.addEventListener('click', () => {
                this._openSavedDialog(tabBtn.dataset.savedTab);
            });
        });

        document.getElementById('btn-home-signin').addEventListener('click', async () => {
            if (this.api.user) {
                const prevName = this.api.user.name;
                await this.api.logout();
                this.bookmarks = [];
                this.notes = [];
                this.quizAttempts = [];
                this._syncAuthButtons();
                this.showToast(`Signed out (${prevName}).`);
                return;
            }
            this._openDialog('dialog-auth');
        });

        document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.getElementById(btn.dataset.closeDialog).classList.remove('is-open');
            });
        });

        document.querySelectorAll('[data-auth-mode]').forEach((tab) => {
            tab.addEventListener('click', () => {
                this.authMode = tab.dataset.authMode;
                document.querySelectorAll('[data-auth-mode]').forEach((t) => t.classList.toggle('is-selected', t === tab));
                const nameWrap = document.getElementById('field-auth-name');
                nameWrap.hidden = this.authMode !== 'register';
                nameWrap.style.display = this.authMode === 'register' ? 'flex' : 'none';
                document.getElementById('dlg-auth-title').textContent = this.authMode === 'register' ? 'Create account' : 'Sign in';
                document.getElementById('btn-submit-auth').textContent = this.authMode === 'register' ? 'Create account' : 'Sign in';
                document.getElementById('auth-error-msg').hidden = true;
            });
        });

        // Section C Rule 18: Inline spinner AND disabled while signing in or creating account
        document.getElementById('form-auth').addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = document.getElementById('btn-submit-auth');
            const errEl = document.getElementById('auth-error-msg');
            errEl.hidden = true;

            const name = document.getElementById('input-auth-name').value.trim();
            const email = document.getElementById('input-auth-email').value.trim();
            const pass = document.getElementById('input-auth-pass').value;

            submitBtn.disabled = true;
            submitBtn.classList.add('is-loading');
            submitBtn.innerHTML = `<span class="ui-spinner"></span><span>${this.authMode === 'register' ? 'Creating account' : 'Signing in'}</span>`;
            try {
                if (this.authMode === 'register') {
                    await this.api.register(name, email, pass);
                } else {
                    await this.api.login(email, pass);
                }
                this._syncAuthButtons();
                await this._refreshSavedData().catch(() => {});
                document.getElementById('dialog-auth').classList.remove('is-open');
                this.showToast(`Welcome, ${this.api.user.name}.`, 'success');
            } catch (err) {
                errEl.textContent = err.message || 'Could not sign in right now.';
                errEl.hidden = false;
            } finally {
                submitBtn.disabled = false;
                submitBtn.classList.remove('is-loading');
                submitBtn.textContent = this.authMode === 'register' ? 'Create account' : 'Sign in';
            }
        });
    }
}

window.anatomexApp = new AnatomeXRedesignApp();
