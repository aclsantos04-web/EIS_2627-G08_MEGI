

<?php

/*
 * Tariffs API
 * Provides access to current pricing rates and allows
 * administrators to manage tariff configuration.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/TariffService.php';

JsonResponse::requireMethod('GET', 'PUT');

header('Cache-Control: no-store');

try {

    $service = new TariffService();

    /* ---------- Retrieve pricing rates ---------- */

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {

        $action = $_GET['action'] ?? 'current';

        // Only administrators can view tariff history
        if ($action === 'history') {

            $admin = AuthSession::requireUser('admin');

            JsonResponse::success(
                $service->getHistory($admin)
            );
        }

        if ($action !== 'current') {

            JsonResponse::error(
                'Invalid action.', 400
            );
        }

        // Current pricing rates are publicly available
        $tariff = $service->getCurrent();

        JsonResponse::success([
            'tariff_id' => (int) $tariff['tariff_id'],
            'base_fee' => (float) $tariff['base_fee'],
            'rate_km' => (float) $tariff['rate_km'],
            'rate_kg' => (float) $tariff['rate_kg'],
            'volumetric_factor' =>
                (int) $tariff['volumetric_factor'],
            'valid_from' => $tariff['valid_from']
        ]);
    }


    /* ---------- Update pricing rates ---------- */

    // Only administrators can change tariffs
    $admin = AuthSession::requireUser('admin');

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {

        JsonResponse::error(
            'Content-Type must be application/json.',
            415
        );
    }

    $data = JsonResponse::readBody();

    // Validate the tariff version
    $tariffId = filter_var(
        $data['expected_tariff_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($tariffId === false) {

        JsonResponse::error(
            'Invalid tariff ID.', 422
        );
    }

    // Validate the required pricing fields
    foreach ([
        'base_fee',
        'rate_km',
        'rate_kg'
    ] as $field) {

        if (!isset($data[$field]) ||
            !is_numeric($data[$field])) {

            JsonResponse::error(
                'Invalid or missing field: ' . $field,
                422
            );
        }
    }

    // Update the tariff through the Business Logic Layer
    $tariff = $service->updateTariff(
        $admin,
        (float) $data['base_fee'],
        (float) $data['rate_km'],
        (float) $data['rate_kg'],
        (int) $tariffId
    );

    JsonResponse::success($tariff);

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
