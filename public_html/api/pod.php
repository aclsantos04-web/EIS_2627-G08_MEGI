<?php

/*
 * Proof of Delivery (POD) API
 *
 * GET  ?order_id=N (optional) -> returns the courier's active in_progress order for POD
 * GET  ?action=completed      -> returns all completed orders delivered by the courier
 * POST multipart/form-data    -> submits signature or photo and completes the order
 *      fields: order_id, pod_type ('signature'|'photo')
 *      files:  proof_file
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/ProofOfDeliveryService.php';

JsonResponse::requireMethod('GET', 'POST');

header('Cache-Control: no-store');

try {
    // Only authenticated couriers can access POD endpoints
    $user = AuthSession::requireUser('courier');
    $service = new ProofOfDeliveryService();

    /* ---------- GET: Load active delivery or completed orders ---------- */
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $action = $_GET['action'] ?? '';

        if ($action === 'completed') {
            JsonResponse::success(
                $service->getCompletedDeliveries($user)
            );
        }

        if ($action !== '' && $action !== 'active') {
            JsonResponse::error('Invalid action.', 400);
        }

        $orderId = null;

        if (isset($_GET['order_id']) && $_GET['order_id'] !== '') {
            $validated = filter_var(
                $_GET['order_id'],
                FILTER_VALIDATE_INT,
                ['options' => ['min_range' => 1]]
            );

            if ($validated === false) {
                JsonResponse::error('Invalid order ID.', 400);
            }

            $orderId = $validated;
        }

        JsonResponse::success(
            $service->getActiveDeliveryForPod($user, $orderId)
        );
    }

    /* ---------- POST: Submit signature or photo ---------- */
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
    if (!str_contains($contentType, 'multipart/form-data')) {
        JsonResponse::error(
            'Content-Type must be multipart/form-data.', 415
        );
    }

    $orderId = filter_var(
        $_POST['order_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($orderId === false) {
        JsonResponse::error('Invalid or missing order_id.', 400);
    }

    $podType = $_POST['pod_type'] ?? '';
    if (!is_string($podType) || $podType === '') {
        JsonResponse::error('Invalid or missing pod_type.', 422);
    }

    $result = $service->submitPod(
        $user,
        $orderId,
        $podType,
        $_FILES['proof_file'] ?? null
    );

    JsonResponse::success($result, 201);

} catch (InvalidArgumentException | DomainException $e) {
    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}