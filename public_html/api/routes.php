<?php

/*
 * Routes API (couriers)
 *
 * GET                                            -> the courier's active route, or null
 * POST { action: "accept",  order_id }           -> take one paid order (new route, vehicle chosen later)
 * POST { action: "start",   route_id, vehicle_id } -> Initiated -> In Progress
 * POST { action: "cancel",  route_id }           -> orders go back to Available Orders
 * POST multipart/form-data (deliver)            -> one order delivered with its Proof of Delivery
 *      fields: action=deliver, route_id, order_id, pod_type (signature | photo)
 *      file:   pod_file (PNG or JPG)
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/RouteService.php';

JsonResponse::requireMethod('GET', 'POST');

header('Cache-Control: no-store');

// Reads a positive whole number from the request, or stops with an error
function requirePositiveId(array $data, string $field): int
{
    $id = filter_var(
        $data[$field] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($id === false) {
        JsonResponse::error('Invalid or missing field: ' . $field, 400);
    }

    return $id;
}

try {

    $courier = AuthSession::requireUser('courier');
    $service = new RouteService();

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        JsonResponse::success($service->getActiveRoute($courier));
    }

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    // Delivering sends the signature or photo, so it is a file upload
    if (str_contains($contentType, 'multipart/form-data')) {

        if (($_POST['action'] ?? '') !== 'deliver') {
            JsonResponse::error('Invalid action.', 400);
        }

        JsonResponse::success(
            $service->markDelivered(
                $courier,
                requirePositiveId($_POST, 'route_id'),
                requirePositiveId($_POST, 'order_id'),
                (string) ($_POST['pod_type'] ?? ''),
                $_FILES['pod_file'] ?? null
            )
        );
    }

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error('Content-Type must be application/json.', 415);
    }

    $data = JsonResponse::readBody();
    $action = $data['action'] ?? '';

    switch ($action) {

        case 'accept':
            JsonResponse::success(
                $service->createRoute($courier, [requirePositiveId($data, 'order_id')], null),
                201
            );
            break;

        case 'start':
            // vehicle_id is optional when the route already has one (pooled routes)
            $vehicleId = isset($data['vehicle_id']) && $data['vehicle_id'] !== ''
                ? requirePositiveId($data, 'vehicle_id')
                : null;

            JsonResponse::success(
                $service->start($courier, requirePositiveId($data, 'route_id'), $vehicleId)
            );
            break;

        case 'cancel':
            JsonResponse::success(
                $service->cancel($courier, requirePositiveId($data, 'route_id'))
            );
            break;

        default:
            JsonResponse::error('Invalid action.', 400);
    }

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
