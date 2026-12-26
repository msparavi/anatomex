<?php
/**
 * AnatomeX Quiz Attempts Endpoint
 * Section B Rules 8 & 9:
 * - Requires authenticated login (require_auth()) to save quiz results.
 * - Never exposes raw database errors to visitors.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    $pdo = get_pdo();
} catch (Throwable $e) {
    json_response(['ok' => false, 'error' => 'Some details are not available right now.'], 503);
}

if ($method === 'GET') {
    $user = current_user();
    if (!$user) {
        json_response(['ok' => true, 'attempts' => []]);
    }
    $stmt = $pdo->prepare(
        'SELECT id, system_filter, total_questions, correct_answers, score_percent, duration_seconds, mistakes_json, created_at
         FROM quiz_attempts
         WHERE user_id = :uid
         ORDER BY created_at DESC
         LIMIT 25'
    );
    $stmt->execute([':uid' => (int) $user['id']]);
    json_response(['ok' => true, 'attempts' => $stmt->fetchAll()]);
}

if ($method === 'POST') {
    require_csrf();
    // Section B Rule 8: Require login to save quiz results
    $user = require_auth();
    $body = read_json_body();

    $systemFilter = clean_text($body['system_filter'] ?? 'all', 60);
    $totalQuestions = max(1, min(100, (int) ($body['total_questions'] ?? 10)));
    $correctAnswers = max(0, min($totalQuestions, (int) ($body['correct_answers'] ?? 0)));
    $durationSeconds = max(0, min(86400, (int) ($body['duration_seconds'] ?? 0)));
    $scorePercent = round(($correctAnswers / $totalQuestions) * 100, 2);

    $mistakes = [];
    if (isset($body['mistakes']) && is_array($body['mistakes'])) {
        foreach (array_slice($body['mistakes'], 0, 50) as $m) {
            if (is_array($m)) {
                $mistakes[] = [
                    'target_key'   => clean_text($m['target_key'] ?? '', 190),
                    'target_name'  => clean_text($m['target_name'] ?? '', 190),
                    'clicked_name' => clean_text($m['clicked_name'] ?? 'Skipped', 190),
                ];
            }
        }
    }

    try {
        $stmt = $pdo->prepare(
            'INSERT INTO quiz_attempts (user_id, system_filter, total_questions, correct_answers, score_percent, duration_seconds, mistakes_json)
             VALUES (:uid, :sys, :total, :correct, :score, :dur, :mistakes)'
        );
        $stmt->execute([
            ':uid'      => (int) $user['id'],
            ':sys'      => $systemFilter,
            ':total'    => $totalQuestions,
            ':correct'  => $correctAnswers,
            ':score'    => $scorePercent,
            ':dur'      => $durationSeconds,
            ':mistakes' => json_encode($mistakes, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ]);
    } catch (Throwable $e) {
        json_response(['ok' => false, 'error' => 'Some details are not available right now.'], 500);
    }

    json_response([
        'ok'         => true,
        'attempt_id' => (int) $pdo->lastInsertId(),
        'score'      => $scorePercent,
    ], 201);
}

json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
