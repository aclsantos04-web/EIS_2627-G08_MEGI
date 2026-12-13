<?php

/* API responsável pela consulta do pagamento adicional de RTO.
 *
 * GET ?order_id=ID -> consulta o estado do pagamento adicional
 * Apenas o cliente proprietário da encomenda pode utilizar esta API.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/dal/OrderDAO.php';
require_once __DIR__ . '/../../php/dal/PaymentDAO.php';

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

    // Verifica se existe um encargo adicional de RTO
    if ($order['rto_extra_fee'] === null) {
        JsonResponse::success([
            'order_id' => $orderId,
            'payment_status' => 'not_required'
        ]);
    }

    $extraFee = (float) $order['rto_extra_fee'];

    // Consulta os pagamentos através do PaymentDAO existente
    $paymentDAO = new PaymentDAO();
    $payments = $paymentDAO->getByOrderId($orderId);
    $deadlineExpired = $paymentDAO->hasRtoDeadlineExpired($orderId);

    $paymentStatus = $extraFee === 0.0 ? 'not_required' : 'unpaid';
    $pendingPaymentId = null;
    
    foreach ($payments as $payment) {

        if ($payment['purpose'] !== 'rto_adjustment') {
            continue;
        }

        if ((float) $payment['amount'] !== $extraFee) {
            continue;
        }

        if ($payment['status'] === 'succeeded') {
            $paymentStatus = 'succeeded';
            break;
        }

        if ($payment['status'] === 'pending') {
            $paymentStatus = 'pending';

            if ($pendingPaymentId === null && !empty($payment['gateway_reference'])) {
                $pendingPaymentId = (int) $payment['payment_id'];
            }
        }
    }

    JsonResponse::success([
        'order_id' => $orderId,
        'order_status' => $order['status'],
        'payment_status' => $paymentStatus,
        'pending_payment_id' => $paymentStatus === 'pending' ? $pendingPaymentId : null,
        'amount' => $extraFee,
        'rto_payment_deadline' => $order['rto_payment_deadline'],
        'rto_expired_at' => $order['rto_expired_at'],
        'deadline_expired' => $deadlineExpired
    ]);

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error($e->getMessage(), $e->getCode() ?: 400);
}
