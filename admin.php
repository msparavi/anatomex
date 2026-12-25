<?php
/**
 * AnatomeX Structure Editorial & Verification Admin Panel
 * Rule 35 & 36: Authenticated admin interface to edit anatomical structure names,
 * descriptions, functions, related parts, medical sources, and review status.
 */

declare(strict_types=1);

require_once __DIR__ . '/api/bootstrap.php';

$csrfToken = get_csrf_token();
$user = current_user();
$isAdmin = ($user && ($user['role'] ?? '') === 'admin');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Admin Panel — AnatomeX 3D Human Anatomy Atlas</title>
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2328b5aa' stroke-width='2'%3E%3Crect x='3' y='3' width='18' height='18' rx='3'/%3E%3Ccircle cx='12' cy='8' r='2.5'/%3E%3Cpath d='M12 10.5v7M8.5 13h7'/%3E%3C/svg%3E">
    <link rel="stylesheet" href="./assets/css/tokens.css">
    <link rel="stylesheet" href="./assets/css/app.css">
    <style>
        .admin-shell {
            max-width: 76rem;
            margin: calc(var(--topbar-height) + var(--space-6)) auto var(--space-12);
            padding: var(--space-0) var(--space-4);
            display: grid;
            grid-template-columns: 1.15fr 1fr;
            gap: var(--space-5);
            align-items: start;
        }
        .admin-card {
            background-color: var(--color-bg-panel);
            border: var(--border-width) solid var(--color-border-default);
            border-radius: var(--radius-md);
            padding: var(--space-4);
            display: flex;
            flex-direction: column;
            gap: var(--space-3);
        }
        .admin-login-box {
            max-width: 26rem;
            margin: calc(var(--topbar-height) + var(--space-12)) auto;
            padding: var(--space-0) var(--space-4);
        }
        .admin-list {
            display: flex;
            flex-direction: column;
            border: var(--border-width) solid var(--color-border-subtle);
            border-radius: var(--radius-sm);
            max-height: 62vh;
            overflow-y: auto;
        }
        @media (max-width: 960px) {
            .admin-shell {
                grid-template-columns: 1fr;
            }
        }
    </style>
