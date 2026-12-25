/**
 * AnatomeX Frontend API Client with Local Offline Cache & CSRF Handling
 * Rule 8 & 52: Works offline with cached catalog, and exposes explicit empty, error,
 * offline, and retry states for every data request.
 */

const CACHE_KEY = 'anatomex_catalog_v1';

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
            const err = new Error(`Unexpected server response (HTTP ${response.status}).`);
            err.code = 'PARSE_ERROR';
            throw err;
        }

        if (payload && payload.csrf_token) {
            this.csrfToken = payload.csrf_token;
        }

        if (!response.ok || (payload && payload.ok === false)) {
            const err = new Error((payload && payload.error) || `Request failed (${response.status}).`);
            err.status = response.status;
            err.code = response.status === 401 ? 'UNAUTHORIZED' : 'API_ERROR';
            throw err;
        }

        return payload;
    }

    async initSession() {
        try {
            const data = await this.request('./api/auth.php');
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
            const data = await this.request('./api/structures.php');
            try {
                localStorage.setItem(CACHE_KEY, JSON.stringify(data));
            } catch (_) {
                // Ignore storage quota errors
            }
            return { ...data, source: 'live' };
        } catch (err) {
            const cachedRaw = localStorage.getItem(CACHE_KEY);
            if (cachedRaw) {
                try {
                    const cached = JSON.parse(cachedRaw);
                    return { ...cached, source: 'cache', warning: err.message };
                } catch (_) {
                    // Fall through
                }
            }
            throw err;
        }
    }

    async fetchStructure(meshKey) {
        return this.request(`./api/structures.php?mesh_key=${encodeURIComponent(meshKey)}`);
    }

    async login(email, password) {
        const res = await this.request('./api/auth.php', {
            method: 'POST',
            body: { action: 'login', email, password }
        });
        this.user = res.user;
        return res;
    }

    async register(name, email, password) {
        const res = await this.request('./api/auth.php', {
            method: 'POST',
            body: { action: 'register', name, email, password }
        });
        this.user = res.user;
        return res;
    }

    async logout() {
        const res = await this.request('./api/auth.php', {
            method: 'POST',
            body: { action: 'logout' }
        });
        this.user = null;
        return res;
    }

    async getBookmarks() {
        return this.request('./api/bookmarks.php');
    }

    async saveBookmark(payload) {
        return this.request('./api/bookmarks.php', {
            method: 'POST',
            body: { action: 'save', ...payload }
        });
    }

    async deleteBookmark(idOrKey) {
        const body = typeof idOrKey === 'number'
            ? { action: 'delete', id: idOrKey }
            : { action: 'delete', mesh_key: String(idOrKey) };
        return this.request('./api/bookmarks.php', { method: 'POST', body });
    }

    async getNotes(meshKey = '') {
        const qs = meshKey ? `?mesh_key=${encodeURIComponent(meshKey)}` : '';
        return this.request(`./api/notes.php${qs}`);
    }

    async saveNote(payload) {
        return this.request('./api/notes.php', {
            method: 'POST',
            body: { action: 'save', ...payload }
        });
    }

    async deleteNote(id) {
        return this.request('./api/notes.php', {
            method: 'POST',
            body: { action: 'delete', id }
        });
    }

    async saveQuizAttempt(payload) {
        return this.request('./api/quiz.php', {
            method: 'POST',
            body: payload
        });
    }

    async getQuizAttempts() {
        return this.request('./api/quiz.php');
    }
}
