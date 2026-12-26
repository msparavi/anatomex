<?php
/**
 * AnatomeX Bookmarks Endpoint
 * Authenticated CRUD for saved anatomical structure bookmarks and camera viewpoints.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$user = require_auth();
try {
    $pdo = get_pdo();
} catch (Throwable $e) {
    json_response(['ok' => false, 'error' => 'Some details are not available right now.'], 503);
}

if ($method === 'GET') {
    $stmt = $pdo->prepare(
        'SELECT b.id, b.mesh_key, b.label, b.system_slug, b.camera_json, b.created_at
         FROM bookmarks b
         WHERE b.user_id = :uid
         ORDER BY b.created_at DESC'
    );
    $stmt->execute([':uid' => (int) $user['id']]);
    json_response(['ok' => true, 'bookmarks' => $stmt->fetchAll()]);
}

if ($method === 'POST') {
    require_csrf();
    $body = read_json_body();
    $action = clean_text($body['action'] ?? 'save', 20);

    if ($action === 'delete') {
        $id = (int) ($body['id'] ?? 0);
        $meshKey = clean_text($body['mesh_key'] ?? '', 190);
        if ($id > 0) {
            $del = $pdo->prepare('DELETE FROM bookmarks WHERE id = :id AND user_id = :uid');
            $del->execute([':id' => $id, ':uid' => (int) $user['id']]);
        } elseif ($meshKey !== '') {
            $del = $pdo->prepare('DELETE FROM bookmarks WHERE mesh_key = :mk AND user_id = :uid');
            $del->execute([':mk' => $meshKey, ':uid' => (int) $user['id']]);
        } else {
            json_response(['ok' => false, 'error' => 'Bookmark identifier required.'], 422);
        }
        json_response(['ok' => true]);
    }

    $meshKey = clean_text($body['mesh_key'] ?? '', 190);
    $label = clean_text($body['label'] ?? '', 190);
    $systemSlug = clean_text($body['system_slug'] ?? 'skeleton', 40);
    $cameraJson = isset($body['camera']) && is_array($body['camera'])
        ? json_encode($body['camera'], JSON_UNESCAPED_SLASHES)
        : null;

    if ($meshKey === '' || $label === '') {
        json_response(['ok' => false, 'error' => 'Structure mesh key and label are required.'], 422);
    }

    $stStmt = $pdo->prepare('SELECT id FROM structures WHERE mesh_key = :mk LIMIT 1');
    $stStmt->execute([':mk' => $meshKey]);
    $stRow = $stStmt->fetch();
    $structureId = $stRow ? (int) $stRow['id'] : null;

    $upsert = $pdo->prepare(
        'INSERT INTO bookmarks (user_id, structure_id, mesh_key, label, system_slug, camera_json)
         VALUES (:uid, :sid, :mk, :label, :sys, :cam)
         ON DUPLICATE KEY UPDATE label = VALUES(label), system_slug = VALUES(system_slug), camera_json = VALUES(camera_json)'
    );
    $upsert->execute([
        ':uid'   => (int) $user['id'],
        ':sid'   => $structureId,
        ':mk'    => $meshKey,
        ':label' => $label,
        ':sys'   => $systemSlug,
        ':cam'   => $cameraJson,
    ]);

    $stmt = $pdo->prepare(
        'SELECT id, mesh_key, label, system_slug, camera_json, created_at
         FROM bookmarks WHERE user_id = :uid ORDER BY created_at DESC'
    );
    $stmt->execute([':uid' => (int) $user['id']]);
    json_response(['ok' => true, 'bookmarks' => $stmt->fetchAll()]);
}

json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
