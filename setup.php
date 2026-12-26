<?php
/**
 * AnatomeX One-Time Database Setup
 * Section B Rule 5:
 * - Refuses to run (HTTP 403 / CLI exit 1) if an administrator account already exists.
 * - Zero default or hard-coded passwords in either web or CLI mode.
 * - Styled strictly with tokens.css and components.css (no hard-coded colors).
 */

declare(strict_types=1);

require_once __DIR__ . '/api/bootstrap.php';

$cfg = get_db_config();
$sqlPath = __DIR__ . '/database.sql';
$csrfToken = get_csrf_token();
$message = '';
$error = '';

function admin_already_exists(): bool {
    try {
        $pdo = get_pdo(true);
        $cnt = (int) $pdo->query("SELECT COUNT(*) FROM `users` WHERE `role` = 'admin'")->fetchColumn();
        return $cnt > 0;
    } catch (Throwable $e) {
        return false;
    }
}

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

function run_anatomex_install(array $cfg, string $sqlPath, string $adminName, string $adminEmail, string $adminPass): array {
    if (admin_already_exists()) {
        throw new RuntimeException('Setup is locked because an administrator account already exists.');
    }
    if (!is_file($sqlPath)) {
        throw new RuntimeException('database.sql file is missing in project root.');
    }
    if (!filter_var($adminEmail, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('Provide a valid administrator email address.');
    }
    if (strlen($adminPass) < 10) {
        throw new RuntimeException('Administrator password must be at least 10 characters.');
    }

    try {
        $serverPdo = get_pdo(false);
        $safeDb = str_replace('`', '``', (string) $cfg['dbname']);
        $serverPdo->exec("CREATE DATABASE IF NOT EXISTS `{$safeDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        // Shared hosting (cPanel) uses a pre-created database
    }

    $pdo = get_pdo(true);

    // Re-check lock right after connecting
    if (admin_already_exists()) {
        throw new RuntimeException('Setup is locked because an administrator account already exists.');
    }

    $statements = execute_sql_batch($pdo, $sqlPath);

    $hash = password_hash($adminPass, PASSWORD_DEFAULT);
    $insertAdmin = $pdo->prepare(
        'INSERT INTO users (name, email, password_hash, role) VALUES (:name, :email, :hash, :role)'
    );
    $insertAdmin->execute([
        ':name'  => $adminName !== '' ? $adminName : 'Administrator',
        ':email' => strtolower($adminEmail),
        ':hash'  => $hash,
        ':role'  => 'admin',
    ]);

    return ['statements' => $statements];
}

// CLI execution mode: requires explicit --email and --password (or environment variables), never defaults
if (PHP_SAPI === 'cli') {
    if (admin_already_exists()) {
        fwrite(STDERR, "SETUP_REFUSED: An administrator account already exists. Setup will not run again.\n");
        exit(1);
    }
    $opts = getopt('', ['email:', 'password:', 'name::']);
    $cliEmail = trim((string) ($opts['email'] ?? getenv('ANATOMEX_ADMIN_EMAIL') ?: ''));
    $cliPass = (string) ($opts['password'] ?? getenv('ANATOMEX_ADMIN_PASSWORD') ?: '');
    $cliName = trim((string) ($opts['name'] ?? getenv('ANATOMEX_ADMIN_NAME') ?: 'Administrator'));

    if ($cliEmail === '' || $cliPass === '') {
        fwrite(STDERR, "USAGE: php setup.php --email=you@example.com --password=<min-10-chars> [--name=Admin]\n");
        fwrite(STDERR, "No default credentials exist; supply your own administrator email and strong password.\n");
        exit(1);
    }

    try {
        $res = run_anatomex_install($cfg, $sqlPath, $cliName, $cliEmail, $cliPass);
        echo "SETUP_CLI_OK: Initialized database ({$res['statements']} SQL statements) and created administrator account.\n";
        exit(0);
    } catch (Throwable $e) {
        fwrite(STDERR, "SETUP_CLI_ERROR: " . $e->getMessage() . "\n");
        exit(1);
    }
}

$isLocked = admin_already_exists();

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    if ($isLocked) {
        http_response_code(403);
        $error = 'Setup is locked because an administrator account already exists.';
    } else {
        require_csrf();
        $adminName = clean_text($_POST['admin_name'] ?? 'Administrator', 100);
        $adminEmail = clean_text($_POST['admin_email'] ?? '', 190);
        $adminPass = (string) ($_POST['admin_password'] ?? '');
        $adminConfirm = (string) ($_POST['admin_password_confirm'] ?? '');

        if (!filter_var($adminEmail, FILTER_VALIDATE_EMAIL)) {
            $error = 'Enter a valid administrator email address.';
        } elseif (strlen($adminPass) < 10) {
            $error = 'Choose a password with at least 10 characters.';
        } elseif ($adminPass !== $adminConfirm) {
            $error = 'Passwords do not match.';
        } else {
            try {
                run_anatomex_install($cfg, $sqlPath, $adminName, $adminEmail, $adminPass);
                $isLocked = true;
                $message = 'Setup is complete. Your administrator account has been created and setup is now locked.';
            } catch (Throwable $e) {
                $error = 'Could not finish setup right now. Check your database configuration and try again.';
            }
        }
    }
} elseif ($isLocked) {
    http_response_code(403);
}
?>
<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Setup — AnatomeX</title>
    <link rel="stylesheet" href="./assets/css/tokens.css?v=20261226r3">
    <link rel="stylesheet" href="./assets/css/components.css?v=20261226r3">
    <style>
        .setup-header {
            height: var(--topbar-h);
            background-color: var(--bg-surface);
            border-bottom: 1px solid var(--border-line);
            padding: 0 var(--space-24);
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: var(--space-16);
        }
        .setup-brand {
            font-family: var(--font-heading);
            font-size: var(--type-22);
            font-weight: 700;
            color: var(--text-primary);
            text-decoration: none;
        }
        .setup-main {
            max-width: 520px;
            margin: var(--space-48) auto;
            padding: 0 var(--space-16);
        }
        .setup-surface {
            background-color: var(--bg-surface);
            border: 1px solid var(--border-line);
            border-radius: var(--radius-panel);
            box-shadow: var(--shadow-soft);
            padding: var(--space-32);
            display: flex;
            flex-direction: column;
            gap: var(--space-24);
        }
        .setup-field {
            display: flex;
            flex-direction: column;
            gap: var(--space-8);
        }
        .setup-input {
            width: 100%;
            min-height: var(--touch-min);
            padding: 0 var(--space-12);
            background-color: var(--bg-surface);
            border: 1px solid var(--border-strong);
            border-radius: var(--radius-control);
            color: var(--text-primary);
            font-size: var(--type-16);
        }
    </style>
</head>
<body>
    <header class="setup-header">
        <a href="./" class="setup-brand">AnatomeX</a>
        <a href="./" class="ui-btn ui-btn-quiet">Back to Atlas</a>
    </header>

    <main class="setup-main">
        <section class="setup-surface">
            <?php if ($message !== ''): ?>
                <div class="ui-status-tag ui-status-success">Setup complete</div>
                <h1 style="font-size: var(--type-28);">Installation finished</h1>
                <p style="color: var(--text-secondary);"><?= htmlspecialchars($message, ENT_QUOTES, 'UTF-8') ?></p>
                <div>
                    <a href="./" class="ui-btn ui-btn-primary">Open AnatomeX</a>
                </div>
            <?php elseif ($isLocked): ?>
                <div class="ui-status-tag ui-status-warning">Setup locked</div>
                <h1 style="font-size: var(--type-28);">Setup is already complete</h1>
                <p style="color: var(--text-secondary);">
                    An administrator account already exists, so this installer refuses to run again. You can safely delete <code>setup.php</code> from the server.
                </p>
                <div>
                    <a href="./" class="ui-btn ui-btn-primary">Return to AnatomeX</a>
                </div>
            <?php else: ?>
                <div>
                    <h1 style="font-size: var(--type-28);">First-time setup</h1>
                    <p style="color: var(--text-secondary); margin-top: var(--space-8);">
                        Create your administrator account to initialize the database. Once created, setup locks automatically.
                    </p>
                </div>

                <?php if ($error !== ''): ?>
                    <div class="ui-status-tag ui-status-error"><?= htmlspecialchars($error, ENT_QUOTES, 'UTF-8') ?></div>
                <?php endif; ?>

                <form method="post" action="./setup.php" style="display: flex; flex-direction: column; gap: var(--space-16);">
                    <input type="hidden" name="csrf_token" value="<?= htmlspecialchars($csrfToken, ENT_QUOTES, 'UTF-8') ?>">
                    <div class="setup-field">
                        <label for="admin_name"><strong>Administrator name</strong></label>
                        <input id="admin_name" name="admin_name" class="setup-input" type="text" required maxlength="100" autocomplete="name" placeholder="Your name">
                    </div>
                    <div class="setup-field">
                        <label for="admin_email"><strong>Administrator email</strong></label>
                        <input id="admin_email" name="admin_email" class="setup-input" type="email" required maxlength="190" autocomplete="email" placeholder="you@example.com">
                    </div>
                    <div class="setup-field">
                        <label for="admin_password"><strong>Choose a strong password</strong></label>
                        <input id="admin_password" name="admin_password" class="setup-input" type="password" required minlength="10" autocomplete="new-password" placeholder="At least 10 characters">
                    </div>
                    <div class="setup-field">
                        <label for="admin_password_confirm"><strong>Confirm password</strong></label>
                        <input id="admin_password_confirm" name="admin_password_confirm" class="setup-input" type="password" required minlength="10" autocomplete="new-password" placeholder="Re-enter password">
                    </div>
                    <button type="submit" class="ui-btn ui-btn-primary">Initialize AnatomeX</button>
                </form>
            <?php endif; ?>
        </section>
    </main>
</body>
</html>
