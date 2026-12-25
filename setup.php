<?php
/**
 * AnatomeX One-Page Database Setup & Health Diagnostic
 * Rule 33: MySQL tables (users, systems, structures, bookmarks, notes, quiz_attempts),
 * imports database.sql, seeds default admin user safely with password_hash(),
 * and supports both XAMPP and cPanel shared hosting (plus CLI execution).
 */

declare(strict_types=1);

require_once __DIR__ . '/api/bootstrap.php';

$cfg = get_db_config();
$sqlPath = __DIR__ . '/database.sql';
$csrfToken = get_csrf_token();
$message = '';
$error = '';

function execute_sql_batch(PDO $pdo, string $sqlFile): int {
    $handle = fopen($sqlFile, 'rb');
    if (!$handle) {
        throw new RuntimeException('Cannot read database.sql.');
    }

    $executed = 0;
    $buffer = '';
    while (($line = fgets($handle)) !== false) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '--') || str_starts_with($trimmed, '/*')) {
            continue;
        }
        $buffer .= $line;
        if (str_ends_with(rtrim($line), ';')) {
            $pdo->exec($buffer);
            $executed++;
            $buffer = '';
        }
    }
    if (trim($buffer) !== '') {
        $pdo->exec($buffer);
        $executed++;
    }
    fclose($handle);
    return $executed;
}

