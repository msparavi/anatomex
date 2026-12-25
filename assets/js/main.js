/**
 * AnatomeX Redesigned Application Controller — "A Quiet Science Museum"
 * Drives Home Screen (models.json catalog, search, continue session, quiz)
 * and 3D Exhibit Viewer (PC & Phone 3-height bottom sheets, free-space centering,
 * plain-English controls, first-visit hints, and non-technical error handling).
 */

import { AnatomyViewer, formatReadableMeshName } from './viewer.js?v=20261225r3';
import { SmartLabelManager } from './labels.js?v=20261225r3';
import { AnatomyApiClient } from './api.js?v=20261225r3';
import { JourneyController } from './journeys.js?v=20261225r3';
import { QuizController } from './quiz.js?v=20261225r3';
import { icon } from './icons.js?v=20261225r3';

const LAST_VISIT_KEY = 'anatomex_last_visit_v2';
const HINTS_SEEN_KEY = 'anatomex_hints_seen_v2';
const THEME_KEY = 'anatomex_theme_v2';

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

class AnatomeXRedesignApp {
    constructor() {
        this.api = new AnatomyApiClient();
        this.models = [];
        this.modelsById = new Map();
        this.currentModel = null;

        this.dbStructures = [];
        this.dbStructureMap = new Map();
        this.bookmarks = [];
        this.notes = [];

        this.viewer = null;
        this.labels = null;
        this.journeys = null;
        this.quiz = null;

        this.pcLayersCollapsed = false;
        this.pcInfoOpen = false;
        this.activeToolMode = null; // 'cut' | 'pull' | 'tour' | 'quiz' | null
        this.phoneSheetKind = null; // 'layers' | 'tools' | 'search' | 'quiz' | 'info' | null
        this.phoneSheetSnap = null; // 'peek' | 'half' | 'full' | null

        this.authMode = 'login';
        this._loaderTimeout = null;
        this._toastTimer = null;

        this._restoreTheme();
        this._mountIcons();
        this._bindGlobalControls();
        this._boot();
    }

    _restoreTheme() {
        const saved = localStorage.getItem(THEME_KEY);
        if (saved === 'dark' || saved === 'light') {
            document.documentElement.setAttribute('data-theme', saved);
        }
        this._syncThemeLabel();
    }

