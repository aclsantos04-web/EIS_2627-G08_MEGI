<?php

/*
 * Routes API (couriers)
 *
 * GET                                            -> the courier's active route, or null
 * GET ?view=on_hold                              -> the courier's orders on RTO hold from routes that ended
 * POST { action: "accept",  order_id }             -> accept the order dispatch offered (new route, vehicle chosen later)
 * POST { action: "decline", order_id }             -> decline the offer; dispatch offers it to the next courier (WP3)
 * POST { action: "start",   route_id, vehicle_id } -> Initiated -> In Progress
 * POST { action: "reorder", route_id, order_ids }  -> new stop order, before starting
 * POST { action: "cancel",  route_id }             -> orders go back to Available Orders
 *
 * Delivering an order (Proof of Delivery) is done in api/pod.php.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/RouteService.php';
require_once __DIR__ . '/../../php/bll/DispatchService.php';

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
        if (($_GET['view'] ?? '') === 'on_hold') {
            JsonResponse::success($service->getHeldOrders($courier));
        }
        JsonResponse::success($service->getActiveRoute($courier));
    }

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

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

        case 'decline':
            JsonResponse::success(
                (new DispatchService())->decline($courier, requirePositiveId($data, 'order_id'))
            );
            break;

        case 'reorder':
            if (!isset($data['order_ids']) || !is_array($data['order_ids'])) {
                JsonResponse::error('order_ids must be a list of order IDs.', 422);
            }

            JsonResponse::success(
                $service->reorderStops($courier, requirePositiveId($data, 'route_id'), $data['order_ids'])
            );
            break;

        case 'cancel':
                        JsonResponse::success(
                $service->cancel(
                    $courier,
                    requirePositiveId($data, 'route_id'),
                    ($data['return_confirmed'] ?? false) === true
                )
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