function run_anatomex_install(array $cfg, string $sqlPath, string $adminEmail, string $adminPass): array {
    if (!is_file($sqlPath)) {
        throw new RuntimeException('database.sql file is missing in project root.');
    }

    // Attempt CREATE DATABASE first (works on local XAMPP; gracefully ignored on restricted cPanel users where DB already exists)
    try {
        $serverPdo = get_pdo(false);
        $safeDb = str_replace('`', '``', (string) $cfg['dbname']);
        $serverPdo->exec("CREATE DATABASE IF NOT EXISTS `{$safeDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        // On cPanel shared hosting, user connects directly to pre-created database
    }

    $pdo = get_pdo(true);
    $statements = execute_sql_batch($pdo, $sqlPath);

    // Ensure default administrator account exists using PHP password_hash()
    $hash = password_hash($adminPass, PASSWORD_DEFAULT);
    $upsertAdmin = $pdo->prepare(
        'INSERT INTO users (name, email, password_hash, role)
         VALUES (:name, :email, :hash, :role)
         ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = VALUES(role)'
    );
    $upsertAdmin->execute([
        ':name'  => 'AnatomeX Administrator',
        ':email' => strtolower($adminEmail),
        ':hash'  => $hash,
        ':role'  => 'admin',
    ]);

    $counts = [];
    foreach (['users', 'systems', 'structures', 'bookmarks', 'notes', 'quiz_attempts'] as $tbl) {
        $counts[$tbl] = (int) $pdo->query("SELECT COUNT(*) FROM `{$tbl}`")->fetchColumn();
    }

    return ['statements' => $statements, 'counts' => $counts];
}

// CLI execution mode: php setup.php --cli
if (PHP_SAPI === 'cli') {
    try {
        $res = run_anatomex_install($cfg, $sqlPath, 'admin@anatomex.local', 'AnatomeX#2026');
        echo "SETUP_CLI_OK: Executed {$res['statements']} SQL statements.\n";
        foreach ($res['counts'] as $tbl => $cnt) {
            echo "  - {$tbl}: {$cnt} rows\n";
        }
        exit(0);
    } catch (Throwable $e) {
        fwrite(STDERR, "SETUP_CLI_ERROR: " . $e->getMessage() . "\n");
        exit(1);
    }
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    require_csrf();
    $adminEmail = clean_text($_POST['admin_email'] ?? 'admin@anatomex.local', 190);
    $adminPass = (string) ($_POST['admin_password'] ?? 'AnatomeX#2026');

    if (!filter_var($adminEmail, FILTER_VALIDATE_EMAIL) || strlen($adminPass) < 8) {
        $error = 'Provide a valid administrator email and a password of at least 8 characters.';
    } else {
        try {
            $res = run_anatomex_install($cfg, $sqlPath, $adminEmail, $adminPass);
            $message = sprintf(
                'Database initialized cleanly (%d statements executed, %d anatomical structures loaded). Admin account %s is ready.',
                $res['statements'],
                $res['counts']['structures'] ?? 0,
                $adminEmail
            );
        } catch (Throwable $e) {
            $error = 'Database setup error: ' . $e->getMessage();
        }
    }
}

$tableCounts = [];
$dbConnected = false;
try {
    $pdo = get_pdo(true);
    $dbConnected = true;
    foreach (['users', 'systems', 'structures', 'bookmarks', 'notes', 'quiz_attempts'] as $tbl) {
        try {
            $tableCounts[$tbl] = (int) $pdo->query("SELECT COUNT(*) FROM `{$tbl}`")->fetchColumn();
        } catch (Throwable $inner) {
            $tableCounts[$tbl] = null;
        }
    }
} catch (Throwable $e) {
    $dbConnected = false;
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Database Setup — AnatomeX 3D Human Anatomy Atlas</title>
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2328b5aa' stroke-width='2'%3E%3Crect x='3' y='3' width='18' height='18' rx='3'/%3E%3Ccircle cx='12' cy='8' r='2.5'/%3E%3Cpath d='M12 10.5v7M8.5 13h7'/%3E%3C/svg%3E">
    <link rel="stylesheet" href="./assets/css/tokens.css">
    <link rel="stylesheet" href="./assets/css/app.css">
    <style>
        .setup-wrap {
            max-width: 44rem;
            margin: calc(var(--topbar-height) + var(--space-8)) auto var(--space-12);
            padding: var(--space-0) var(--space-4);
            display: flex;
            flex-direction: column;
            gap: var(--space-5);
        }
        .setup-card {
            background-color: var(--color-bg-panel);
            border: var(--border-width) solid var(--color-border-default);
            border-radius: var(--radius-md);
            padding: var(--space-5);
            display: flex;
            flex-direction: column;
            gap: var(--space-4);
        }
        .status-grid {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: var(--space-2);
        }
    </style>
</head>
<body class="page-scrollable">
    <header class="topbar">
        <div class="brand-group">
            <a href="./" class="brand-link">
                <span class="brand-mark">+</span>
                <span>AnatomeX Setup</span>
            </a>
        </div>
        <div></div>
        <div class="topbar-actions">
            <a href="./" class="btn btn-accent">Open 3D Atlas</a>
            <a href="./admin.php" class="btn">Admin Panel</a>
            <a href="./credits.html" class="btn">Credits</a>
        </div>
    </header>

    <main class="setup-wrap">
        <section class="setup-card">
            <div>
                <span class="badge <?= $dbConnected ? 'badge-verified' : 'badge-review' ?>">
                    <?= $dbConnected ? 'MySQL Connected' : 'Awaiting Initialization' ?>
                </span>
                <h1 style="margin: var(--space-2) var(--space-0) var(--space-1); font-size: var(--text-xl);">AnatomeX Database Setup</h1>
                <p class="info-text" style="color: var(--color-text-secondary); font-size: var(--text-xs);">
                    Configured target: <strong style="font-family: var(--font-mono);"><?= htmlspecialchars($cfg['host'] . ':' . $cfg['port'] . '/' . $cfg['dbname'], ENT_QUOTES, 'UTF-8') ?></strong> (settings loaded from <span style="font-family: var(--font-mono);">config/database.php</span>).
                </p>
            </div>

            <?php if ($message !== ''): ?>
                <div class="state-banner" style="border-color: var(--color-status-ok); background-color: var(--color-status-ok-bg); color: var(--color-text-primary);">
                    <?= htmlspecialchars($message, ENT_QUOTES, 'UTF-8') ?>
                </div>
            <?php endif; ?>

            <?php if ($error !== ''): ?>
                <div class="state-banner is-error">
                    <?= htmlspecialchars($error, ENT_QUOTES, 'UTF-8') ?>
                </div>
            <?php endif; ?>

            <div class="status-grid">
                <?php foreach (['users', 'systems', 'structures', 'bookmarks', 'notes', 'quiz_attempts'] as $tbl): ?>
                    <div class="control-card">
                        <span class="info-label"><?= htmlspecialchars($tbl, ENT_QUOTES, 'UTF-8') ?></span>
                        <strong class="mono-value" style="font-size: var(--text-base);">
                            <?= isset($tableCounts[$tbl]) && $tableCounts[$tbl] !== null ? $tableCounts[$tbl] . ' rows' : 'Not created' ?>
                        </strong>
                    </div>
                <?php endforeach; ?>
            </div>

            <form method="post" action="./setup.php" style="display: flex; flex-direction: column; gap: var(--space-3); padding-top: var(--space-3); border-top: var(--border-width) solid var(--color-border-subtle);">
                <input type="hidden" name="csrf_token" value="<?= htmlspecialchars($csrfToken, ENT_QUOTES, 'UTF-8') ?>">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3);">
                    <div class="form-field">
                        <label for="admin_email" class="form-label">Administrator Email</label>
                        <input id="admin_email" name="admin_email" class="form-input" type="email" required value="admin@anatomex.local">
                    </div>
                    <div class="form-field">
                        <label for="admin_password" class="form-label">Administrator Password</label>
                        <input id="admin_password" name="admin_password" class="form-input" type="text" required minlength="8" value="AnatomeX#2026">
                    </div>
                </div>
                <button type="submit" class="btn btn-accent">Initialize / Update Database Schema &amp; Seed Catalog</button>
            </form>
        </section>
    </main>
</body>
</html>
