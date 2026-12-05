<?php

/*
 * Alerts API (the logged-in user's notifications)
 *
 * GET                                     -> { alerts: [...], unread: N }
 *                                            (due expiry alerts are created first)
 * POST { action: "read", alert_id }       -> mark one alert as read
 * POST { action: "read_all" }             -> mark all as read
 * POST { action: "remind", document_id }  -> Staff: ask the courier to renew it
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/AlertService.php';

JsonResponse::requireMethod('GET', 'POST');

header('Cache-Control: no-store');

try {

    $user = AuthSession::requireUser('client', 'courier', 'staff', 'admin');
    $service = new AlertService();

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        JsonResponse::success($service->getMyAlerts($user));
    }

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error(
            'Content-Type must be application/json.', 415
        );
    }

    $data = JsonResponse::readBody();
    $action = $data['action'] ?? '';

    if ($action === 'read_all') {
        JsonResponse::success([
            'marked' => $service->markAllRead($user)
        ]);
    }

    // The two remaining actions need an ID
    $idField = $action === 'read' ? 'alert_id' : 'document_id';

    $id = filter_var(
        $data[$idField] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($action === 'read') {

        if ($id === false) {
            JsonResponse::error('Invalid alert ID.', 400);
        }

        $service->markRead($user, $id);
        JsonResponse::success(['alert_id' => $id]);
    }

    if ($action === 'remind') {

        if ($user['role'] !== 'staff') {
            JsonResponse::error('Only Staff can send reminders.', 403);
        }

        if ($id === false) {
            JsonResponse::error('Invalid document ID.', 400);
        }

        JsonResponse::success($service->remindCourier($user, $id), 201);
    }

    JsonResponse::error('Invalid action.', 400);

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
