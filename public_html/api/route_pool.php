<?php

/*
 * Route pooling API (WP2, couriers)
 *
 * GET                                   -> orders that can be pooled + the courier's vehicles
 * POST { order_ids: [..], vehicle_id }  -> create one route with all those orders
 *                                          (refused if they don't fit the vehicle)
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/RoutePoolingService.php';

JsonResponse::requireMethod('GET', 'POST');

header('Cache-Control: no-store');

try {

    $courier = AuthSession::requireUser('courier');
    $service = new RoutePoolingService();

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        JsonResponse::success($service->getBuilderData($courier));
    }

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error('Content-Type must be application/json.', 415);
    }

    $data = JsonResponse::readBody();

    if (!isset($data['order_ids']) || !is_array($data['order_ids'])) {
        JsonResponse::error('order_ids must be a list of order IDs.', 422);
    }

    foreach ($data['order_ids'] as $orderId) {
        if (filter_var($orderId, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) === false) {
            JsonResponse::error('Invalid order ID in order_ids.', 422);
        }
    }

    $vehicleId = filter_var(
        $data['vehicle_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($vehicleId === false) {
        JsonResponse::error('Choose a vehicle.', 422);
    }

    JsonResponse::success(
        $service->buildRoute($courier, $data['order_ids'], $vehicleId),
        201
    );

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
