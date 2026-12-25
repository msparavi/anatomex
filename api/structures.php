<?php
/**
 * AnatomeX Anatomical Systems & Structures Read Endpoint
 * Supports catalog bootstrap, single structure lookup by mesh_key, and instant search.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

try {
    $pdo = get_pdo();
} catch (Throwable $e) {
    json_response(['ok' => false, 'error' => 'Database connection unavailable. Run setup.php to initialize MySQL.'], 503);
}

$meshKey = clean_text($_GET['mesh_key'] ?? '', 190);
$query = clean_text($_GET['q'] ?? '', 120);
$systemSlug = clean_text($_GET['system'] ?? '', 40);

try {
    if ($meshKey !== '') {
        $stmt = $pdo->prepare(
            'SELECT st.id, st.mesh_key, st.mesh_name, st.display_name, st.latin_name, st.ta2_id,
                    st.region, st.location_text, st.function_text, st.related_parts,
                    st.source_name, st.source_url, st.review_status, st.updated_at,
                    sy.slug AS system_slug, sy.name AS system_name, sy.color_token
             FROM structures st
             INNER JOIN systems sy ON sy.id = st.system_id
             WHERE st.mesh_key = :mk OR st.mesh_name = :mn
             LIMIT 1'
        );
        $stmt->execute([':mk' => $meshKey, ':mn' => $meshKey]);
        $item = $stmt->fetch();

        json_response([
            'ok'        => true,
            'structure' => $item ?: null,
        ]);
    }

    if ($query !== '') {
        $sql = 'SELECT st.id, st.mesh_key, st.mesh_name, st.display_name, st.latin_name,
                       st.region, st.review_status, sy.slug AS system_slug, sy.name AS system_name
                FROM structures st
                INNER JOIN systems sy ON sy.id = st.system_id
                WHERE (st.display_name LIKE :q1 OR st.latin_name LIKE :q2 OR st.region LIKE :q3)';
        $params = [
            ':q1' => '%' . $query . '%',
            ':q2' => '%' . $query . '%',
            ':q3' => '%' . $query . '%',
        ];
        if ($systemSlug !== '') {
            $sql .= ' AND sy.slug = :sys';
            $params[':sys'] = $systemSlug;
        }
        $sql .= ' ORDER BY CASE WHEN st.display_name LIKE :prefix THEN 0 ELSE 1 END, st.display_name ASC LIMIT 40';
        $params[':prefix'] = $query . '%';

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);

        json_response([
            'ok'      => true,
            'results' => $stmt->fetchAll(),
        ]);
    }

    // Default: return all systems + full lightweight structure catalog for instant client-side & offline caching
    $systems = $pdo->query(
        'SELECT id, slug, name, color_token, layer_order, summary, mesh_count, glb_low_kb, glb_medium_kb, glb_high_kb
         FROM systems
         ORDER BY layer_order ASC, id ASC'
    )->fetchAll();

    $sql = 'SELECT st.id, st.mesh_key, st.mesh_name, st.display_name, st.latin_name, st.ta2_id,
                   st.region, st.location_text, st.function_text, st.related_parts,
                   st.source_name, st.source_url, st.review_status,
                   sy.slug AS system_slug, sy.name AS system_name
            FROM structures st
            INNER JOIN systems sy ON sy.id = st.system_id';
    $params = [];
    if ($systemSlug !== '') {
        $sql .= ' WHERE sy.slug = :sys';
        $params[':sys'] = $systemSlug;
    }
    $sql .= ' ORDER BY st.display_name ASC';

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);

    json_response([
        'ok'         => true,
        'disclaimer' => 'For education only, not medical advice.',
        'systems'    => $systems,
        'structures' => $stmt->fetchAll(),
    ]);
} catch (Throwable $e) {
    json_response(['ok' => false, 'error' => 'Failed to query anatomical catalog. Ensure setup.php has been executed.'], 500);
}
