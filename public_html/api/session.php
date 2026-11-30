
<?php

/*
 * Session API
 * Returns the currently authenticated user.
 */

require_once __DIR__ . '/_auth.php';

JsonResponse::requireMethod('GET');

// Validate the current authenticated session
$user = AuthSession::requireUser();

session_write_close();

// Return the authenticated user
JsonResponse::success($user);
