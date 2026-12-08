<?php

/* API responsável pela consulta do Proof of Delivery pelo cliente.
 *
 * GET ?order_id=ID -> devolve a imagem da assinatura ou fotografia
 * Apenas o cliente proprietário da encomenda pode utilizar esta API.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/dal/OrderDAO.php';
require_once __DIR__ . '/../../php/dal/ProofOfDeliveryDAO.php';

JsonResponse::requireMethod('GET');

header('Cache-Control: no-store');

try {

    // Identifica o cliente autenticado
    $user = AuthSession::requireUser('client');
    $clientId = (int) $user['user_id'];

    // Valida o ID da encomenda
    $orderId = filter_var(
        $_GET['order_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($orderId === false) {
        JsonResponse::error('Invalid order ID.', 422);
    }

    // Verifica se a encomenda pertence ao cliente
    $orderDAO = new OrderDAO();
    $order = $orderDAO->getById($orderId, $clientId);

    if ($order === null) {
        JsonResponse::error('Order not found.', 404);
    }

    // O POD apenas pode ser consultado após a conclusão da entrega
    if ($order['status'] !== 'completed') {
        JsonResponse::error('Proof of delivery is not available yet.', 404);
    }

    // Obtém o registo do POD
    $podDAO = new ProofOfDeliveryDAO();
    $pod = $podDAO->getByOrderId($orderId);

    if ($pod === null) {
        JsonResponse::error('Proof of delivery not found.', 404);
    }

    // Localiza o ficheiro guardado no servidor
    $publicFolder = dirname(__DIR__);
    $podFolder = realpath($publicFolder . '/uploads/pod');
    $filePath = realpath($publicFolder . '/' . $pod['file_path']);

    // Garante que o ficheiro existe e pertence à pasta de POD
    if (
        $podFolder === false ||
        $filePath === false ||
        !str_starts_with($filePath, $podFolder . DIRECTORY_SEPARATOR) ||
        !is_file($filePath) ||
        !is_readable($filePath)
    ) {
        JsonResponse::error('Proof of delivery file not found.', 404);
    }

    // Verifica se o ficheiro corresponde a uma imagem permitida
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($filePath);

    if (!in_array($mime, ['image/png', 'image/jpeg', 'image/webp'], true)) {
        JsonResponse::error('Invalid proof of delivery file.', 415);
    }

    // Devolve a imagem em vez de uma resposta JSON
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($filePath));
    header('X-Content-Type-Options: nosniff');

    readfile($filePath);
    exit;

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error($e->getMessage(), $e->getCode() ?: 400);
}