</head>
<body class="page-scrollable">
    <header class="topbar">
        <div class="brand-group">
            <a href="./" class="brand-link">
                <span class="brand-mark">+</span>
                <span>AnatomeX Admin</span>
            </a>
            <span class="edu-pill">Editorial &amp; Source Verification</span>
        </div>
        <div></div>
        <div class="topbar-actions">
            <a href="./" class="btn">Open 3D Atlas</a>
            <a href="./credits.html" class="btn">Credits</a>
            <a href="./setup.php" class="btn">DB Setup</a>
            <?php if ($user): ?>
                <button type="button" id="btn-admin-logout" class="btn">Sign out (<?= htmlspecialchars((string) $user['name'], ENT_QUOTES, 'UTF-8') ?>)</button>
            <?php endif; ?>
        </div>
    </header>

    <?php if (!$isAdmin): ?>
        <main class="admin-login-box">
            <section class="admin-card">
                <h1 style="margin: var(--space-0); font-size: var(--text-lg);">Administrator Sign In</h1>
                <?php if ($user): ?>
                    <div class="state-banner is-warn">
                        Signed in as <strong><?= htmlspecialchars((string) $user['email'], ENT_QUOTES, 'UTF-8') ?></strong> (student role). Sign in with an administrator account to edit anatomical structures.
                    </div>
                <?php else: ?>
                    <p class="info-text" style="color: var(--color-text-secondary); font-size: var(--text-xs);">
                        Sign in with your administrator credentials (created during <a href="./setup.php">setup.php</a>) to manage anatomical names, plain-English clinical summaries, and source verification status.
                    </p>
                <?php endif; ?>
                <form id="admin-login-form" style="display: flex; flex-direction: column; gap: var(--space-3);">
                    <div class="form-field">
                        <label for="admin-email" class="form-label">Admin Email</label>
                        <input id="admin-email" class="form-input" type="email" required value="admin@anatomex.local">
                    </div>
                    <div class="form-field">
                        <label for="admin-pass" class="form-label">Password</label>
                        <input id="admin-pass" class="form-input" type="password" required placeholder="Enter admin password">
                    </div>
                    <div id="admin-login-err" class="state-banner is-error" style="display: none;"></div>
                    <button type="submit" id="btn-admin-login" class="btn btn-accent">Sign In as Administrator</button>
                </form>
            </section>
        </main>
    <?php else: ?>
        <main class="admin-shell">
            <section class="admin-card" aria-label="Anatomical structures catalog">
                <div class="control-label-row">
                    <h1 style="margin: var(--space-0); font-size: var(--text-base);">Anatomical Structures</h1>
                    <span id="admin-count-badge" class="mono-value">Loading...</span>
                </div>
                <div style="display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: var(--space-2);">
                    <input id="filter-q" class="form-input" type="search" placeholder="Filter by name, Latin, or mesh key...">
                    <select id="filter-sys" class="form-select">
                        <option value="">All Systems</option>
                        <option value="skeleton">Skeleton</option>
                        <option value="muscles">Muscles</option>
                        <option value="cardiovascular">Heart and Vessels</option>
                        <option value="nervous">Nervous System</option>
                        <option value="respiratory">Breathing</option>
                        <option value="digestive">Digestion</option>
                        <option value="urinary">Urinary</option>
                        <option value="lymphatic">Lymphatic</option>
                        <option value="skin">Skin Surface</option>
                    </select>
                    <select id="filter-status" class="form-select">
                        <option value="">All Statuses</option>
                        <option value="needs_review">Needs review</option>
                        <option value="verified">Verified</option>
                    </select>
                </div>

                <div id="admin-list" class="admin-list"></div>

                <div class="control-label-row">
                    <button type="button" id="btn-prev-page" class="btn btn-sm">Previous</button>
                    <span id="admin-page-info" class="mono-value">Page 1</span>
                    <button type="button" id="btn-next-page" class="btn btn-sm">Next</button>
                </div>
            </section>

            <section class="admin-card" aria-label="Edit selected anatomical structure">
                <div class="control-label-row">
                    <h2 style="margin: var(--space-0); font-size: var(--text-base);">Edit Structure Record</h2>
                    <span id="edit-mesh-key" class="mono-value">Select a structure</span>
                </div>

                <form id="admin-edit-form" style="display: flex; flex-direction: column; gap: var(--space-3);">
                    <input type="hidden" id="edit-id" value="">

                    <div class="form-field">
                        <label for="edit-display-name" class="form-label">English Display Name</label>
                        <input id="edit-display-name" class="form-input" type="text" required maxlength="190">
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2);">
                        <div class="form-field">
                            <label for="edit-latin-name" class="form-label">Latin Name (TA2)</label>
                            <input id="edit-latin-name" class="form-input" type="text" maxlength="190">
                        </div>
                        <div class="form-field">
                            <label for="edit-region" class="form-label">Body Region</label>
                            <input id="edit-region" class="form-input" type="text" maxlength="80">
                        </div>
                    </div>

                    <div class="form-field">
                        <label for="edit-location" class="form-label">Anatomical Location (short, simple English)</label>
                        <input id="edit-location" class="form-input" type="text" maxlength="400">
                    </div>

                    <div class="form-field">
                        <label for="edit-function" class="form-label">Function &amp; Clinical Summary (checked against reliable source)</label>
                        <textarea id="edit-function" class="form-textarea" required maxlength="2000"></textarea>
                    </div>

                    <div class="form-field">
                        <label for="edit-related" class="form-label">Related Parts (comma-separated)</label>
                        <input id="edit-related" class="form-input" type="text" maxlength="500">
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2);">
                        <div class="form-field">
                            <label for="edit-source-name" class="form-label">Recorded Reliable Source</label>
                            <input id="edit-source-name" class="form-input" type="text" maxlength="255" placeholder="e.g. Gray's Anatomy / TA2 / Wikipedia">
                        </div>
                        <div class="form-field">
                            <label for="edit-review-status" class="form-label">Verification Status</label>
                            <select id="edit-review-status" class="form-select">
                                <option value="needs_review">Needs review</option>
                                <option value="verified">Verified</option>
                            </select>
                        </div>
                    </div>

                    <div class="form-field">
                        <label for="edit-source-url" class="form-label">Reference Source URL (optional)</label>
                        <input id="edit-source-url" class="form-input" type="url" maxlength="300" placeholder="https://en.wikipedia.org/wiki/...">
                    </div>

                    <div id="edit-feedback" class="state-banner" style="display: none;"></div>

                    <button type="submit" id="btn-save-structure" class="btn btn-accent" disabled>Save Changes</button>
                </form>

                <div class="disclaimer-box">
                    Rule 36 Editorial Standard: Keep medical text concise and in simple English. Never invent anatomy facts. Record the verified source before switching an entry from <em>Needs review</em> to <em>Verified</em>. For education only, not medical advice.
                </div>
            </section>
        </main>
    <?php endif; ?>

    <script>
        const CSRF_TOKEN = <?= json_encode($csrfToken) ?>;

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
            errEl.style.display = 'none';
            btn.disabled = true;
            btn.innerHTML = '<span class="btn-spinner"></span><span>Signing in...</span>';
            try {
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
                    throw new Error(data.error || 'Authentication failed.');
                }
                window.location.reload();
            } catch (err) {
                errEl.textContent = err.message;
                errEl.style.display = 'flex';
                btn.disabled = false;
                btn.textContent = 'Sign In as Administrator';
            }
        });

        <?php if ($isAdmin): ?>
        (() => {
            let currentPage = 1;
            let totalRows = 0;
            let perPage = 40;
            let currentItems = [];

            const listEl = document.getElementById('admin-list');
            const qInput = document.getElementById('filter-q');
            const sysSelect = document.getElementById('filter-sys');
            const statSelect = document.getElementById('filter-status');

            function esc(s) {
                return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            }

            async function loadList() {
                listEl.innerHTML = '<div style="padding: var(--space-3); display:flex; flex-direction:column; gap: var(--space-2);"><div class="skeleton-block skel-line-md"></div><div class="skeleton-block skel-line-md"></div><div class="skeleton-block skel-line-md"></div></div>';
                const params = new URLSearchParams({
                    q: qInput.value.trim(),
                    system: sysSelect.value,
                    review_status: statSelect.value,
                    page: String(currentPage)
                });
                try {
                    const res = await fetch(`./api/admin.php?${params.toString()}`, { credentials: 'same-origin' });
                    const data = await res.json();
                    if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to load structures.');
                    totalRows = data.total;
                    perPage = data.per_page;
                    currentItems = data.structures || [];

                    document.getElementById('admin-count-badge').textContent = `${totalRows} structures`;
                    const maxPage = Math.max(1, Math.ceil(totalRows / perPage));
                    document.getElementById('admin-page-info').textContent = `Page ${currentPage} / ${maxPage}`;
                    document.getElementById('btn-prev-page').disabled = currentPage <= 1;
                    document.getElementById('btn-next-page').disabled = currentPage >= maxPage;

                    if (currentItems.length === 0) {
                        listEl.innerHTML = '<div class="state-banner" style="margin: var(--space-3);">No structures match the current filter.</div>';
                        return;
                    }

                    listEl.innerHTML = currentItems.map((item, idx) => `
                        <button type="button" class="search-item" data-idx="${idx}">
                            <div>
                                <div class="search-item-name">${esc(item.display_name)}</div>
                                <div class="search-item-sub">${esc(item.system_name)} · ${esc(item.mesh_key)}</div>
                            </div>
                            <span class="badge ${item.review_status === 'verified' ? 'badge-verified' : 'badge-review'}">
                                ${item.review_status === 'verified' ? 'Verified' : 'Needs review'}
                            </span>
                        </button>
                    `).join('');

                    listEl.querySelectorAll('.search-item').forEach((btn) => {
                        btn.addEventListener('click', () => selectItem(currentItems[Number(btn.dataset.idx)]));
                    });
                } catch (err) {
                    listEl.innerHTML = `<div class="state-banner is-error" style="margin: var(--space-3);"><div>${esc(err.message)}</div><button type="button" id="btn-retry-admin" class="btn btn-sm">Retry</button></div>`;
                    listEl.querySelector('#btn-retry-admin')?.addEventListener('click', loadList);
                }
            }

            function selectItem(item) {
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
                document.getElementById('edit-feedback').style.display = 'none';
            }

            let debounceTimer = null;
            qInput.addEventListener('input', () => {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => { currentPage = 1; loadList(); }, 200);
            });
            sysSelect.addEventListener('change', () => { currentPage = 1; loadList(); });
            statSelect.addEventListener('change', () => { currentPage = 1; loadList(); });
            document.getElementById('btn-prev-page').addEventListener('click', () => { if (currentPage > 1) { currentPage--; loadList(); } });
            document.getElementById('btn-next-page').addEventListener('click', () => { currentPage++; loadList(); });

            document.getElementById('admin-edit-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const saveBtn = document.getElementById('btn-save-structure');
                const fb = document.getElementById('edit-feedback');
                fb.style.display = 'none';
                saveBtn.disabled = true;
                saveBtn.innerHTML = '<span class="btn-spinner"></span><span>Saving...</span>';

                try {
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
                    if (!res.ok || !data.ok) throw new Error(data.error || 'Update failed.');

                    fb.className = 'state-banner';
                    fb.textContent = 'Structure record saved cleanly.';
                    fb.style.display = 'flex';
                    await loadList();
                } catch (err) {
                    fb.className = 'state-banner is-error';
                    fb.textContent = err.message;
                    fb.style.display = 'flex';
                } finally {
                    saveBtn.disabled = false;
                    saveBtn.textContent = 'Save Changes';
                }
            });

            loadList();
        })();
        <?php endif; ?>
    </script>
</body>
</html>
