<?php

/*
 * Vehicles API
 *
 * GET  ?action=types                    -> vehicle types and their capacity (public)
 * GET                                   -> courier: own vehicles | staff/admin: all vehicles
 * GET  ?status=pending|approved|disapproved|all   (staff/admin filter, default all)
 * GET  ?action=history&vehicle_id=N     -> decision history (staff/admin)
 * POST multipart/form-data (courier)    -> register a vehicle with its two documents
 *      fields: type_id, license_plate, model, max_weight_kg, max_vol_m3,
 *              insurance_expiry, inspection_expiry
 *      files:  insurance_file, inspection_file
 * POST application/json (staff)         -> approve or disapprove a vehicle
 *      { vehicle_id, decision: approved|disapproved, justification, expected_status }
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/VehicleService.php';

JsonResponse::requireMethod('GET', 'POST');

header('Cache-Control: no-store');

try {

    $service = new VehicleService();
    $action = $_GET['action'] ?? '';


    /* ---------- Vehicle types: no login needed ---------- */

    if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'types') {
        JsonResponse::success($service->getTypes());
    }


    // Everything else needs a logged-in courier, staff member or admin
    $user = AuthSession::requireUser('courier', 'staff', 'admin');


    /* ---------- Reading ---------- */

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {

        // Decision history of one vehicle
        if ($action === 'history') {

            if ($user['role'] === 'courier') {
                JsonResponse::error('Access denied.', 403);
            }

            $vehicleId = filter_var(
                $_GET['vehicle_id'] ?? null,
                FILTER_VALIDATE_INT,
                ['options' => ['min_range' => 1]]
            );

            if ($vehicleId === false) {
                JsonResponse::error('Invalid vehicle ID.', 400);
            }

            JsonResponse::success($service->getHistory($vehicleId));
        }

        if ($action !== '') {
            JsonResponse::error('Invalid action.', 400);
        }

        // Couriers only ever see their own vehicles
        if ($user['role'] === 'courier') {
            JsonResponse::success($service->getCourierVehicles($user));
        }

        JsonResponse::success(
            $service->getAllVehicles($_GET['status'] ?? 'all')
        );
    }


    /* ---------- Courier: register a vehicle ---------- */

    if ($user['role'] === 'courier') {

        $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

        if (!str_contains($contentType, 'multipart/form-data')) {
            JsonResponse::error(
                'Content-Type must be multipart/form-data.', 415
            );
        }

        $vehicle = $service->register($user, $_POST, $_FILES);

        JsonResponse::success($vehicle, 201);
    }


    /* ---------- Staff: approve or disapprove ---------- */

    if ($user['role'] !== 'staff') {
        JsonResponse::error(
            'Only Staff can approve or disapprove vehicles.', 403
        );
    }

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error(
            'Content-Type must be application/json.', 415
        );
    }

    $data = JsonResponse::readBody();

    $vehicleId = filter_var(
        $data['vehicle_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($vehicleId === false) {
        JsonResponse::error('Invalid vehicle ID.', 400);
    }

    foreach (['decision', 'justification', 'expected_status'] as $field) {

        if (!isset($data[$field]) || !is_string($data[$field])) {
            JsonResponse::error(
                'Invalid or missing field: ' . $field, 422
            );
        }
    }

    $result = $service->decide(
        $user,
        $vehicleId,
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
