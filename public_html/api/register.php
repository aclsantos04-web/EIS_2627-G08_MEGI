
<?php

/*
 * Register API
 * Receives registration requests and returns JSON responses.
 */

require_once __DIR__ . '/_json.php';
require_once __DIR__ . '/../../php/bll/AuthService.php';

// Only POST requests are accepted
JsonResponse::requireMethod('POST');

try {
    // Read registration data
    $data = JsonResponse::readBody();

    // Validate the request structure
    if (array_is_list($data)) {
        throw new InvalidArgumentException(
            'Invalid request data.', 400
        );
    }

    // Register the user through the Business Logic Layer
    $authService = new AuthService();
    $user = $authService->register($data);

    // Account successfully created
    JsonResponse::success($user, 201);

} catch (InvalidArgumentException | DomainException $e) {

    // Validation and business rule errors
    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
