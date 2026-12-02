
<?php

/*
 * Users API
 * Lists users and updates their personal details.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/AdminUserService.php';

JsonResponse::requireMethod('GET', 'PUT');

$reviewer = AuthSession::requireUser('admin');

try {

    $service = new AdminUserService();

    // Retrieve all users
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {

        JsonResponse::success(
            $service->getUsers($reviewer)
        );
    }

    // Only accept JSON for update requests
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error(
            'Content-Type must be application/json.',
            415
        );
    }

    $data = JsonResponse::readBody();

    $userId = filter_var(
        $data['user_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($userId === false) {
        JsonResponse::error('Invalid user ID.', 400);
    }

    foreach (['name', 'email'] as $field) {

        if (!isset($data[$field]) ||
            !is_string($data[$field])) {

            JsonResponse::error(
                'Invalid or missing field: ' . $field,
                422
            );
        }
    }

    $result = $service->updateUser(
        $reviewer,
        $userId,
        $data['name'],
        $data['email']
    );

    JsonResponse::success($result);

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
