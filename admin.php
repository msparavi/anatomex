<?php
/**
 * AnatomeX Structure Editorial & Verification Admin Panel
 * Built on tokens.css and components.css ("A Quiet Science Museum").
 * Section C Rules 17-20: List skeletons while loading, inline spinner + disabled buttons
 * while signing in or saving, thin top bar, error message + Retry, and localhost ?slow=1 support.
 */

declare(strict_types=1);

require_once __DIR__ . '/api/bootstrap.php';

$csrfToken = get_csrf_token();
$user = current_user();
$isAdmin = ($user && ($user['role'] ?? '') === 'admin');
?>
<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Admin — AnatomeX</title>
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%2313678A' stroke-width='1.75'%3E%3Ccircle cx='10' cy='5.5' r='2.25'/%3E%3Cpath d='M10 7.75v5.75M6.25 9.75h7.5M10 13.5l-2.5 3.5M10 13.5l2.5 3.5'/%3E%3C/svg%3E">
    <link rel="stylesheet" href="./assets/css/tokens.css?v=20261226r1">
    <link rel="stylesheet" href="./assets/css/components.css?v=20261226r1">
    <style>
        .admin-topbar {
            height: var(--topbar-h);
            background-color: var(--bg-surface);
            border-bottom: 1px solid var(--border-line);
            padding: 0 var(--space-24);
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: var(--space-16);
        }
        .admin-brand {
            font-family: var(--font-heading);
            font-size: var(--type-22);
            font-weight: 700;
            color: var(--text-primary);
            text-decoration: none;
        }
        .admin-shell {
            max-width: 1200px;
            margin: var(--space-32) auto var(--space-64);
            padding: 0 var(--space-24);
            display: grid;
            grid-template-columns: 1.1fr 1fr;
            gap: var(--space-24);
            align-items: start;
        }
        .admin-login-wrap {
            max-width: 440px;
            margin: var(--space-64) auto;
            padding: 0 var(--space-16);
        }
        .admin-surface {
            background-color: var(--bg-surface);
            border: 1px solid var(--border-line);
            border-radius: var(--radius-panel);
            box-shadow: var(--shadow-soft);
            padding: var(--space-24);
            display: flex;
            flex-direction: column;
            gap: var(--space-16);
        }
        .admin-filters {
            display: grid;
            grid-template-columns: 1.4fr 1fr 1fr;
            gap: var(--space-8);
        }
        .admin-input,
        .admin-select,
        .admin-textarea {
            width: 100%;
            min-height: var(--touch-min);
            padding: 0 var(--space-12);
            background-color: var(--bg-surface);
            border: 1px solid var(--border-strong);
            border-radius: var(--radius-control);
            color: var(--text-primary);
            font-size: var(--type-16);
        }
        .admin-textarea {
            min-height: 112px;
            padding: var(--space-12);
            resize: vertical;
        }
        .admin-list-box {
            border-top: 1px solid var(--border-line);
            border-bottom: 1px solid var(--border-line);
            max-height: 58vh;
            overflow-y: auto;
        }
        .admin-row-btn {
            width: 100%;
            min-height: 56px;
            padding: var(--space-12);
            border: 0;
            border-bottom: 1px solid var(--border-line);
            background: transparent;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: var(--space-12);
            text-align: left;
            cursor: pointer;
        }
        .admin-row-btn:last-child {
            border-bottom: 0;
        }
        .admin-row-btn:hover,
        .admin-row-btn.is-selected {
            background-color: var(--bg-subtle);
        }
        .admin-field {
            display: flex;
            flex-direction: column;
            gap: var(--space-8);
        }
        @media (max-width: 920px) {
            .admin-shell {
                grid-template-columns: 1fr;
                padding: 0 var(--space-16);
            }
            .admin-filters {
                grid-template-columns: 1fr;
            }
        }
    </style>
