# AnatomeX — Interactive 3D Human Anatomy Atlas

AnatomeX is an offline-capable, medically grounded 3D human anatomy atlas built with vanilla HTML, CSS, ES modules, Three.js (`r169`), PHP (PDO), and MySQL. Every 3D anatomical structure is derived from real open anatomical meshes (**Z-Anatomy / BodyParts3D**, `CC BY-SA 4.0`) exported into Draco-compressed Low, Medium, and High quality `.glb` files.

> **Educational Notice:** AnatomeX is built strictly for anatomy education and visual study. It does not provide medical diagnosis or clinical advice.

## Key Capabilities

- **2,775 Separate Named Anatomical Meshes Across 9 Layers**:
  - `skeleton.glb` (bones, teeth, costal cartilages, articular & intervertebral discs)
  - `muscles.glb` (skeletal muscles, tendons, aponeuroses, fasciae, retinacula)
  - `cardiovascular.glb` (heart chambers, cardiac valves, pulmonary vessels, systemic arteries & veins)
  - `nervous.glb` (brain, spinal cord, sense organs, cranial & peripheral nerves)
  - `respiratory.glb` (trachea, bronchial tree, pulmonary lobes, pleura)
  - `digestive.glb` (salivary glands, esophagus, stomach, liver, gallbladder, pancreas, small & large intestines)
  - `urinary.glb` (kidneys, renal pelvises, ureters, urinary bladder, urethra)
  - `lymphatic.glb` (spleen, thymus, regional lymph node chains)
  - `skin.glb` (outer dermal shell partitioned into 256 named clinical surface regions)
- **Tissue-Specific PBR Realism**: Distinct physically based materials and procedural micro-surface maps for cortical bone osteon grain, hyaline cartilage, directional striated muscle fibers, silky collagen tendons, arterial/venous vessels, neural tissue, wet serous organ sheen, and skin.
- **Dissection & Study Controls**:
  - Cursor-targeted zoom with adaptive near/far frustum planes (zero near-plane clipping down to middle-ear ossicles)
  - Continuous **Layer Depth Peel** (`Skin -> Muscles -> Organs -> Skeleton`)
  - Per-system **Show / Hide**, **Isolate**, and **X-Ray** modes
  - Non-overlapping outer-column **Smart 3D Leader-Line Labels** filtered by zoom distance
  - **Instant Keyboard Search** (`/` or `Ctrl+K`, arrow keys + `Enter` camera flight)
  - **Scalpel Mode** (movable Axial `Y`, Sagittal `X`, and Coronal `Z` cross-section plane)
  - **Regional Explode View** (radial separation and exact reassembly by body region)
  - **Guided Camera Journeys** (*Blood Flow*, *Food Digestion*, and *Breathing* with Play, Pause, Previous, and Next)
  - **Interactive 3D Identification Quiz** (*"Find this part on the body"* with live timer, score, saved attempts, and interactive mistake review)
- **PHP & MySQL Study Backend**:
  - Six relational tables (`users`, `systems`, `structures`, `bookmarks`, `notes`, `quiz_attempts`)
  - PDO prepared statements, `password_hash()`, session hardening, CSRF protection, and input validation
  - Verified plain-English structure summaries matched to **Terminologia Anatomica (`TA2`)** and **Z-Anatomy / Wikipedia** reference sources, with unchecked entries transparently marked `Needs review`
  - Authenticated **Admin Panel** (`admin.php`) for editing anatomical names, summaries, sources, and verification status
- **100% Local & Offline Ready**: All Three.js modules, Draco WASM/JS decoders, IBM Plex Sans & Mono WOFF2 fonts, custom SVG line icons, and 3D `.glb` models live locally in `assets/` with zero CDN dependencies and zero build step.

## Quick Start (XAMPP Local)

1. Place this folder at `htdocs/anatomex` inside XAMPP and ensure **Apache** and **MySQL** are running.
2. Initialize the database via browser at `http://localhost/anatomex/setup.php` (or via CLI: `php setup.php --cli`).
3. Open `http://localhost/anatomex/` in any modern WebGL2 browser.
4. Editorial Admin Panel: `http://localhost/anatomex/admin.php`.
5. Asset Attributions & Licenses: `http://localhost/anatomex/credits.html`.

For **cPanel Shared Hosting** deployment instructions, see `DEPLOY.md`.

## Rebuilding GLB Models from Z-Anatomy Source (`tools/export.py`)

```bash
blender --background --factory-startup --python tools/export.py -- \
  --blend "/path/to/Z-Anatomy/Startup.blend" \
  --ta2 "/path/to/TA2.csv" \
  --out "./assets/models" \
  --meta "./tools/structures_meta.json" \
  --system all \
  --quality low,medium,high \
  --extract-meta
```

## License & Attribution

- **3D Anatomical Models & Definitions**: Derived from [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy) and [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) (DBCLS), licensed under **Creative Commons Attribution-ShareAlike 4.0 International (`CC BY-SA 4.0`)**. See `credits.html` for full per-asset credits.
- **Three.js (`r169`)**: MIT License (`assets/vendor/three/LICENSE`).
- **Google Draco Decoder**: Apache License 2.0.
- **IBM Plex Sans & IBM Plex Mono**: SIL Open Font License 1.1 (`assets/fonts/LICENSE.txt`).
