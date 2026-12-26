/**
 * AnatomeX Frontend API Client with Local Offline Cache, CSRF Handling & Localhost ?slow=1 Testing
 * Rules 8, 19, 20 & 52:
 * - Zero fake delays for real visitors.
 * - ?slow=1 (strictly on localhost / 127.0.0.1) delays requests so every loading state can be verified.
 * - ?fail=1 (strictly on localhost / 127.0.0.1) simulates request failure to verify error message + Retry.
 */

const CACHE_KEY = 'anatomex_catalog_v1';

export const IS_LOCAL_HOST = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);

export function isSlowMode() {
    return IS_LOCAL_HOST && new URLSearchParams(window.location.search).get('slow') === '1';
}

export function isFailMode() {
    return IS_LOCAL_HOST && new URLSearchParams(window.location.search).get('fail') === '1';
}

export function maybeSlowDelay(ms = 1500) {
    if (!isSlowMode()) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AnatomyApiClient {
    constructor() {
        this.csrfToken = '';
        this.user = null;
        this.dbReady = false;
        this.isOffline = !navigator.onLine;

        window.addEventListener('online', () => {
            this.isOffline = false;
        });
        window.addEventListener('offline', () => {
            this.isOffline = true;
        });
    }

    async request(path, options = {}) {
        const method = options.method || 'GET';
        const headers = {
            Accept: 'application/json',
            ...(options.headers || {})
        };

        if (method !== 'GET') {
            headers['Content-Type'] = 'application/json';
            if (this.csrfToken) {
                headers['X-CSRF-Token'] = this.csrfToken;
            }
        }

        if (isSlowMode()) {
            await maybeSlowDelay(options.slowMs || 1500);
        }

        if (isFailMode() && !options.ignoreFailMode) {
            const err = new Error('Could not load this content right now.');
            err.code = 'SIMULATED_FAIL';
            throw err;
        }

        let response;
        try {
            response = await fetch(path, {
                method,
                headers,
                credentials: 'same-origin',
                body: options.body ? JSON.stringify(options.body) : undefined
            });
        } catch (networkErr) {
            this.isOffline = true;
            const err = new Error('Network or offline error. Using local offline mode.');
            err.code = 'OFFLINE';
            throw err;
        }

        this.isOffline = false;
        let payload = null;
        try {
            payload = await response.json();
        } catch (parseErr) {
            const err = new Error('Unexpected response from server.');
            err.code = 'PARSE_ERROR';
            throw err;
        }

        if (payload && payload.csrf_token) {
            this.csrfToken = payload.csrf_token;
        }

        if (!response.ok || (payload && payload.ok === false)) {
            const err = new Error((payload && payload.error) || 'Request could not be completed.');
            err.status = response.status;
            err.code = response.status === 401 ? 'UNAUTHORIZED' : 'API_ERROR';
            throw err;
        }

        return payload;
    }

    async initSession() {
        try {
            const data = await this.request('./api/auth.php', { ignoreFailMode: true, slowMs: 900 });
            this.csrfToken = data.csrf_token || '';
            this.user = data.user || null;
            this.dbReady = Boolean(data.db_ready);
            return data;
        } catch (err) {
            return { ok: false, offline: err.code === 'OFFLINE', error: err.message };
        }
    }

    async fetchCatalog() {
        try {
            const data = await this.request('./api/structures.php', { slowMs: 1800 });
            try {
                localStorage.setItem(CACHE_KEY, JSON.stringify(data));
            } catch (_) {
                // Ignore storage quota errors
            }
            return { ...data, source: 'live' };
        } catch (err) {
            if (!isFailMode()) {
                const cachedRaw = localStorage.getItem(CACHE_KEY);
                if (cachedRaw) {
                    try {
                        const cached = JSON.parse(cachedRaw);
                        return { ...cached, source: 'cache', warning: err.message };
                    } catch (_) {
                        // Fall through
                    }
                }
            }
            throw err;
        }
    }

    async fetchStructure(meshKey) {
        return this.request(`./api/structures.php?mesh_key=${encodeURIComponent(meshKey)}`, { slowMs: 1400 });
    }

    async login(email, password) {
        const res = await this.request('./api/auth.php', {
            method: 'POST',
            body: { action: 'login', email, password },
            slowMs: 1600
        });
        this.user = res.user;
        return res;
    }

    async register(name, email, password) {
        const res = await this.request('./api/auth.php', {
            method: 'POST',
            body: { action: 'register', name, email, password },
            slowMs: 1600
        });
        this.user = res.user;
        return res;
    }

    async logout() {
        const res = await this.request('./api/auth.php', {
            method: 'POST',
            body: { action: 'logout' },
            ignoreFailMode: true
        });
        this.user = null;
        return res;
    }

    async getBookmarks() {
        return this.request('./api/bookmarks.php', { slowMs: 1500 });
    }

    async saveBookmark(payload) {
        return this.request('./api/bookmarks.php', {
            method: 'POST',
            body: { action: 'save', ...payload },
            slowMs: 1500
        });
    }

    async deleteBookmark(idOrKey) {
        const body = typeof idOrKey === 'number'
            ? { action: 'delete', id: idOrKey }
            : { action: 'delete', mesh_key: String(idOrKey) };
        return this.request('./api/bookmarks.php', { method: 'POST', body, slowMs: 1200 });
    }

    async getNotes(meshKey = '') {
        const qs = meshKey ? `?mesh_key=${encodeURIComponent(meshKey)}` : '';
        return this.request(`./api/notes.php${qs}`, { slowMs: 1500 });
    }

    async saveNote(payload) {
        return this.request('./api/notes.php', {
            method: 'POST',
            body: { action: 'save', ...payload },
            slowMs: 1500
        });
    }

    async deleteNote(id) {
        return this.request('./api/notes.php', {
            method: 'POST',
            body: { action: 'delete', id },
            slowMs: 1200
        });
    }

    async saveQuizAttempt(payload) {
        return this.request('./api/quiz.php', {
            method: 'POST',
            body: payload,
            slowMs: 1200
        });
    }

    async getQuizAttempts() {
        return this.request('./api/quiz.php', { slowMs: 1500 });
    }
}
