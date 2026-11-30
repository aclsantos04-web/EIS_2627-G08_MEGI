
<?php

/*
 * Logout API
 * Terminates the authenticated user's session.
 */

require_once __DIR__ . '/_auth.php';

JsonResponse::requireMethod('POST');

header('Cache-Control: no-store');

// Destroy the authenticated session
AuthSession::destroy();

JsonResponse::success([
    'message' => 'Logged out successfully.'
]);
