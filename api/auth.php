<?php
/**
 * AnatomeX Authentication Endpoint
 * Actions: GET (session & CSRF status), POST action=register | login | logout
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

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
    json_response(['ok' => false, 'error' => 'Database is not initialized. Open setup.php first.'], 503);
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

    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '') {
        json_response(['ok' => false, 'error' => 'Enter both a valid email and password.'], 422);
    }

    $stmt = $pdo->prepare('SELECT id, password_hash FROM users WHERE email = :email LIMIT 1');
    $stmt->execute([':email' => $email]);
    $row = $stmt->fetch();

    if (!$row || !password_verify($password, (string) $row['password_hash'])) {
        json_response(['ok' => false, 'error' => 'Incorrect email or password.'], 401);
    }

    session_regenerate_id(true);
    $_SESSION['user_id'] = (int) $row['id'];

    json_response([
        'ok'         => true,
        'csrf_token' => get_csrf_token(),
        'user'       => current_user(),
    ]);
}

json_response(['ok' => false, 'error' => 'Unknown authentication action.'], 400);
