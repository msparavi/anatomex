<?php
/**
 * AnatomeX Authentication Endpoint
 * Actions: GET (session & CSRF status), POST action=register | login | logout
 * Section B Rules 8 & 9:
 * - Rate-limits repeated failed login attempts (5 attempts per 15 minutes per IP/email -> HTTP 429).
 * - Never exposes database or setup errors to visitors.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_SECONDS = 900; // 15 minutes

function get_client_ip(): string {
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    return substr(preg_replace('/[^0-9a-fA-F:.]/', '', $ip) ?: '0.0.0.0', 0, 45);
}

function ensure_login_attempts_table(PDO $pdo): void {
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS `login_attempts` (
            `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
            `ip_address` VARCHAR(45) NOT NULL,
            `email_key` VARCHAR(190) NOT NULL DEFAULT '',
            `attempted_at` INT UNSIGNED NOT NULL,
            PRIMARY KEY (`id`),
            KEY `idx_login_ip_time` (`ip_address`, `attempted_at`),
            KEY `idx_login_email_time` (`email_key`, `attempted_at`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );
}

function check_login_rate_limit(PDO $pdo, string $ip, string $email): void {
    $cutoff = time() - LOGIN_WINDOW_SECONDS;
    // Session-level fallback check
    $sessList = array_values(array_filter(
        (array) ($_SESSION['login_fail_times'] ?? []),
        static fn($ts) => is_int($ts) && $ts >= $cutoff
    ));
    $_SESSION['login_fail_times'] = $sessList;
    if (count($sessList) >= LOGIN_MAX_ATTEMPTS) {
        header('Retry-After: ' . LOGIN_WINDOW_SECONDS);
        json_response([
            'ok'    => false,
            'error' => 'Too many sign-in tries. Please wait 15 minutes and try again.',
        ], 429);
    }

    try {
        ensure_login_attempts_table($pdo);
        $pdo->prepare('DELETE FROM login_attempts WHERE attempted_at < :cut')->execute([':cut' => $cutoff]);

        $stmt = $pdo->prepare(
            'SELECT COUNT(*) FROM login_attempts
             WHERE attempted_at >= :cut AND (ip_address = :ip OR (email_key <> \'\' AND email_key = :em))'
        );
        $stmt->execute([':cut' => $cutoff, ':ip' => $ip, ':em' => $email]);
        $recentFails = (int) $stmt->fetchColumn();

        if ($recentFails >= LOGIN_MAX_ATTEMPTS) {
            header('Retry-After: ' . LOGIN_WINDOW_SECONDS);
            json_response([
                'ok'    => false,
                'error' => 'Too many sign-in tries. Please wait 15 minutes and try again.',
            ], 429);
        }
    } catch (Throwable $e) {
        // Fallback already checked in session above
    }
}

function record_failed_login(PDO $pdo, string $ip, string $email): void {
    $now = time();
    $sessList = (array) ($_SESSION['login_fail_times'] ?? []);
    $sessList[] = $now;
    $_SESSION['login_fail_times'] = $sessList;

    try {
        ensure_login_attempts_table($pdo);
        $ins = $pdo->prepare(
            'INSERT INTO login_attempts (ip_address, email_key, attempted_at) VALUES (:ip, :em, :ts)'
        );
        $ins->execute([':ip' => $ip, ':em' => $email, ':ts' => $now]);
    } catch (Throwable $e) {
        // Ignore logging failure
    }
}

function clear_login_failures(PDO $pdo, string $ip, string $email): void {
    $_SESSION['login_fail_times'] = [];
    try {
        $del = $pdo->prepare('DELETE FROM login_attempts WHERE ip_address = :ip OR email_key = :em');
        $del->execute([':ip' => $ip, ':em' => $email]);
    } catch (Throwable $e) {
        // Ignore cleanup failure
    }
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $dbReady = false;
    try {
        get_pdo()->query('SELECT 1 FROM users LIMIT 1');
        $dbReady = true;
    } catch (Throwable $e) {
        $dbReady = false;
    }

    json_response([
        'ok'         => true,
        'db_ready'   => $dbReady,
        'csrf_token' => get_csrf_token(),
        'user'       => $dbReady ? current_user() : null,
    ]);
}

if ($method !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

require_csrf();
$body = read_json_body();
$action = clean_text($body['action'] ?? '', 30);

try {
    $pdo = get_pdo();
} catch (Throwable $e) {
    json_response(['ok' => false, 'error' => 'Some details are not available right now.'], 503);
}

if ($action === 'logout') {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'] ?? '', $params['secure'], $params['httponly']);
    }
    session_destroy();
    session_start();
    json_response([
        'ok'         => true,
        'csrf_token' => get_csrf_token(),
        'user'       => null,
    ]);
}

if ($action === 'register') {
    $name = clean_text($body['name'] ?? '', 100);
    $email = strtolower(clean_text($body['email'] ?? '', 190));
    $password = (string) ($body['password'] ?? '');

    if (mb_strlen($name) < 2) {
        json_response(['ok' => false, 'error' => 'Name must be at least 2 characters.'], 422);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_response(['ok' => false, 'error' => 'Enter a valid email address.'], 422);
    }
    if (strlen($password) < 8) {
        json_response(['ok' => false, 'error' => 'Password must be at least 8 characters.'], 422);
    }

    $check = $pdo->prepare('SELECT id FROM users WHERE email = :email LIMIT 1');
    $check->execute([':email' => $email]);
    if ($check->fetch()) {
        json_response(['ok' => false, 'error' => 'An account with this email already exists.'], 409);
    }

    $hash = password_hash($password, PASSWORD_DEFAULT);
    $ins = $pdo->prepare('INSERT INTO users (name, email, password_hash, role) VALUES (:name, :email, :hash, :role)');
    $ins->execute([
        ':name'  => $name,
        ':email' => $email,
        ':hash'  => $hash,
        ':role'  => 'student',
    ]);

    session_regenerate_id(true);
    $_SESSION['user_id'] = (int) $pdo->lastInsertId();

    json_response([
        'ok'         => true,
        'csrf_token' => get_csrf_token(),
        'user'       => current_user(),
    ], 201);
}

if ($action === 'login') {
    $email = strtolower(clean_text($body['email'] ?? '', 190));
    $password = (string) ($body['password'] ?? '');
    $ip = get_client_ip();

    check_login_rate_limit($pdo, $ip, $email);

    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '') {
        record_failed_login($pdo, $ip, $email);
        json_response(['ok' => false, 'error' => 'Enter both a valid email and password.'], 422);
    }

    $stmt = $pdo->prepare('SELECT id, password_hash FROM users WHERE email = :email LIMIT 1');
    $stmt->execute([':email' => $email]);
    $row = $stmt->fetch();

    if (!$row || !password_verify($password, (string) $row['password_hash'])) {
        record_failed_login($pdo, $ip, $email);
        json_response(['ok' => false, 'error' => 'Incorrect email or password.'], 401);
    }

    clear_login_failures($pdo, $ip, $email);
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int) $row['id'];

    json_response([
        'ok'         => true,
        'csrf_token' => get_csrf_token(),
        'user'       => current_user(),
    ]);
}

json_response(['ok' => false, 'error' => 'Some details are not available right now.'], 400);
