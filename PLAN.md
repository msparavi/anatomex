# AnatomeX — Architecture & Build Plan

AnatomeX is an offline-capable, interactive 3D human anatomy atlas built with vanilla HTML, CSS, ES modules, Three.js, PHP (PDO), and MySQL, using real anatomical meshes derived from Z-Anatomy / BodyParts3D.

## 1. Directory Structure (`htdocs/anatomex`)

- `index.html` — Primary application: full-viewport 3D anatomical hero & atlas viewer, instant search, system matrix, layer peel slider, structure inspector, scalpel cross-section, explode mode, guided journeys, quiz mode, bookmarks, and notes.
- `credits.html` — Complete asset attribution table (source, authors, license, modifications per file, medical text references, educational disclaimer).
- `admin.php` — Authenticated administrator panel to review and edit anatomical structure names, descriptions, functions, sources, and verification status (`Verified` / `Needs review`).
- `setup.php` — One-page database installer and environment health check for XAMPP and cPanel shared hosting.
- `database.sql` — MySQL schema (`users`, `systems`, `structures`, `bookmarks`, `notes`, `quiz_attempts`) and verified anatomical seed catalog.
- `DEPLOY.md` — cPanel shared hosting deployment instructions.
- `.htaccess` — `.glb` and `.wasm` MIME definitions, compression, cache headers, and config protection.
- `config/database.php` — Single database connection configuration file.
- `api/` — JSON endpoints (`bootstrap.php`, `auth.php`, `structures.php`, `bookmarks.php`, `notes.php`, `quiz.php`, `admin.php`) with PDO prepared statements, `password_hash`, sessions, CSRF tokens, and input validation.
- `tools/export.py` — Headless Blender CLI Python pipeline converting Z-Anatomy collections into Draco-compressed Low, Medium, and High `.glb` files split by body system while preserving individual named anatomical meshes and true coordinates.
- `assets/vendor/three/` — Local Three.js core module, official JSM add-ons (`OrbitControls`, `GLTFLoader`, `DRACOLoader`, `RoomEnvironment`), and local Draco WASM/JS decoders.
- `assets/fonts/` — Local WOFF2 fonts (`IBM Plex Sans` and `IBM Plex Mono`, SIL Open Font License 1.1).
- `assets/models/{low,medium,high}/` — Real anatomical `.glb` files split by body system (`skeleton`, `muscles`, `cardiovascular`, `nervous`, `respiratory`, `digestive`, `urinary`, `lymphatic`, and `skin` for full skin-to-skeleton layer peeling).
- `assets/css/tokens.css` & `assets/css/app.css` — Strict medical-instrument design token system and responsive desktop/mobile styles (including mobile bottom sheets).
- `assets/js/` — Vanilla ES modules for WebGL rendering, procedural PBR tissue detail shaders/maps, progressive LOD streaming, raycast picking, cursor-targeted zoom, collision-free 3D leader-line labels, clipping planes, regional explode, camera journeys, quiz engine, and API state management.

## 2. Seven-Phase Execution Order

1. **Phase 1 — Setup, Plan, Assets & Licenses**: Create project structure, install Blender CLI, download Z-Anatomy (`CC BY-SA 4.0`), Three.js (`MIT`), and local fonts (`OFL-1.1`), verify licenses, initialize Git & GitHub sync.
2. **Phase 2 — Skeleton Pipeline & PBR Realism**: Inspect Z-Anatomy collections, build `tools/export.py`, export `skeleton.glb` (Low/Medium/High), build studio-lit Three.js viewer with procedural bone micro-grain PBR material, cursor-centric zoom without near-plane clipping, and verify speed and visual realism in the browser.
3. **Phase 3 — All Body Systems & LOD Streaming**: Export remaining systems (`muscles`, `cardiovascular`, `nervous`, `respiratory`, `digestive`, `urinary`, `lymphatic`, `skin`) across Low/Medium/High tiers within file-size targets (< 8 MB initial load, < 15 MB per subsequent system), with tissue-specific PBR materials (muscle fiber anisotropy/striation, tendon sheen, arterial/venous contrast, neural tissue, wet organ specular coat, translucent skin layer).
4. **Phase 4 — Core Interactive 3D Features**: Layer depth peel slider (skin -> muscles -> organs -> skeleton), per-system show/hide/isolate/x-ray controls, click-to-highlight & smooth camera flight with structure info panel, zoom-aware non-overlapping 3D labels with leader lines, instant keyboard search, movable Scalpel cross-section plane, regional Explode view, Guided Journeys (blood flow, digestion, breathing with play/pause/step), and interactive Quiz mode (timer, score, mistake review).
5. **Phase 5 — PHP & MySQL Backend**: Build `database.sql`, `config/database.php`, `setup.php`, PDO JSON APIs (`users`, `systems`, `structures`, `bookmarks`, `notes`, `quiz_attempts`), CSRF + session security, verified TA2/Wikipedia/Gray's medical summaries with recorded sources and educational disclaimer, bookmarks & personal notes UI, and `admin.php` structure editor.
6. **Phase 6 — Design Polish, Loading States & Mobile**: Refine token-driven medical instrument UI, SVG body-fill intro loader, per-model download progress bar, low-to-high progressive model swap, skeleton placeholders, button spinners, top route bar, empty/error/offline/retry states, keyboard accessibility, `prefers-reduced-motion`, mobile bottom sheets & touch controls, and two full screenshot-critique-improvement cycles.
7. **Phase 7 — Full Verification, cPanel Packaging & Final Report**: Test every requirement (1–60) in the live browser at `http://localhost/anatomex/`, measure FPS, initial payload size, console cleanliness, offline behavior, mobile viewport, and links; fix any partial/failed items; write `DEPLOY.md`; push complete repository to GitHub (`msparavi/anatomex`); deliver final numbered report.
