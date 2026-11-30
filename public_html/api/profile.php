
<?php

/*
 * Profile API
 * Allows authenticated users to update their own profile.
 */

require_once __DIR__ . '/_auth.php';

// Only PUT requests are accepted
JsonResponse::requireMethod('PUT');

// Only accept JSON requests
$contentType = $_SERVER['CONTENT_TYPE'] ?? '';

if (!str_contains($contentType, 'application/json')) {
    JsonResponse::error('Content-Type must be application/json.', 415);
}

// Require an authenticated and active account
$user = AuthSession::requireUser();

try {

    $data = JsonResponse::readBody();

    if (array_is_list($data)) {
        throw new InvalidArgumentException(
            'Invalid request data.', 400
        );
    }

    $authService = new AuthService();

    // Use the authenticated user's ID, never an ID
    // provided by the browser.
    $updatedUser = $authService->updateProfile(
        $user['user_id'],
        $data
    );

    session_write_close();

    JsonResponse::success($updatedUser);

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}

