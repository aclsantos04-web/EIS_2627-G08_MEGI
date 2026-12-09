<?php

/*
 * Payments API
 *
 * Allows authenticated clients to initialize
 * and verify order and RTO payments.
 */

require_once __DIR__ . '/_json.php';
require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/PaymentService.php';

JsonResponse::requireMethod('POST');

header('Cache-Control: no-store');

// Only authenticated clients can perform payments

$user = AuthSession::requireUser('client');

$clientId = (int) $user['user_id'];

$body = JsonResponse::readBody();

$action = $body['action'] ?? '';

try {

    $service = new PaymentService();

    switch ($action) {

        // Initialize an order or RTO payment

        // List outstanding payments

        case 'list':

            $result = $service->getPendingPayments(
                $clientId
            );

            JsonResponse::success($result);

            break;
        
        // Retrieve payment history

        case 'history':

            JsonResponse::success(
                $service->getPaymentHistory($clientId)
            );

            break;



        case 'cancel_order':

            $orderId = filter_var(
                $body['order_id'] ?? null,
                FILTER_VALIDATE_INT
            );

            if ($orderId === false || $orderId <= 0) {

                JsonResponse::error(
                    'Invalid order ID.',
                    422
                );
            }

            JsonResponse::success(
                $service->cancelOrder(
                    $clientId,
                    $orderId
                )
            );

            break;




        case 'start':

            $orderId = filter_var(
                $body['order_id'] ?? null,
                FILTER_VALIDATE_INT
            );

            if ($orderId === false || $orderId <= 0) {

                JsonResponse::error(
                    'Invalid order ID.',
                    422
                );
            }

            $purpose = $body['purpose'] ?? 'order';

            if (!in_array(
                $purpose,
                ['order', 'rto_adjustment'],
                true
            )) {

                JsonResponse::error(
                    'Invalid payment purpose.',
                    422
                );
            }

            $result = $service->startPayment(
                $clientId,
                $orderId,
                $purpose
            );

            JsonResponse::success($result);

            break;


        // Verify payment status directly with MockGateway

        case 'verify':

            $paymentId = filter_var(
                $body['payment_id'] ?? null,
                FILTER_VALIDATE_INT
            );

            if ($paymentId === false || $paymentId <= 0) {

                JsonResponse::error(
                    'Invalid payment ID.',
                    422
                );
            }

            $result = $service->verifyPayment(
                $clientId,
                $paymentId
            );

            JsonResponse::success($result);

            break;


        // Reject unsupported actions

        default:

            JsonResponse::error(
                'Invalid payment action.',
                400
            );
    }

} catch (InvalidArgumentException | DomainException $e) {

    $status = (int) $e->getCode();

    if ($status < 400 || $status > 499) {
        $status = 400;
    }

    JsonResponse::error(
        $e->getMessage(),
        $status
    );
}

