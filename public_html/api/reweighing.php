<?php

/* API responsável pelo registo do peso real das encomendas (WP4).
 *
 * POST -> regista o peso real e verifica a necessidade de RTO
 *
 * Frontend -> reweighing.php -> ReweighingService.php
 * -> ReweighingDAO.php -> Database.php -> cms
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/ReweighingService.php';

JsonResponse::requireMethod('POST');

header('Cache-Control: no-store');

try {

    // Apenas couriers autenticados podem registar o peso real
    $user = AuthSession::requireUser('courier');
    $courierId = (int) $user['user_id'];


    /* ========================================================
       LER DADOS RECEBIDOS
       ======================================================== */

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error('Content-Type must be application/json.', 415);
    }

    $input = JsonResponse::readBody();


    /* ========================================================
       VALIDAR DADOS
       ======================================================== */

    $orderId = filter_var(
        $input['order_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($orderId === false) {
        JsonResponse::error('Invalid or missing order ID.', 422);
    }

    if (!isset($input['real_weight_kg']) || !is_numeric($input['real_weight_kg'])) {
        JsonResponse::error('Invalid or missing actual weight.', 422);
    }

    $realWeight = (float) $input['real_weight_kg'];


    /* ========================================================
       REGISTAR PESO REAL
       ======================================================== */

    $reweighingService = new ReweighingService();

    $result = $reweighingService->reweigh($courierId, $orderId, $realWeight);

    JsonResponse::success($result);


    /* ========================================================
       TRATAMENTO DE ERROS
       ======================================================== */

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error($e->getMessage(), $e->getCode() ?: 400);
}
