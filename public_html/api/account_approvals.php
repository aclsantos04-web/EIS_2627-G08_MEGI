
<?php

/*
 * Account Approvals API
 * Lists accounts, retrieves decision history
 * and processes approval or rejection requests.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/AccountApprovalService.php';

// Only GET and POST requests are accepted
JsonResponse::requireMethod('GET', 'POST');

// Only active staff and admin users can manage approvals
$reviewer = AuthSession::requireUser('staff', 'admin');

try {

    $service = new AccountApprovalService();

    $method = $_SERVER['REQUEST_METHOD'];

    // Retrieve accounts or decision history
    if ($method === 'GET') {

        if (isset($_GET['user_id'])) {

            $userId = filter_var(
                $_GET['user_id'],
                FILTER_VALIDATE_INT,
                ['options' => ['min_range' => 1]]
            );

            if ($userId === false) {
                JsonResponse::error('Invalid user ID.', 400);
            }

            $history = $service->getHistory(
                $reviewer,
                $userId
            );

            JsonResponse::success($history);
        }

        $accounts = $service->getAccounts($reviewer);

        JsonResponse::success($accounts);
    }

    // Only accept JSON for approval decisions
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error(
            'Content-Type must be application/json.',
            415
        );
    }

    $data = JsonResponse::readBody();

    // Validate the target account
    $userId = filter_var(
        $data['user_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($userId === false) {
        JsonResponse::error('Invalid user ID.', 400);
    }

    // Validate request fields
    foreach ([
        'decision',
        'justification',
        'expected_status'
    ] as $field) {

        if (!isset($data[$field]) ||
            !is_string($data[$field])) {

            JsonResponse::error(
                'Invalid or missing field: ' . $field,
                422
            );
        }
    }

    // Process the decision through the Business Logic Layer
    $result = $service->decide(
        $reviewer,
        $userId,
        $data['decision'],
        $data['justification'],
        $data['expected_status']
    );

    JsonResponse::success($result);

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}