    _syncThemeLabel() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const lbl = document.getElementById('theme-switch-label');
        if (lbl) lbl.textContent = isDark ? 'Light mode' : 'Dark mode';
    }

    _mountIcons() {
        document.querySelectorAll('[data-icon]').forEach((el) => {
            el.innerHTML = icon(el.dataset.icon);
        });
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

    async _boot() {
        // 1. Load models.json catalog (Rule 21)
        try {
            const res = await fetch('./models.json?v=20261225r1');
            const data = await res.json();
            this.models = Array.isArray(data.models) ? data.models : [];
            for (const m of this.models) {
                this.modelsById.set(m.id, m);
            }
            this._renderHomeExhibits();
        } catch (_) {
            this.showToast('Some details are not available right now.', 'error');
        }

        // 2. Restore "Continue where you stopped" if present (Rule 19)
        this._refreshContinueButton();

        // 3. Load session & anatomical database catalog quietly in background (Rule 39: never show DB errors)
        this.api.initSession().then(() => {
            this._syncAuthButtons();
            if (this.api.user) this._refreshSavedData();
        });

        this.api.fetchCatalog().then((res) => {
            this.dbStructures = Array.isArray(res.structures) ? res.structures : [];
            this.dbStructureMap.clear();
            for (const st of this.dbStructures) {
                this.dbStructureMap.set(st.mesh_key, st);
            }
        }).catch(() => {
            // Silently fall back to built-in model structure names
        });

        // Support deep-linking straight to viewer via ?model=human_body
        const params = new URLSearchParams(window.location.search);
        const initialModel = params.get('model');
        if (initialModel && this.modelsById.has(initialModel)) {
            await this.openExhibit(initialModel);
        }
    }

    _renderHomeExhibits() {
        const grid = document.getElementById('exhibit-grid');
        grid.innerHTML = this.models.map((m) => `
            <button type="button" class="exhibit-choice" data-open-model="${esc(m.id)}">
                <div class="exhibit-stage">
                    <span class="exhibit-floor-shadow" aria-hidden="true"></span>
                    <img class="exhibit-render" src="${esc(m.render)}" alt="3D render of ${esc(m.name)}" loading="eager">
                </div>
                <div class="exhibit-placard">
                    <div class="exhibit-title-row">
                        <h2 class="exhibit-title">${esc(m.name)}</h2>
                        <span class="exhibit-arrow">${icon('chevronRight')}</span>
                    </div>
                    <p class="exhibit-subtitle">${esc(m.subtitle || m.description || '')}</p>
                </div>
            </button>
        `).join('');

        grid.querySelectorAll('[data-open-model]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.openExhibit(btn.dataset.openModel);
            });
        });
    }

    _refreshContinueButton() {
        const btn = document.getElementById('btn-continue-session');
        const txt = document.getElementById('continue-session-text');
        try {
            const raw = localStorage.getItem(LAST_VISIT_KEY);
            if (!raw) {
                btn.hidden = true;
                return;
            }
            const saved = JSON.parse(raw);
            if (!saved || !saved.modelId || !this.modelsById.has(saved.modelId)) {
                btn.hidden = true;
                return;
            }
            const model = this.modelsById.get(saved.modelId);
            const label = saved.partName
                ? `Continue where you stopped: ${model.name} — ${saved.partName}`
                : `Continue where you stopped: ${model.name}`;
            txt.textContent = label;
            btn.hidden = false;
            btn.onclick = async () => {
                await this.openExhibit(saved.modelId);
                if (saved.meshKey && this.viewer) {
                    await this.viewer.selectStructure(saved.meshKey, {
                        fly: true,
                        notify: true,
                        systemHint: saved.systemSlug || null
                    });
                }
            };
        } catch (_) {
            btn.hidden = true;
        }
    }

    _saveLastVisit(partEntry = null) {
        if (!this.currentModel) return;
        try {
            const payload = {
                modelId: this.currentModel.id,
                meshKey: partEntry ? partEntry.meshKey : null,
                partName: partEntry ? partEntry.displayName : null,
                systemSlug: partEntry ? partEntry.systemSlug : null,
                ts: Date.now()
            };
            localStorage.setItem(LAST_VISIT_KEY, JSON.stringify(payload));
        } catch (_) {
            // Ignore storage errors
        }
    }

    _ensureViewerInitialized() {
        if (this.viewer) return;

        const canvas = document.getElementById('atlas-canvas');
        const hoverTip = document.getElementById('stage-hover-tip');

        this.viewer = new AnatomyViewer({
            canvas,
            onProgress: (p) => this._handleLoaderProgress(p),
            onSelect: (entry) => this._handlePartSelected(entry),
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

        this.currentModel = model;
        this.activeToolMode = null;
        this.pcInfoOpen = false;
        this._closePhoneSheet(false);

        // Transition Home -> Viewer (Rule 40: 350ms screen change)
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

        // Hide Guided tour button if model has no tours
        const tourBtn = document.getElementById('tool-tour');
        tourBtn.hidden = !(Array.isArray(model.tours) && model.tours.length > 0);

        document.getElementById('pc-info-panel').classList.add('is-closed');
        document.getElementById('active-mode-bar').classList.remove('is-open');
        this._syncToolbarSelection();

        // Show self-drawing outline loader (body vs cell — Rule 45)
        this._showModelLoader(model.outline === 'cell' ? 'cell' : 'body');

        this._ensureViewerInitialized();
        this.viewer.resize();
        this._updateFreeSpaceLayout();

        try {
            await this.viewer.openModel(model);
            this._hideModelLoader();
            this._renderLayersControls(document.getElementById('pc-layers-body'));
            this._saveLastVisit(null);

            // Rule 34: Show 3 short skippable hints on first visit only
            if (!localStorage.getItem(HINTS_SEEN_KEY) && !startQuiz) {
                this._showHintsCard();
            }

            if (startQuiz) {
                this._activateToolMode('quiz');
            }
        } catch (_) {
            this._showLoaderRetryState();
        }
    }

    returnToHome() {
        if (this.journeys) this.journeys.stop(false);
        if (this.quiz) this.quiz.stop(false);
        this.activeToolMode = null;
        this._closePhoneSheet(false);

        document.body.classList.remove('is-viewer-mode');
        document.getElementById('viewer-screen').hidden = true;
        document.getElementById('home-screen').hidden = false;
        this._refreshContinueButton();
    }

    _showModelLoader(kind = 'body') {
        const overlay = document.getElementById('model-loader');
        document.getElementById('loader-svg-body').style.display = kind === 'body' ? 'block' : 'none';
        document.getElementById('loader-svg-cell').style.display = kind === 'cell' ? 'block' : 'none';
        document.getElementById('loader-message').textContent = 'Preparing the model';
        document.getElementById('loader-progress-wrap').hidden = false;
        document.getElementById('loader-progress-fill').style.width = '18%';
        document.getElementById('btn-loader-retry').hidden = true;
        overlay.classList.remove('is-hidden');

        // Rule 48: After 15 seconds, show friendly message and Retry button
        clearTimeout(this._loaderTimeout);
        this._loaderTimeout = setTimeout(() => {
            if (!overlay.classList.contains('is-hidden')) {
                this._showLoaderRetryState();
            }
        }, 15000);
    }

    _handleLoaderProgress(p) {
        const overlay = document.getElementById('model-loader');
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
        document.getElementById('loader-message').textContent = 'This model is taking longer than usual to load.';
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
     * Rules 22 & 31: Keep 3D model and floating stage bars centered in the free space
     * so open side panels or mobile bottom sheets never cover the model.
     */
    _updateFreeSpaceLayout() {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const isPhone = w <= 900;

        let leftInset = 0;
        let rightInset = 0;
        let topInset = 64;
        let bottomInset = isPhone ? 64 : 88;

        if (!isPhone) {
            if (!this.pcLayersCollapsed) {
                leftInset = 324;
            }
            if (this.pcInfoOpen) {
                rightInset = 348;
            }
        } else if (this.phoneSheetSnap) {
            if (this.phoneSheetSnap === 'peek') bottomInset = Math.round(h * 0.34);
            else if (this.phoneSheetSnap === 'half') bottomInset = Math.round(h * 0.54);
            else if (this.phoneSheetSnap === 'full') bottomInset = Math.round(h * 0.72);
        }

        const freeCenterX = leftInset + (w - leftInset - rightInset) * 0.5;
        document.documentElement.style.setProperty('--free-center-x', `${Math.round(freeCenterX)}px`);

        if (this.viewer) {
            this.viewer.setFreeSpaceInsets({
                top: topInset,
                bottom: bottomInset,
                left: leftInset,
                right: rightInset
            });
        }
    }

    /**
     * Render "Show or hide" controls (4-stop Body depth slider + staggered layer switches)
     * into either PC left panel or Phone Layers bottom sheet.
     */
    _renderLayersControls(container) {
        if (!container || !this.currentModel || !this.viewer) return;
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
            const delayMs = Math.min(idx * 25, 200);

            return `
                <div class="ui-list-row stagger-item" style="animation-delay: ${delayMs}ms;">
                    <div class="ui-list-row-main">
                        <label class="ui-system-label" for="sw-${esc(layer.slug)}-${container.id}">
                            <span class="ui-system-dot" style="background-color: var(${esc(layer.colorToken)});"></span>
                            <span>${esc(layer.name)}</span>
                        </label>
                        <label class="ui-switch">
                            <input id="sw-${esc(layer.slug)}-${container.id}" type="checkbox" ${isOn ? 'checked' : ''} data-toggle-layer="${esc(layer.slug)}" aria-label="Show ${esc(layer.name)}">
                            <span class="ui-switch-track"><span class="ui-switch-thumb"></span></span>
                        </label>
                    </div>
                    ${isOn ? `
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
                    ` : ''}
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

        // Bind events
        const syncAllLayerViews = () => {
            this._renderLayersControls(document.getElementById('pc-layers-body'));
            if (this.phoneSheetKind === 'layers') {
                this._renderLayersControls(document.getElementById('phone-sheet-body'));
            }
        };

        container.querySelector('.js-depth-slider')?.addEventListener('change', async (e) => {
            await this.viewer.setDepthStop(Number(e.target.value));
            syncAllLayerViews();
        });

        container.querySelectorAll('[data-depth-stop]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await this.viewer.setDepthStop(Number(btn.dataset.depthStop));
                syncAllLayerViews();
            });
        });

        container.querySelectorAll('[data-toggle-layer]').forEach((chk) => {
            chk.addEventListener('change', async () => {
                await this.viewer.setLayerVisibility(chk.dataset.toggleLayer, chk.checked);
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
                await this.viewer.toggleShowOnlyLayer(btn.dataset.onlyLayer);
                syncAllLayerViews();
            });
        });

        container.querySelector('.js-reset-layers')?.addEventListener('click', async () => {
            await this.viewer.openModel(this.currentModel);
            syncAllLayerViews();
        });
    }

    /**
     * Rule 26: Info panel opens ONLY after tapping a part:
     * Name, What it does, Where it is, Nearby parts, Save, Note, Close.
     */
    async _handlePartSelected(entry) {
        const pcPanel = document.getElementById('pc-info-panel');

        if (!entry) {
            this.pcInfoOpen = false;
            pcPanel.classList.add('is-closed');
            if (this.phoneSheetKind === 'info') {
                this._closePhoneSheet();
            }
            this._updateFreeSpaceLayout();
            return;
        }

        this._saveLastVisit(entry);
        const isPhone = window.innerWidth <= 900;

        if (!isPhone) {
            this.pcInfoOpen = true;
            pcPanel.classList.remove('is-closed');
            this._updateFreeSpaceLayout();
        } else {
            this._openPhoneSheet('info', 'half', entry.displayName);
        }

        const targetContainer = isPhone
            ? document.getElementById('phone-sheet-body')
            : document.getElementById('pc-info-body');

        // Look up record in model.parts first (for cell organelles), then MySQL catalog
        let record = (this.currentModel && this.currentModel.parts && this.currentModel.parts[entry.meshKey]) || this.dbStructureMap.get(entry.meshKey);

        if (!record && !this.api.isOffline && this.currentModel.id === 'human_body') {
            // Rule 47: Skeleton placeholders only for text panels
            targetContainer.innerHTML = `
                <div style="display: flex; flex-direction: column; gap: var(--space-12);">
                    <div class="ui-skeleton" style="width: 65%; height: 26px;"></div>
                    <div class="ui-skeleton" style="width: 100%;"></div>
                    <div class="ui-skeleton" style="width: 88%;"></div>
                </div>
            `;
            try {
                const res = await this.api.fetchStructure(entry.meshKey);
                if (res && res.structure) {
                    record = res.structure;
                    this.dbStructureMap.set(entry.meshKey, record);
                }
            } catch (_) {
                // Rule 39: Friendly plain-English fallback, never expose raw DB error
            }
        }

        const partName = (record && record.display_name) || entry.displayName;
        const sysSlug = this.currentModel.singleGlb ? entry.meshKey : entry.systemSlug;
        const sysName = this.currentModel.singleGlb
            ? this.currentModel.name
            : this._resolveLayerFriendlyName(entry.systemSlug);
        const sysColor = this._resolveLayerColorToken(sysSlug);

        // Update badge in PC header
        const badgeEl = document.getElementById('pc-info-system-badge');
        badgeEl.innerHTML = `<span class="ui-system-dot" style="background-color: var(${esc(sysColor)});"></span><span>${esc(sysName)}</span>`;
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

        targetContainer.innerHTML = `
            <div class="info-block" style="padding-top: 0;">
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
                    ${isPhone ? `
                        <button type="button" class="ui-btn ui-btn-quiet js-btn-close-part">
                            ${icon('close')}
                            <span>Close</span>
                        </button>
                    ` : ''}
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

            <div class="info-block">
                <h4 class="info-heading">What it does</h4>
                <p>${esc(whatItDoes)}</p>
            </div>

            <div class="info-block">
                <h4 class="info-heading">Where it is</h4>
                <p>${esc(whereItIs)}</p>
            </div>

            ${nearby.length > 0 ? `
                <div class="info-block">
                    <h4 class="info-heading">Nearby parts</h4>
                    <div class="nearby-pills">
                        ${nearby.map((np) => `<button type="button" class="ui-btn ui-btn-compact" data-nearby-part="${esc(np)}">${esc(np)}</button>`).join('')}
                    </div>
                </div>
            ` : ''}

            ${partNotes.length > 0 ? `
                <div class="info-block">
                    <h4 class="info-heading">Your saved notes</h4>
                    ${partNotes.map((n) => `<p style="color: var(--text-secondary);">${esc(n.body)}</p>`).join('')}
                </div>
            ` : ''}

            <div style="padding-top: var(--space-12); font-size: var(--type-14); color: var(--text-secondary);">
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

        targetContainer.querySelector('.js-submit-note')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            const bodyVal = targetContainer.querySelector('#part-note-textarea').value.trim();
            if (!bodyVal) return;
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
                this._handlePartSelected(entry);
            } catch (_) {
                btn.classList.remove('is-loading');
                btn.textContent = 'Save note';
                this.showToast('Could not save your note right now.', 'error');
            }
        });

        targetContainer.querySelector('.js-btn-save-part')?.addEventListener('click', async (e) => {
            if (!this.api.user) {
                this._openDialog('dialog-auth');
                return;
            }
            const btn = e.currentTarget;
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
                this._handlePartSelected(entry);
            } catch (_) {
                this.showToast('Could not update saved list right now.', 'error');
                this._handlePartSelected(entry);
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
        } catch (err) {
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
                <p style="color: var(--text-secondary);">Time: ${fmtClock(st.elapsedSeconds)}</p>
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
       SEARCH (Home global search + Viewer search + Phone search sheet — Rule 36)
       ========================================================================= */
    _queryParts(queryStr, modelFilterId = null) {
        const q = queryStr.trim().toLowerCase();
        if (!q) return [];

        const results = [];

        // 1. Search parts defined in models.json (Mitochondrion, Plastid, etc.)
        for (const m of this.models) {
            if (modelFilterId && m.id !== modelFilterId) continue;
            if (m.parts) {
                for (const [mk, rec] of Object.entries(m.parts)) {
                    if (rec.display_name.toLowerCase().includes(q)) {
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
        }

        // 2. Search Human Body structures from MySQL catalog (or loaded mesh registry)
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
                    if (results.length >= 45) break;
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

    _bindSearchDropdown(inputEl, resultsEl, getModelFilter) {
        let currentItems = [];
        let activeIdx = 0;

        const choose = async (item) => {
            resultsEl.classList.remove('is-open');
            inputEl.value = item.displayName;
            if (!this.currentModel || this.currentModel.id !== item.modelId || document.getElementById('viewer-screen').hidden) {
                await this.openExhibit(item.modelId);
            }
            await this.viewer.selectStructure(item.meshKey, {
                fly: true,
                notify: true,
                systemHint: item.systemSlug
            });
            this._renderLayersControls(document.getElementById('pc-layers-body'));
        };

        inputEl.addEventListener('input', () => {
            const q = inputEl.value.trim();
            if (!q) {
                resultsEl.classList.remove('is-open');
                return;
            }
            currentItems = this._queryParts(q, getModelFilter());
            activeIdx = 0;

            if (currentItems.length === 0) {
                resultsEl.innerHTML = `<div style="padding: var(--space-16); color: var(--text-secondary);">No matching part found. Try a simpler word like Heart, Skull, or DNA.</div>`;
            } else {
                resultsEl.innerHTML = currentItems.map((it, i) => `
                    <button type="button" class="ui-search-option ${i === 0 ? 'is-selected' : ''}" data-idx="${i}">
                        <span><strong>${esc(it.displayName)}</strong></span>
                        <span style="font-size: var(--type-14); color: var(--text-secondary);">${esc(it.contextLabel)}</span>
                    </button>
                `).join('');
                resultsEl.querySelectorAll('.ui-search-option').forEach((btn) => {
                    btn.addEventListener('click', () => choose(currentItems[Number(btn.dataset.idx)]));
                });
            }
            resultsEl.classList.add('is-open');
        });

        inputEl.addEventListener('keydown', (e) => {
            if (!resultsEl.classList.contains('is-open') || currentItems.length === 0) return;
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
            } else if (e.key === 'Escape') {
                resultsEl.classList.remove('is-open');
                return;
            }
            resultsEl.querySelectorAll('.ui-search-option').forEach((el, i) => {
                el.classList.toggle('is-selected', i === activeIdx);
                if (i === activeIdx) el.scrollIntoView({ block: 'nearest' });
            });
        });

        document.addEventListener('click', (e) => {
            if (!inputEl.parentElement.parentElement.contains(e.target)) {
                resultsEl.classList.remove('is-open');
            }
        });
    }

    /* =========================================================================
       PHONE 3-HEIGHT BOTTOM SHEETS (Rules 29-33: peek, half, full + drag + outside tap)
       ========================================================================= */
    _openPhoneSheet(kind, snap = 'half', customTitle = null) {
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

        sheet.classList.remove('is-closing');
        sheet.setAttribute('data-snap', snap);
        // Show subtle tap-outside scrim only at 'full' height so 3D model remains interactive at peek/half!
        scrim.classList.toggle('is-open', snap === 'full');

        if (kind === 'layers') {
            this._renderLayersControls(bodyEl);
        } else if (kind === 'tools') {
            this._renderPhoneToolsSheet(bodyEl);
        } else if (kind === 'search') {
            this._renderPhoneSearchSheet(bodyEl);
        } else if (kind === 'quiz') {
            this.activeToolMode = 'quiz';
            this._startModelQuiz();
        }

        this._updateFreeSpaceLayout();
    }

    _closePhoneSheet(updateLayout = true) {
        const sheet = document.getElementById('phone-sheet');
        const scrim = document.getElementById('phone-sheet-scrim');
        this.phoneSheetKind = null;
        this.phoneSheetSnap = null;

        sheet.removeAttribute('data-snap');
        scrim.classList.remove('is-open');
        document.querySelectorAll('[data-phone-sheet]').forEach((btn) => btn.classList.remove('is-selected'));

        if (updateLayout) {
            this._updateFreeSpaceLayout();
        }
    }

    _renderPhoneToolsSheet(container) {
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
        container.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: var(--space-16);">
                <div class="ui-search-field" style="box-shadow: none;">
                    ${icon('search')}
                    <input id="phone-search-input" class="ui-search-input" type="search" placeholder="Type a part name..." autocomplete="off">
                </div>
                <div id="phone-search-list" class="ui-list">
                    <p style="color: var(--text-secondary);">Type above to search parts in ${esc(this.currentModel?.name || 'this model')}.</p>
                </div>
            </div>
        `;
        const inp = container.querySelector('#phone-search-input');
        const list = container.querySelector('#phone-search-list');
        setTimeout(() => inp.focus(), 60);

        inp.addEventListener('input', () => {
            const items = this._queryParts(inp.value, this.currentModel?.id || null);
            if (!inp.value.trim()) {
                list.innerHTML = `<p style="color: var(--text-secondary);">Type above to search parts.</p>`;
                return;
            }
            if (items.length === 0) {
                list.innerHTML = `<p style="color: var(--text-secondary);">No matching part found. Try another word.</p>`;
                return;
            }
            list.innerHTML = items.map((it, idx) => `
                <button type="button" class="ui-search-option" data-pidx="${idx}">
                    <span><strong>${esc(it.displayName)}</strong></span>
                    <span style="font-size: var(--type-14); color: var(--text-secondary);">${esc(it.contextLabel)}</span>
                </button>
            `).join('');
            list.querySelectorAll('[data-pidx]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const picked = items[Number(btn.dataset.pidx)];
                    this._closePhoneSheet();
                    await this.viewer.selectStructure(picked.meshKey, {
                        fly: true,
                        notify: true,
                        systemHint: picked.systemSlug
                    });
                });
            });
        });
    }

    _bindSheetDragAndDismiss() {
        const sheet = document.getElementById('phone-sheet');
        const grabber = document.getElementById('phone-sheet-grabber');
        const scrim = document.getElementById('phone-sheet-scrim');

        document.getElementById('btn-close-phone-sheet').addEventListener('click', (e) => {
            e.stopPropagation();
            this._closePhoneSheet();
        });
        scrim.addEventListener('click', () => this._closePhoneSheet());

        // Tap outside on 3D canvas dismisses hints or closes non-info phone sheets
        document.getElementById('atlas-canvas').addEventListener('pointerdown', () => {
            if (document.getElementById('hints-card').classList.contains('is-open')) {
                this._dismissHintsCard();
            }
            if (window.innerWidth <= 900 && this.phoneSheetKind && ['layers', 'tools', 'search'].includes(this.phoneSheetKind)) {
                this._closePhoneSheet();
            }
        });

        let startY = 0;
        let dragging = false;

        grabber.addEventListener('pointerdown', (e) => {
            dragging = true;
            startY = e.clientY;
            grabber.setPointerCapture(e.pointerId);
        });

        grabber.addEventListener('pointerup', (e) => {
            if (!dragging) return;
            dragging = false;
            const dy = e.clientY - startY;
            const order = ['full', 'half', 'peek'];
            const currIdx = order.indexOf(this.phoneSheetSnap || 'half');

            if (dy > 48) {
                if (currIdx >= 2) {
                    this._closePhoneSheet();
                    return;
                }
                this.phoneSheetSnap = order[currIdx + 1];
            } else if (dy < -48) {
                this.phoneSheetSnap = order[Math.max(0, currIdx - 1)];
            } else {
                // Tap on grabber cycles peek -> half -> full -> half
                this.phoneSheetSnap = this.phoneSheetSnap === 'half' ? 'full' : (this.phoneSheetSnap === 'full' ? 'peek' : 'half');
            }

            sheet.setAttribute('data-snap', this.phoneSheetSnap);
            scrim.classList.toggle('is-open', this.phoneSheetSnap === 'full');
            this._updateFreeSpaceLayout();
        });
    }

    /* =========================================================================
       HINTS, AUTH, SAVED DIALOG & GLOBAL EVENTS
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
        try {
            const [bRes, nRes] = await Promise.all([this.api.getBookmarks(), this.api.getNotes()]);
            this.bookmarks = bRes.bookmarks || [];
            this.notes = nRes.notes || [];
        } catch (_) {}
    }

    async _openSavedDialog() {
        this._openDialog('dialog-saved');
        const body = document.getElementById('saved-dialog-body');

        if (!this.api.user) {
            body.innerHTML = `
                <p style="color: var(--text-secondary);">Sign in to keep a list of saved parts and personal study notes across sessions.</p>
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

        body.innerHTML = `
            <div class="ui-skeleton" style="width: 60%;"></div>
            <div class="ui-skeleton" style="width: 100%;"></div>
        `;
        await this._refreshSavedData();

        if (this.bookmarks.length === 0 && this.notes.length === 0) {
            body.innerHTML = `<p style="color: var(--text-secondary);">You have not saved any parts or notes yet. Tap any part on a 3D model and choose Save or Note.</p>`;
            return;
        }

        body.innerHTML = `
            ${this.bookmarks.length > 0 ? `
                <div>
                    <h3 style="font-size: var(--type-18); margin-bottom: var(--space-8);">Saved parts</h3>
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
                </div>
            ` : ''}
            ${this.notes.length > 0 ? `
                <div>
                    <h3 style="font-size: var(--type-18); margin-bottom: var(--space-8);">Your notes</h3>
                    <div class="ui-list">
                        ${this.notes.map((n) => `
                            <div class="ui-list-row" style="padding: var(--space-12) 0;">
                                <strong>${esc(n.structure_label)}</strong>
                                <p style="color: var(--text-secondary); margin-top: var(--space-4);">${esc(n.body)}</p>
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}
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
            btn.addEventListener('click', async () => {
                await this.api.deleteBookmark(Number(btn.dataset.removeBm));
                this._openSavedDialog();
            });
        });
    }

    _bindGlobalControls() {
        // Home Logo & Theme switch
        document.getElementById('home-logo-link').addEventListener('click', (e) => {
            e.preventDefault();
            this.returnToHome();
        });

        document.getElementById('btn-theme-switch').addEventListener('click', () => {
            const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
            this._syncThemeLabel();
        });

        // Home quiz button (Rule 19)
        document.getElementById('btn-home-quiz').addEventListener('click', () => {
            this.openExhibit('human_body', { startQuiz: true });
        });

        // Search bars (Home & PC Viewer)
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

        // Viewer Top Bar & reliable delegated dismissal for first-visit hints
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
            this._updateFreeSpaceLayout();
        });
        document.getElementById('btn-reopen-layers').addEventListener('click', () => {
            this.pcLayersCollapsed = false;
            document.getElementById('pc-layers-panel').classList.remove('is-collapsed');
            document.getElementById('btn-reopen-layers').hidden = true;
            this._updateFreeSpaceLayout();
        });

        // PC Info Panel Close
        document.getElementById('btn-close-pc-info').addEventListener('click', () => {
            if (this.viewer) this.viewer.clearSelection(true);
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

        // Phone Bottom Bar (4 buttons: Layers, Tools, Search, Quiz)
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

        window.addEventListener('resize', () => this._updateFreeSpaceLayout());

        // Saved & Sign In dialogs
        document.getElementById('btn-home-saved').addEventListener('click', () => this._openSavedDialog());
        document.getElementById('btn-viewer-saved').addEventListener('click', () => this._openSavedDialog());

        document.getElementById('btn-home-signin').addEventListener('click', async () => {
            if (this.api.user) {
                const prevName = this.api.user.name;
                await this.api.logout();
                this.bookmarks = [];
                this.notes = [];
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

        document.getElementById('form-auth').addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = document.getElementById('btn-submit-auth');
            const errEl = document.getElementById('auth-error-msg');
            errEl.hidden = true;

            const name = document.getElementById('input-auth-name').value.trim();
            const email = document.getElementById('input-auth-email').value.trim();
            const pass = document.getElementById('input-auth-pass').value;

            submitBtn.classList.add('is-loading');
            submitBtn.innerHTML = `<span class="ui-spinner"></span><span>Please wait</span>`;
            try {
                if (this.authMode === 'register') {
                    await this.api.register(name, email, pass);
                } else {
                    await this.api.login(email, pass);
                }
                this._syncAuthButtons();
                await this._refreshSavedData();
                document.getElementById('dialog-auth').classList.remove('is-open');
                this.showToast(`Welcome, ${this.api.user.name}.`, 'success');
            } catch (err) {
                errEl.textContent = err.message || 'Could not sign in right now.';
                errEl.hidden = false;
            } finally {
                submitBtn.classList.remove('is-loading');
                submitBtn.textContent = this.authMode === 'register' ? 'Create account' : 'Sign in';
            }
        });
    }
}

window.anatomexApp = new AnatomeXRedesignApp();
