<?php
/**
 * AnatomeX Personal Study Notes Endpoint
 * Authenticated CRUD for user study notes linked to anatomical structures.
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
    $meshKey = clean_text($_GET['mesh_key'] ?? '', 190);
    if ($meshKey !== '') {
        $stmt = $pdo->prepare(
            'SELECT id, mesh_key, structure_label, title, body, updated_at
             FROM notes WHERE user_id = :uid AND mesh_key = :mk ORDER BY updated_at DESC'
        );
        $stmt->execute([':uid' => (int) $user['id'], ':mk' => $meshKey]);
    } else {
        $stmt = $pdo->prepare(
            'SELECT id, mesh_key, structure_label, title, body, updated_at
             FROM notes WHERE user_id = :uid ORDER BY updated_at DESC'
        );
        $stmt->execute([':uid' => (int) $user['id']]);
    }
    json_response(['ok' => true, 'notes' => $stmt->fetchAll()]);
}

if ($method === 'POST') {
    require_csrf();
    $body = read_json_body();
    $action = clean_text($body['action'] ?? 'save', 20);

    if ($action === 'delete') {
        $id = (int) ($body['id'] ?? 0);
        if ($id <= 0) {
            json_response(['ok' => false, 'error' => 'Valid note ID required.'], 422);
        }
        $del = $pdo->prepare('DELETE FROM notes WHERE id = :id AND user_id = :uid');
        $del->execute([':id' => $id, ':uid' => (int) $user['id']]);
        json_response(['ok' => true]);
    }

    $id = (int) ($body['id'] ?? 0);
    $meshKey = clean_text($body['mesh_key'] ?? '', 190);
    $structureLabel = clean_text($body['structure_label'] ?? '', 190);
    $title = clean_text($body['title'] ?? '', 190);
    $noteBody = clean_text($body['body'] ?? '', 4000);

    if ($meshKey === '' || $structureLabel === '' || $noteBody === '') {
        json_response(['ok' => false, 'error' => 'Structure and note text are required.'], 422);
    }

    $stStmt = $pdo->prepare('SELECT id FROM structures WHERE mesh_key = :mk LIMIT 1');
    $stStmt->execute([':mk' => $meshKey]);
    $stRow = $stStmt->fetch();
    $structureId = $stRow ? (int) $stRow['id'] : null;

    if ($id > 0) {
        $upd = $pdo->prepare(
            'UPDATE notes SET title = :title, body = :body, structure_label = :slabel
             WHERE id = :id AND user_id = :uid'
        );
        $upd->execute([
            ':title'  => $title,
            ':body'   => $noteBody,
            ':slabel' => $structureLabel,
            ':id'     => $id,
            ':uid'    => (int) $user['id'],
        ]);
    } else {
        $ins = $pdo->prepare(
            'INSERT INTO notes (user_id, structure_id, mesh_key, structure_label, title, body)
             VALUES (:uid, :sid, :mk, :slabel, :title, :body)'
        );
        $ins->execute([
            ':uid'    => (int) $user['id'],
            ':sid'    => $structureId,
            ':mk'     => $meshKey,
            ':slabel' => $structureLabel,
            ':title'  => $title,
            ':body'   => $noteBody,
        ]);
    }

    $stmt = $pdo->prepare(
        'SELECT id, mesh_key, structure_label, title, body, updated_at
         FROM notes WHERE user_id = :uid ORDER BY updated_at DESC'
    );
    $stmt->execute([':uid' => (int) $user['id']]);
    json_response(['ok' => true, 'notes' => $stmt->fetchAll()]);
}

json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
