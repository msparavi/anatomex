<?php
/**
 * AnatomeX API Bootstrap
 * Provides PDO connection with prepared statements, secure session management,
 * CSRF token generation & verification, JSON responses, and input validation.
 */

declare(strict_types=1);

// Prevent stray PHP warnings from corrupting JSON endpoints
ini_set('display_errors', '0');
error_reporting(E_ALL);

if (session_status() === PHP_SESSION_NONE) {
    session_set_cookie_params([
        'lifetime' => 86400 * 7,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure'   => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
    ]);
    session_start();
}

function get_db_config(): array {
    return require dirname(__DIR__) . '/config/database.php';
}

function get_pdo(bool $withDatabase = true): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO && $withDatabase) {
        return $pdo;
    }

    $cfg = get_db_config();
    $dsn = sprintf(
        'mysql:host=%s;port=%d;%scharset=%s',
        $cfg['host'],
        (int) $cfg['port'],
        $withDatabase ? 'dbname=' . $cfg['dbname'] . ';' : '',
        $cfg['charset']
    );

    $conn = new PDO($dsn, $cfg['username'], $cfg['password'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);

    if ($withDatabase) {
        $pdo = $conn;
    }
    return $conn;
}

function get_csrf_token(): string {
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return (string) $_SESSION['csrf_token'];
}

function require_csrf(): void {
    $headerToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    $bodyData = read_json_body();
    $token = $headerToken !== '' ? $headerToken : ($bodyData['csrf_token'] ?? ($_POST['csrf_token'] ?? ''));

    if (!is_string($token) || $token === '' || !hash_equals(get_csrf_token(), $token)) {
        json_response(['ok' => false, 'error' => 'Invalid security token. Refresh the page and try again.'], 403);
    }
}

function read_json_body(): array {
    static $parsed = null;
    if ($parsed !== null) {
        return $parsed;
    }
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        $parsed = [];
        return $parsed;
    }
    $decoded = json_decode($raw, true);
    $parsed = is_array($decoded) ? $decoded : [];
    return $parsed;
}

function json_response(array $payload, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function current_user(): ?array {
    if (empty($_SESSION['user_id'])) {
        return null;
    }
    try {
        $stmt = get_pdo()->prepare('SELECT id, name, email, role, created_at FROM users WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => (int) $_SESSION['user_id']]);
        $user = $stmt->fetch();
        return $user ?: null;
    } catch (Throwable $e) {
        return null;
    }
}

function require_auth(): array {
    $user = current_user();
    if (!$user) {
        json_response(['ok' => false, 'error' => 'Please sign in to perform this action.'], 401);
    }
    return $user;
}

function require_admin(): array {
    $user = require_auth();
    if (($user['role'] ?? '') !== 'admin') {
        json_response(['ok' => false, 'error' => 'Administrator privileges required.'], 403);
    }
    return $user;
}

function clean_text(mixed $value, int $maxLength = 500): string {
    if (!is_scalar($value)) {
        return '';
    }
    $trimmed = trim((string) $value);
    $trimmed = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $trimmed) ?? '';
    if (mb_strlen($trimmed, 'UTF-8') > $maxLength) {
        $trimmed = mb_substr($trimmed, 0, $maxLength, 'UTF-8');
    }
    return $trimmed;
}
