# AnatomeX — cPanel & XAMPP Deployment Guide

AnatomeX is engineered to run without any build step, external CDN, or external API on both **XAMPP (local offline workstation)** and **cPanel Shared Hosting** (root domain or subdirectory).

## 1. Server Requirements
- **Web Server**: Apache 2.4+ or LiteSpeed (with `.htaccess` enabled)
- **PHP**: PHP 8.0+ with `pdo_mysql`, `mbstring`, `json`, and `session` enabled
- **Database**: MySQL 5.7+ / 8.0+ or MariaDB 10.3+
- **Disk Space**: ~65 MB for all application code, fonts, Three.js/Draco decoders, SQL catalog, and Low/Medium/High 3D `.glb` anatomical systems

## 2. Deploying on cPanel Shared Hosting

### Step 1 — Create MySQL Database & User
1. Log in to **cPanel** and open **MySQL Database Wizard** (or **MySQL Databases**).
2. Create a database (for example, `cpaneluser_anatomex`).
3. Create a MySQL user (for example, `cpaneluser_atlas`) with a strong password.
4. Assign the user to the database with **ALL PRIVILEGES**.

### Step 2 — Upload Application Files
1. Upload the project contents into `public_html/` (or a subdirectory such as `public_html/anatomex/` — all frontend and API paths in AnatomeX are strictly relative `./...`).
2. Ensure `.htaccess` is uploaded (enable **Show Hidden Files (dotfiles)** in cPanel File Manager).
   - `.htaccess` registers `AddType model/gltf-binary .glb` and `AddType application/wasm .wasm`, enables `mod_deflate` compression, sets 30-day browser caching for `.glb` / `.wasm` / `.woff2`, and blocks public web access to `config/`, `tools/`, and `database.sql`.

### Step 3 — Configure Database Credentials (`config/database.php`)
Edit the single configuration file `config/database.php` (or create `config/database.local.php` returning an array with the keys below):

```php
<?php
return [
    'host'     => '127.0.0.1',
    'port'     => 3306,
    'dbname'   => 'cpaneluser_anatomex',
    'username' => 'cpaneluser_atlas',
    'password' => 'YOUR_STRONG_DB_PASSWORD',
    'charset'  => 'utf8mb4',
];
```

### Step 4 — Initialize Schema & Seed Anatomical Catalog
Choose **either** method:
- **Browser One-Click Setup (Recommended)**:
  1. Visit `https://yourdomain.com/setup.php` (or `https://yourdomain.com/anatomex/setup.php`).
  2. Set your desired **Administrator Email** and **Administrator Password** and click **Initialize / Update Database Schema & Seed Catalog**.
  3. After setup succeeds, delete or rename `setup.php` on production cPanel servers so third parties cannot re-run setup.
- **phpMyAdmin Import**:
  1. Open **phpMyAdmin** in cPanel, select your database, open the **Import** tab, and upload `database.sql`.
  2. Register an account in the app and promote its `role` column to `'admin'` in the `users` table if not using `setup.php`.

## 3. Running Locally on XAMPP (Offline Mode)
1. Place the project in `C:\xampp\htdocs\anatomex`.
2. Start **Apache** and **MySQL** in XAMPP Control Panel.
3. Open `http://localhost/anatomex/setup.php` once (or run `C:\xampp\php\php.exe setup.php --cli`) to initialize the `anatomex` database.
4. Open `http://localhost/anatomex/` — all 3D models, WASM decoders, fonts, icons, and APIs operate completely offline with internet turned off.
