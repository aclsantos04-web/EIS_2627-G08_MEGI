<?php

/*
 * Admin Dashboard API
 * GET -> returns real-time KPIs and chart series from the database
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/AdminDashboardService.php';

JsonResponse::requireMethod('GET');

header('Cache-Control: no-store');

try {
    AuthSession::requireUser('admin');

    $service = new AdminDashboardService();
    JsonResponse::success($service->getDashboardSummary());

} catch (InvalidArgumentException | DomainException $e) {
    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}