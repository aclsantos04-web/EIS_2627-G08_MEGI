
<?php

/*
 * Login API
 * Authenticates users and creates a secure PHP session.
 */

require_once __DIR__ . '/_auth.php';

// Only POST requests are accepted
JsonResponse::requireMethod('POST');

header('Cache-Control: no-store');

try {

    // Read login credentials
    $data = JsonResponse::readBody();

    $identifier = $data['identifier'] ?? '';
    $password = $data['password'] ?? '';

    // Validate input types
    if (!is_string($identifier) || !is_string($password)) {
        throw new InvalidArgumentException(
            'Invalid login data.', 422
        );
    }

    // Authenticate through the Business Logic Layer
    $authService = new AuthService();
    $user = $authService->login($identifier, $password);

// Start a secure PHP session
AuthSession::start();

    // Prevent session fixation attacks
    session_regenerate_id(true);

    // Remove previous session data
    $_SESSION = [];

    // Store authenticated user information
    $_SESSION['user_id'] = $user['user_id'];
    $_SESSION['username'] = $user['username'];
    $_SESSION['role'] = $user['role'];

    // Save session data
    session_write_close();

    // Return the authenticated user
    JsonResponse::success($user);

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}


