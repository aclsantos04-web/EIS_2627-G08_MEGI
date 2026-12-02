
<?php

/*
 * Quote API
 * Calculates public delivery estimates using
 * the official CMS pricing model.
 */

require_once __DIR__ . '/_json.php';
require_once __DIR__ . '/../../php/bll/PricingService.php';

JsonResponse::requireMethod('GET');

header('Cache-Control: no-store');

try {

    // Validate the required shipment measurements
    foreach ([
        'distance_km',
        'weight_kg',
        'volume_m3'
    ] as $field) {

        if (!isset($_GET[$field]) ||
            !is_numeric($_GET[$field])) {

            JsonResponse::error(
                'Invalid or missing field: ' . $field,
                422
            );
        }
    }

    $distanceKm = (float) $_GET['distance_km'];
    $weightKg = (float) $_GET['weight_kg'];
    $volumeM3 = (float) $_GET['volume_m3'];

    // Calculate the estimate using the active tariff
    $service = new PricingService();

    $quote = $service->calculatePrice(
        $distanceKm,
        $weightKg,
        $volumeM3
    );

    JsonResponse::success($quote);

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}