</head>
<body>
    <div id="top-page-loader" class="ui-top-loader" aria-hidden="true"></div>

    <header class="admin-topbar">
        <a href="./" class="admin-brand">AnatomeX Admin</a>
        <div style="display: flex; align-items: center; gap: var(--space-8);">
            <a href="./" class="ui-btn ui-btn-quiet">Back to Atlas</a>
            <a href="./credits.html" class="ui-btn ui-btn-quiet">Credits</a>
            <?php if ($user): ?>
                <button type="button" id="btn-admin-logout" class="ui-btn">Sign out (<?= htmlspecialchars((string) $user['name'], ENT_QUOTES, 'UTF-8') ?>)</button>
            <?php endif; ?>
        </div>
    </header>

    <?php if (!$isAdmin): ?>
        <main id="admin-boot-skeleton" class="admin-shell" hidden>
            <section class="admin-surface" aria-label="Checking administrator session">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <h1 style="font-size: var(--type-22);">Parts catalog</h1>
                    <span style="font-size: var(--type-14); color: var(--text-secondary);">Loading...</span>
                </div>
                <div id="admin-boot-skeleton-rows" class="admin-list-box"></div>
            </section>
            <section class="admin-surface" aria-hidden="true">
                <div class="ui-skeleton" style="width: 48%; height: 24px;"></div>
                <div class="ui-skeleton" style="width: 100%; height: 48px;"></div>
                <div class="ui-skeleton" style="width: 100%; height: 96px;"></div>
            </section>
        </main>
        <main id="admin-login-main" class="admin-login-wrap">
            <section class="admin-surface">
                <h1 style="font-size: var(--type-28);">Administrator sign in</h1>
                <?php if ($user): ?>
                    <div class="ui-status-tag ui-status-warning">
                        Signed in as <?= htmlspecialchars((string) $user['email'], ENT_QUOTES, 'UTF-8') ?> (non-admin account).
                    </div>
                <?php else: ?>
                    <p style="color: var(--text-secondary);">
                        Sign in with your administrator account to review part descriptions and verification sources.
                    </p>
                <?php endif; ?>
                <form id="admin-login-form" style="display: flex; flex-direction: column; gap: var(--space-16);">
                    <div class="admin-field">
                        <label for="admin-email"><strong>Email</strong></label>
                        <input id="admin-email" class="admin-input" type="email" required placeholder="admin@example.com">
                    </div>
                    <div class="admin-field">
                        <label for="admin-pass"><strong>Password</strong></label>
                        <input id="admin-pass" class="admin-input" type="password" required placeholder="Enter password">
                    </div>
                    <div id="admin-login-err" class="ui-status-tag ui-status-error" hidden></div>
                    <button type="submit" id="btn-admin-login" class="ui-btn ui-btn-primary">Sign in</button>
                </form>
            </section>
        </main>
    <?php else: ?>
        <main class="admin-shell">
            <section class="admin-surface" aria-label="Parts list">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);">
                    <h1 style="font-size: var(--type-22);">Parts catalog</h1>
                    <span id="admin-count-badge" style="font-size: var(--type-14); color: var(--text-secondary);">Loading...</span>
                </div>

                <div class="admin-filters">
                    <input id="filter-q" class="admin-input" type="search" placeholder="Search name or key...">
                    <select id="filter-sys" class="admin-select" aria-label="Filter by system">
                        <option value="">All layers</option>
                        <option value="skeleton">Bones</option>
                        <option value="muscles">Muscles</option>
                        <option value="cardiovascular">Heart and blood</option>
                        <option value="nervous">Nerves and brain</option>
                        <option value="respiratory">Breathing</option>
                        <option value="digestive">Digestion</option>
                        <option value="urinary">Urinary</option>
                        <option value="lymphatic">Lymph</option>
                        <option value="skin">Skin</option>
                    </select>
                    <select id="filter-status" class="admin-select" aria-label="Filter by status">
                        <option value="">All statuses</option>
                        <option value="needs_review">Needs review</option>
                        <option value="verified">Verified</option>
                    </select>
                </div>

                <div id="admin-list" class="admin-list-box"></div>

                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <button type="button" id="btn-prev-page" class="ui-btn ui-btn-compact">Previous</button>
                    <span id="admin-page-info" style="font-size: var(--type-14); color: var(--text-secondary);">Page 1</span>
                    <button type="button" id="btn-next-page" class="ui-btn ui-btn-compact">Next</button>
                </div>
            </section>

            <section class="admin-surface" aria-label="Edit part details">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);">
                    <h2 style="font-size: var(--type-22);">Edit part</h2>
                    <span id="edit-mesh-key" style="font-size: var(--type-14); color: var(--text-secondary);">Choose a part on the left</span>
                </div>

                <form id="admin-edit-form" style="display: flex; flex-direction: column; gap: var(--space-16);">
                    <input type="hidden" id="edit-id" value="">

                    <div class="admin-field">
                        <label for="edit-display-name"><strong>Part name</strong></label>
                        <input id="edit-display-name" class="admin-input" type="text" required maxlength="190">
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-12);">
                        <div class="admin-field">
                            <label for="edit-latin-name"><strong>Scientific name</strong></label>
                            <input id="edit-latin-name" class="admin-input" type="text" maxlength="190">
                        </div>
                        <div class="admin-field">
                            <label for="edit-region"><strong>Region</strong></label>
                            <input id="edit-region" class="admin-input" type="text" maxlength="80">
                        </div>
                    </div>

                    <div class="admin-field">
                        <label for="edit-location"><strong>Where it is</strong></label>
                        <input id="edit-location" class="admin-input" type="text" maxlength="400">
                    </div>

                    <div class="admin-field">
                        <label for="edit-function"><strong>What it does</strong></label>
                        <textarea id="edit-function" class="admin-textarea" required maxlength="2000"></textarea>
                    </div>

                    <div class="admin-field">
                        <label for="edit-related"><strong>Nearby parts (comma-separated)</strong></label>
                        <input id="edit-related" class="admin-input" type="text" maxlength="500">
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-12);">
                        <div class="admin-field">
                            <label for="edit-source-name"><strong>Checked source</strong></label>
                            <input id="edit-source-name" class="admin-input" type="text" maxlength="255" placeholder="Gray's Anatomy / TA2">
                        </div>
                        <div class="admin-field">
                            <label for="edit-review-status"><strong>Review status</strong></label>
                            <select id="edit-review-status" class="admin-select">
                                <option value="needs_review">Needs review</option>
                                <option value="verified">Verified</option>
                            </select>
                        </div>
                    </div>

                    <div class="admin-field">
                        <label for="edit-source-url"><strong>Source link (optional)</strong></label>
                        <input id="edit-source-url" class="admin-input" type="url" maxlength="300" placeholder="https://...">
                    </div>

                    <div id="edit-feedback" class="ui-status-tag" hidden></div>

                    <button type="submit" id="btn-save-structure" class="ui-btn ui-btn-primary" disabled>Save changes</button>
                </form>

                <p style="font-size: var(--type-14); color: var(--text-secondary);">
                    Only mark a part Verified after checking its text against a reliable anatomy reference. For education only, not medical advice.
                </p>
            </section>
        </main>
    <?php endif; ?>

    <script>
        const CSRF_TOKEN = <?= json_encode($csrfToken) ?>;
        const IS_LOCAL_HOST = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
        const IS_SLOW = IS_LOCAL_HOST && new URLSearchParams(window.location.search).get('slow') === '1';
        const IS_FAIL = IS_LOCAL_HOST && new URLSearchParams(window.location.search).get('fail') === '1';

        function maybeSlow(ms = 1500) {
            return IS_SLOW ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
        }

        function buildAdminSkeletonRows() {
            const widths = ['62%', '74%', '52%', '68%', '57%'];
            return widths.map((w) => `
                <div class="ui-skeleton-row">
                    <div style="display:flex; flex-direction:column; gap:8px; flex:1;">
                        <div class="ui-skeleton" style="width:${w}; height:18px;"></div>
                        <div class="ui-skeleton" style="width:36%; height:14px;"></div>
                    </div>
                    <div class="ui-skeleton" style="width:88px; height:24px;"></div>
                </div>
            `).join('');
        }

        if (IS_SLOW && document.getElementById('admin-boot-skeleton')) {
            const bootSkel = document.getElementById('admin-boot-skeleton');
            const loginMain = document.getElementById('admin-login-main');
            document.getElementById('admin-boot-skeleton-rows').innerHTML = buildAdminSkeletonRows();
            loginMain.hidden = true;
            bootSkel.hidden = false;
            maybeSlow(1800).then(() => {
                bootSkel.hidden = true;
                loginMain.hidden = false;
            });
        }

        document.getElementById('btn-admin-logout')?.addEventListener('click', async () => {
            await fetch('./api/auth.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': CSRF_TOKEN },
                body: JSON.stringify({ action: 'logout' })
            });
            window.location.reload();
        });

        document.getElementById('admin-login-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = document.getElementById('btn-admin-login');
            const errEl = document.getElementById('admin-login-err');
            errEl.hidden = true;
            btn.disabled = true;
            btn.classList.add('is-loading');
            btn.innerHTML = '<span class="ui-spinner"></span><span>Signing in</span>';
            try {
                await maybeSlow(1500);
                const res = await fetch('./api/auth.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': CSRF_TOKEN },
                    body: JSON.stringify({
                        action: 'login',
                        email: document.getElementById('admin-email').value.trim(),
                        password: document.getElementById('admin-pass').value
                    })
                });
                const data = await res.json();
                if (!res.ok || !data.ok) {
                    throw new Error(data.error || 'Could not sign in.');
                }
                window.location.reload();
            } catch (err) {
                errEl.textContent = err.message;
                errEl.hidden = false;
                btn.disabled = false;
                btn.classList.remove('is-loading');
                btn.textContent = 'Sign in';
            }
        });

        <?php if ($isAdmin): ?>
        (() => {
            let currentPage = 1;
            let totalRows = 0;
            let perPage = 40;
            let currentItems = [];
            let activeId = null;

            const listEl = document.getElementById('admin-list');
            const qInput = document.getElementById('filter-q');
            const sysSelect = document.getElementById('filter-sys');
            const statSelect = document.getElementById('filter-status');

            function esc(s) {
                return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            }

            async function loadList() {
                listEl.innerHTML = buildAdminSkeletonRows();
                const params = new URLSearchParams({
                    q: qInput.value.trim(),
                    system: sysSelect.value,
                    review_status: statSelect.value,
                    page: String(currentPage)
                });
                try {
                    await maybeSlow(1500);
                    if (IS_FAIL) throw new Error('Could not load the parts catalog right now.');
                    const res = await fetch(`./api/admin.php?${params.toString()}`, { credentials: 'same-origin' });
                    const data = await res.json();
                    if (!res.ok || !data.ok) throw new Error(data.error || 'Could not load parts.');
                    totalRows = data.total;
                    perPage = data.per_page;
                    currentItems = data.structures || [];

                    document.getElementById('admin-count-badge').textContent = `${totalRows} parts`;
                    const maxPage = Math.max(1, Math.ceil(totalRows / perPage));
                    document.getElementById('admin-page-info').textContent = `Page ${currentPage} of ${maxPage}`;
                    document.getElementById('btn-prev-page').disabled = currentPage <= 1;
                    document.getElementById('btn-next-page').disabled = currentPage >= maxPage;

                    if (currentItems.length === 0) {
                        listEl.innerHTML = '<div style="padding: var(--space-16); color: var(--text-secondary);">No parts match your search.</div>';
                        return;
                    }

                    listEl.innerHTML = currentItems.map((item, idx) => `
                        <button type="button" class="admin-row-btn ${Number(item.id) === activeId ? 'is-selected' : ''}" data-idx="${idx}">
                            <div>
                                <div><strong>${esc(item.display_name)}</strong></div>
                                <div style="font-size: var(--type-14); color: var(--text-secondary);">${esc(item.system_name)} · ${esc(item.mesh_key)}</div>
                            </div>
                            <span class="ui-status-tag ${item.review_status === 'verified' ? 'ui-status-success' : 'ui-status-warning'}">
                                ${item.review_status === 'verified' ? 'Verified' : 'Needs review'}
                            </span>
                        </button>
                    `).join('');

                    listEl.querySelectorAll('.admin-row-btn').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            listEl.querySelectorAll('.admin-row-btn').forEach((b) => b.classList.remove('is-selected'));
                            btn.classList.add('is-selected');
                            selectItem(currentItems[Number(btn.dataset.idx)]);
                        });
                    });
                } catch (err) {
                    listEl.innerHTML = `
                        <div class="ui-error-box" style="margin: var(--space-12);">
                            <span>${esc(err.message)}</span>
                            <button type="button" id="btn-retry-admin" class="ui-btn ui-btn-primary ui-btn-compact">Retry</button>
                        </div>
                    `;
                    listEl.querySelector('#btn-retry-admin')?.addEventListener('click', loadList);
                }
            }

            function selectItem(item) {
                activeId = Number(item.id);
                document.getElementById('edit-id').value = item.id;
                document.getElementById('edit-mesh-key').textContent = item.mesh_key;
                document.getElementById('edit-display-name').value = item.display_name || '';
                document.getElementById('edit-latin-name').value = item.latin_name || '';
                document.getElementById('edit-region').value = item.region || '';
                document.getElementById('edit-location').value = item.location_text || '';
                document.getElementById('edit-function').value = item.function_text || '';
                document.getElementById('edit-related').value = item.related_parts || '';
                document.getElementById('edit-source-name').value = item.source_name || '';
                document.getElementById('edit-source-url').value = item.source_url || '';
                document.getElementById('edit-review-status').value = item.review_status || 'needs_review';
                document.getElementById('btn-save-structure').disabled = false;
                document.getElementById('edit-feedback').hidden = true;
            }

            let debounceTimer = null;
            qInput.addEventListener('input', () => {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => { currentPage = 1; loadList(); }, 220);
            });
            sysSelect.addEventListener('change', () => { currentPage = 1; loadList(); });
            statSelect.addEventListener('change', () => { currentPage = 1; loadList(); });
            document.getElementById('btn-prev-page').addEventListener('click', () => { if (currentPage > 1) { currentPage--; loadList(); } });
            document.getElementById('btn-next-page').addEventListener('click', () => { currentPage++; loadList(); });

            document.getElementById('admin-edit-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const saveBtn = document.getElementById('btn-save-structure');
                const fb = document.getElementById('edit-feedback');
                fb.hidden = true;
                saveBtn.disabled = true;
                saveBtn.classList.add('is-loading');
                saveBtn.innerHTML = '<span class="ui-spinner"></span><span>Saving</span>';

                try {
                    await maybeSlow(1500);
                    const res = await fetch('./api/admin.php', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': CSRF_TOKEN },
                        body: JSON.stringify({
                            id: Number(document.getElementById('edit-id').value),
                            display_name: document.getElementById('edit-display-name').value.trim(),
                            latin_name: document.getElementById('edit-latin-name').value.trim(),
                            region: document.getElementById('edit-region').value.trim(),
                            location_text: document.getElementById('edit-location').value.trim(),
                            function_text: document.getElementById('edit-function').value.trim(),
                            related_parts: document.getElementById('edit-related').value.trim(),
                            source_name: document.getElementById('edit-source-name').value.trim(),
                            source_url: document.getElementById('edit-source-url').value.trim(),
                            review_status: document.getElementById('edit-review-status').value
                        })
                    });
                    const data = await res.json();
                    if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save changes.');

                    fb.className = 'ui-status-tag ui-status-success';
                    fb.textContent = 'Changes saved.';
                    fb.hidden = false;
                    await loadList();
                } catch (err) {
                    fb.className = 'ui-status-tag ui-status-error';
                    fb.textContent = err.message;
                    fb.hidden = false;
                } finally {
                    saveBtn.disabled = false;
                    saveBtn.classList.remove('is-loading');
                    saveBtn.textContent = 'Save changes';
                }
            });

            loadList();
        })();
        <?php endif; ?>
    </script>
</body>
</html>
