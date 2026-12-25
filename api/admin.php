<?php
/**
 * AnatomeX Admin Structure Management Endpoint
 * Rule 35 & 36: Edit structure names, descriptions, functions, related parts,
 * reliable source attribution, and review status ('verified' | 'needs_review').
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$admin = require_admin();
$pdo = get_pdo();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $q = clean_text($_GET['q'] ?? '', 120);
    $system = clean_text($_GET['system'] ?? '', 40);
    $status = clean_text($_GET['review_status'] ?? '', 20);
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $perPage = 40;
    $offset = ($page - 1) * $perPage;

    $where = [];
    $params = [];

    if ($q !== '') {
        $where[] = '(st.display_name LIKE :q1 OR st.mesh_name LIKE :q2 OR st.latin_name LIKE :q3)';
        $params[':q1'] = '%' . $q . '%';
        $params[':q2'] = '%' . $q . '%';
        $params[':q3'] = '%' . $q . '%';
    }
    if ($system !== '') {
        $where[] = 'sy.slug = :sys';
        $params[':sys'] = $system;
    }
    if (in_array($status, ['verified', 'needs_review'], true)) {
        $where[] = 'st.review_status = :rstat';
        $params[':rstat'] = $status;
    }

    $whereSql = $where ? ('WHERE ' . implode(' AND ', $where)) : '';

    $countStmt = $pdo->prepare(
        "SELECT COUNT(*) FROM structures st INNER JOIN systems sy ON sy.id = st.system_id $whereSql"
    );
    $countStmt->execute($params);
    $total = (int) $countStmt->fetchColumn();

    $listSql = "SELECT st.id, st.mesh_key, st.mesh_name, st.display_name, st.latin_name, st.ta2_id,
                       st.region, st.location_text, st.function_text, st.related_parts,
                       st.source_name, st.source_url, st.review_status, st.updated_at,
                       sy.slug AS system_slug, sy.name AS system_name
                FROM structures st
                INNER JOIN systems sy ON sy.id = st.system_id
                $whereSql
                ORDER BY st.review_status ASC, st.display_name ASC
                LIMIT $perPage OFFSET $offset";
    $stmt = $pdo->prepare($listSql);
    $stmt->execute($params);

    json_response([
        'ok'         => true,
        'total'      => $total,
        'page'       => $page,
        'per_page'   => $perPage,
        'structures' => $stmt->fetchAll(),
    ]);
}

if ($method === 'POST') {
    require_csrf();
    $body = read_json_body();

    $id = (int) ($body['id'] ?? 0);
    $displayName = clean_text($body['display_name'] ?? '', 190);
    $latinName = clean_text($body['latin_name'] ?? '', 190);
    $region = clean_text($body['region'] ?? 'General', 80);
    $locationText = clean_text($body['location_text'] ?? '', 400);
    $functionText = clean_text($body['function_text'] ?? '', 2000);
    $relatedParts = clean_text($body['related_parts'] ?? '', 500);
    $sourceName = clean_text($body['source_name'] ?? '', 255);
    $sourceUrl = clean_text($body['source_url'] ?? '', 300);
    $reviewStatus = clean_text($body['review_status'] ?? 'needs_review', 20);

    if ($id <= 0 || $displayName === '' || $functionText === '') {
        json_response(['ok' => false, 'error' => 'Structure ID, display name, and function summary are required.'], 422);
    }
    if (!in_array($reviewStatus, ['verified', 'needs_review'], true)) {
        $reviewStatus = 'needs_review';
    }
    if ($reviewStatus === 'verified' && $sourceName === '') {
        json_response(['ok' => false, 'error' => 'A reliable source must be recorded before marking an entry as verified.'], 422);
    }

    $upd = $pdo->prepare(
        'UPDATE structures
         SET display_name = :dname,
             latin_name = :lname,
             region = :region,
             location_text = :loc,
             function_text = :func,
             related_parts = :rel,
             source_name = :sname,
             source_url = :surl,
             review_status = :rstat
         WHERE id = :id'
    );
    $upd->execute([
        ':dname'  => $displayName,
        ':lname'  => $latinName,
        ':region' => $region !== '' ? $region : 'General',
        ':loc'    => $locationText,
        ':func'   => $functionText,
        ':rel'    => $relatedParts,
        ':sname'  => $sourceName !== '' ? $sourceName : 'Z-Anatomy / Terminologia Anatomica (TA2)',
        ':surl'   => $sourceUrl,
        ':rstat'  => $reviewStatus,
        ':id'     => $id,
    ]);

    json_response(['ok' => true, 'updated_id' => $id]);
}

json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
