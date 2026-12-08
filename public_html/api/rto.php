<?php

/* API responsável pela resolução do Return to Origin (WP4).
 *
 * GET ?order_id=ID -> consulta o estado do RTO e do pagamento
 * POST -> retoma a entrega ou confirma o retorno à origem
 *
 * Frontend -> rto.php -> RtoService.php
 * -> RtoDAO.php -> Database.php -> cms
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/RtoService.php';

JsonResponse::requireMethod('GET', 'POST');

header('Cache-Control: no-store');

try {

    // Apenas couriers autenticados podem resolver o RTO
    $user = AuthSession::requireUser('courier');
    $courierId = (int) $user['user_id'];
    $rtoService = new RtoService();


    /* ========================================================
       CONSULTAR ESTADO DO RTO
       ======================================================== */

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {

        $orderId = filter_var(
            $_GET['order_id'] ?? null,
            FILTER_VALIDATE_INT,
            ['options' => ['min_range' => 1]]
        );

        if ($orderId === false) {
            JsonResponse::error('Invalid or missing order ID.', 422);
        }

        JsonResponse::success($rtoService->getStatus($courierId, $orderId));
    }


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

    $decision = $input['decision'] ?? '';

    if (!is_string($decision) || !in_array($decision, ['resume', 'return'], true)) {
        JsonResponse::error('Invalid RTO decision.', 422);
    }


    /* ========================================================
       RESOLVER RTO
       ======================================================== */

    $result = $rtoService->resolve($courierId, $orderId, $decision);

    JsonResponse::success($result);


    /* ========================================================
       TRATAMENTO DE ERROS
       ======================================================== */

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error($e->getMessage(), $e->getCode() ?: 400);
}
