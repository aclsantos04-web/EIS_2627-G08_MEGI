<?php

/*
 * Public Stats API (No Login Required)
 * GET -> returns routes completed today, active couriers, and approved vehicles by type
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/PublicStatsService.php';

JsonResponse::requireMethod('GET');

header('Cache-Control: no-store');

try {
    // Public endpoint: intentionally does not call AuthSession::requireUser()
    $service = new PublicStatsService();
    JsonResponse::success($service->getPublicStats());

} catch (InvalidArgumentException | DomainException $e) {
    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}