<?php

/* API recebe pedidos do frontend para gerir encomendas
 *
 * GET -> lista as encomendas do cliente
 * GET ?order_id=ID -> consulta uma encomenda específica
 * POST -> cria uma nova encomenda
 *
 * Frontend -> orders.php -> OrderService.php
 * -> OrderDAO.php -> Database.php -> cms
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/OrderService.php';

// Esta API aceita pedidos GET e POST
JsonResponse::requireMethod('GET', 'POST');

header('Cache-Control: no-store');

try {

    /*
     * Apenas clientes autenticados podem criar e consultar encomendas.
     * O clientId é obtido através da sessão e nunca enviado pelo frontend.
     */
    $user = AuthSession::requireUser('client');
    $clientId = (int) $user['user_id'];
    $orderService = new OrderService();


    /* ========================================================
       CONSULTAR ENCOMENDAS
       ======================================================== */

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {

        // Consulta uma encomenda específica
        if (isset($_GET['order_id'])) {
            $orderId = filter_var(
                $_GET['order_id'],
                FILTER_VALIDATE_INT,
                ['options' => ['min_range' => 1]]
            );

            if ($orderId === false) {
                JsonResponse::error('Invalid order ID.', 422);
            }

            JsonResponse::success($orderService->getOrderDetails($orderId, $clientId));
        }

        // Lista todas as encomendas do cliente
        JsonResponse::success($orderService->getOrders($clientId));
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
       VALIDAR DADOS BÁSICOS
       ======================================================== */

    $deliveryTypeId = filter_var(
        $input['delivery_type_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($deliveryTypeId === false) {
        JsonResponse::error('Invalid or missing delivery type.', 422);
    }


    // ---------- Distância e coordenadas ----------

    foreach (['distance_km', 'origin_lat', 'origin_long', 'dest_lat', 'dest_long'] as $field) {
        if (!isset($input[$field]) || !is_numeric($input[$field])) {
            JsonResponse::error('Invalid or missing field: ' . $field, 422);
        }
    }


    // ---------- Moradas ----------

    $originAddress = isset($input['origin_address']) && is_string($input['origin_address'])
        ? $input['origin_address'] : '';

    $destAddress = isset($input['dest_address']) && is_string($input['dest_address'])
        ? $input['dest_address'] : '';


    // ---------- Produtos ----------

    $products = $input['products'] ?? [];

    if (!is_array($products)) {
        JsonResponse::error('Invalid products.', 422);
    }


    // ---------- Notas ----------

    if (isset($input['notes']) && !is_string($input['notes'])) {
        JsonResponse::error('Invalid notes.', 422);
    }

    $notes = $input['notes'] ?? null;


    /* ========================================================
       CRIAR ENCOMENDA
       ======================================================== */

    /*
     * O preço e a tarifa são calculados pelo OrderService
     * através do PricingService, e não recebidos do frontend.
     */
    $orderId = $orderService->createOrder(
        $clientId,
        (int) $deliveryTypeId,
        $originAddress,
        (float) $input['origin_lat'],
        (float) $input['origin_long'],
        $destAddress,
        (float) $input['dest_lat'],
        (float) $input['dest_long'],
        (float) $input['distance_km'],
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

    JsonResponse::error($e->getMessage(), $e->getCode() ?: 400);
}