<?php

/* API recebe pedidos do frontend para criar encomendas
 *
 * POST -> cria uma nova encomenda
 *
 * client_order.js -> POST api/orders.php
 * -> OrderService.php -> OrderDAO.php -> Database.php -> cms
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/OrderService.php';

// Esta API apenas aceita pedidos POST
JsonResponse::requireMethod('POST');

header('Cache-Control: no-store');

try {

    /*
     * Apenas clientes autenticados podem criar encomendas.
     * O clientId é obtido através da sessão e nunca enviado pelo frontend.
     */
    $user = AuthSession::requireUser('client');
    $clientId = (int) $user['user_id'];


    /* ========================================================
       LER DADOS RECEBIDOS
       ======================================================== */

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error(
            'Content-Type must be application/json.',
            415
        );
    }

    $input = JsonResponse::readBody();


    /* ========================================================
       VALIDAR DADOS BÁSICOS
       ======================================================== */

    $deliveryTypeId = filter_var(
        $input['delivery_type_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($deliveryTypeId === false) {
        JsonResponse::error(
            'Invalid or missing delivery type.',
            422
        );
    }


    /*
     * PROVISÓRIO:
     * tariff_id e price serão posteriormente obtidos/calculados
     * pelo backend através do PricingService.
     */
    $tariffId = filter_var(
        $input['tariff_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($tariffId === false) {
        JsonResponse::error(
            'Invalid or missing tariff.',
            422
        );
    }


    if (
        !isset($input['price']) ||
        !is_numeric($input['price'])
    ) {
        JsonResponse::error(
            'Invalid or missing price.',
            422
        );
    }


    if (
        !isset($input['distance_km']) ||
        !is_numeric($input['distance_km'])
    ) {
        JsonResponse::error(
            'Invalid or missing distance.',
            422
        );
    }


    if (
        !isset($input['origin_lat']) ||
        !is_numeric($input['origin_lat']) ||
        !isset($input['origin_long']) ||
        !is_numeric($input['origin_long']) ||
        !isset($input['dest_lat']) ||
        !is_numeric($input['dest_lat']) ||
        !isset($input['dest_long']) ||
        !is_numeric($input['dest_long'])
    ) {
        JsonResponse::error(
            'Invalid or missing coordinates.',
            422
        );
    }


    $originAddress =
        isset($input['origin_address']) &&
        is_string($input['origin_address'])
            ? $input['origin_address']
            : '';

    $destAddress =
        isset($input['dest_address']) &&
        is_string($input['dest_address'])
            ? $input['dest_address']
            : '';


    $products = $input['products'] ?? [];

    if (!is_array($products)) {
        JsonResponse::error(
            'Invalid products.',
            422
        );
    }


    $notes =
        isset($input['notes']) &&
        is_string($input['notes'])
            ? $input['notes']
            : null;


    /* ========================================================
       CRIAR ENCOMENDA
       ======================================================== */

    $orderService = new OrderService();

    $orderId = $orderService->createOrder(
        $clientId,
        (int) $deliveryTypeId,
        (int) $tariffId,
        $originAddress,
        (float) $input['origin_lat'],
        (float) $input['origin_long'],
        $destAddress,
        (float) $input['dest_lat'],
        (float) $input['dest_long'],
        (float) $input['distance_km'],
        (float) $input['price'],
        $products,
        $notes
    );


    // 201 significa que uma nova encomenda foi criada com sucesso
    JsonResponse::success([
        'order_id' => $orderId,
        'message' => 'Order created successfully.'
    ], 201);


    /* ========================================================
       TRATAMENTO DE ERROS
       ======================================================== */

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
