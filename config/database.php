<?php
/**
 * AnatomeX Single Database Configuration File
 * Works out-of-the-box on XAMPP and cPanel shared hosting.
 * Optional local overrides may be placed in config/database.local.php (gitignored).
 */

declare(strict_types=1);

$dbConfig = [
    'host'     => '127.0.0.1',
    'port'     => 3306,
    'dbname'   => 'anatomex',
    'username' => 'root',
    'password' => '',
    'charset'  => 'utf8mb4',
];

$localOverride = __DIR__ . '/database.local.php';
if (is_file($localOverride)) {
    $customConfig = require $localOverride;
    if (is_array($customConfig)) {
        $dbConfig = array_merge($dbConfig, $customConfig);
    }
}

return $dbConfig;
