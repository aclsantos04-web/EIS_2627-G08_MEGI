<?php

/*
 * PaymentService
 *
 * Handles initial order payments and RTO adjustment payments.
 * Payment amounts and confirmations are validated server-side.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/PaymentDAO.php';
require_once __DIR__ . '/MockGatewayService.php';
require_once __DIR__ . '/RtoService.php';

class PaymentService
{
    private PDO $db;
    private PaymentDAO $paymentDAO;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->paymentDAO = new PaymentDAO();
    }

    // Initialize a payment for an existing order

    public function startPayment(
        int $clientId,
        int $orderId,
        string $purpose = 'order'
    ): array {

        if (!in_array(
            $purpose,
            ['order', 'rto_adjustment'],
            true
        )) {
            throw new InvalidArgumentException(
                'Invalid payment purpose.',
                422
            );
        }
$gatewayReference = null;
$creationAttempted = false;
        $this->db->beginTransaction();

        try {

            $order = $this->getOwnedOrder(
                $clientId,
                $orderId
            );

            $payments =
                $this->paymentDAO
                ->getByOrderAndPurposeForUpdate(
                    $orderId,
                    $purpose
                );

            // Prevent duplicate successful payments

            foreach ($payments as $payment) {

                if ($payment['status'] === 'succeeded') {

                    $result = $this->buildResult(
                        $payment,
                        $order
                    );

                    $this->db->commit();

                    return $result;
                }
            }

            // Validate order status and payment amount

            $amount = $this->getPayableAmount(
                $order,
                $purpose
            );

            $gateway = new MockGatewayService();

            $pendingPayment = null;

            // Reuse an existing pending payment

            foreach ($payments as $payment) {

                if ($payment['status'] !== 'pending') {
                    continue;
                }

                if (!empty($payment['gateway_reference'])) {

                    $remote = $gateway->getPayment(
                        $payment['gateway_reference']
                    );

                    $result = $this->applyGatewayStatus(
                        $payment,
                        $order,
                        $remote
                    );

                    if ($result['status'] !== 'failed') {

                        $this->db->commit();

                        return $result;
                    }

                } else {

                    $pendingPayment = $payment;
                }
            }

            // Prevent new RTO payments after the payment deadline (WP4)

            if (
                $purpose === 'rto_adjustment' &&
                $this->paymentDAO->hasRtoDeadlineExpired($orderId)
            ) {

                $this->db->commit();

                throw new DomainException(
                    'The RTO payment deadline has expired.',
                    409
                );
            }

            // Create a local payment record if required

            if ($pendingPayment !== null) {

                if ((string) $pendingPayment['amount']
                    !== $amount) {

                    throw new DomainException(
                        'The pending payment amount does not match.',
                        409
                    );
                }

                $paymentId =
                    (int) $pendingPayment['payment_id'];

            } else {

                $paymentId = $this->paymentDAO->create(
                    $orderId,
                    $purpose,
                    $amount
                );
            }

            $description = $purpose === 'order'
                ? 'CMS Order #' . $orderId
                : 'CMS RTO Adjustment #' . $orderId;

            // Initialize the external payment

$creationAttempted = true;

$remote = $gateway->createPayment(
    $amount,
    $description
);

            $gatewayReference = (string) $remote['id'];

            if (!$this->paymentDAO->setGatewayReference(
                $paymentId,
                $gatewayReference
            )) {

                throw new RuntimeException(
                    'Unable to save the payment reference.'
                );
            }

            $payment =
                $this->paymentDAO->getByIdForUpdate(
                    $paymentId
                );

            $result = $this->applyGatewayStatus(
                $payment,
                $order,
                $remote
            );

            $this->db->commit();

            return $result;

        
} catch (Throwable $e) {

    if ($this->db->inTransaction()) {
        $this->db->rollBack();
    }

    // Log external payments that may require reconciliation

    if ($creationAttempted) {

        error_log(
            '[CMS Payment] External payment requires reconciliation.'
            . ' Order ID: ' . $orderId
            . ' Purpose: ' . $purpose
            . ' Gateway reference: '
            . ($gatewayReference ?? 'Unknown')
        );
    }

    throw $e;
}

    }


    // Verify a payment directly with MockGateway

    public function verifyPayment(
        int $clientId,
        int $paymentId
    ): array {

        $payment = $this->paymentDAO->getById(
            $paymentId
        );

        if ($payment === null) {

            throw new DomainException(
                'Payment not found.',
                404
            );
        }

        $this->db->beginTransaction();

        try {

            $order = $this->getOwnedOrder(
                $clientId,
                (int) $payment['order_id']
            );

            $payment =
                $this->paymentDAO->getByIdForUpdate(
                    $paymentId
                );

            if ($payment['status'] !== 'pending') {

                $result = $this->buildResult(
                    $payment,
                    $order
                );

                $this->db->commit();

                return $result;
            }

            if (empty($payment['gateway_reference'])) {

                throw new DomainException(
                    'Payment has not been initialized.',
                    409
                );
            }

            $gateway = new MockGatewayService();

            $remote = $gateway->getPayment(
                $payment['gateway_reference']
            );

            $result = $this->applyGatewayStatus(
                $payment,
                $order,
                $remote
            );

            $this->db->commit();

            return $result;

        } catch (Throwable $e) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $e;
        }
    }


    // Validate order ownership

    private function getOwnedOrder(
        int $clientId,
        int $orderId
    ): array {

        $order = $this->paymentDAO->getOrderForUpdate(
            $orderId
        );

        if (
            $order === null ||
            (int) $order['client_id'] !== $clientId
        ) {

            throw new DomainException(
                'Order not found.',
                404
            );
        }

        return $order;
    }


    // Determine the amount using database values

    private function getPayableAmount(
        array $order,
        string $purpose
    ): string {

        if ($purpose === 'order') {

            if ($order['status'] !== 'pending_payment') {

                throw new DomainException(
                    'This order is not awaiting payment.',
                    409
                );
            }

            $amount = $order['price'];

        } else {

            if ($order['status'] !== 'rto_hold') {

                throw new DomainException(
                    'This order is not awaiting an RTO payment.',
                    409
                );
            }

            $amount = $order['rto_extra_fee'];
        }

        if (!is_numeric($amount) || (float) $amount <= 0) {

            throw new DomainException(
                'Invalid payable amount.',
                422
            );
        }

        return number_format(
            (float) $amount,
            2,
            '.',
            ''
        );
    }


    // Validate and apply the external payment status

    private function applyGatewayStatus(
        array $payment,
        array $order,
        array $remote
    ): array {

        $paymentId = (int) $payment['payment_id'];

        $remoteReference = (string) ($remote['id'] ?? '');

        if (
            $remoteReference !==
            (string) $payment['gateway_reference']
        ) {

            throw new RuntimeException(
                'Payment reference mismatch.'
            );
        }

        $remoteAmount = $remote['amount']['value'] ?? null;
        $remoteCurrency =
            $remote['amount']['currency'] ?? null;

        if (
            !is_numeric($remoteAmount) ||
            number_format(
                (float) $remoteAmount,
                2,
                '.',
                ''
            ) !== (string) $payment['amount'] ||
            $remoteCurrency !== 'EUR'
        ) {

            throw new RuntimeException(
                'Payment amount or currency mismatch.'
            );
        }

        $remoteStatus = strtolower(
            (string) ($remote['status'] ?? '')
        );

        if (
            $remoteStatus === 'paid' &&
            $payment['purpose'] === 'order' &&
            $order['status'] === 'cancelled'
        ) {

            // Paid after the client cancelled the order (a checkout left
            // open): the client's decision stands, so the order stays
            // cancelled and the money is marked "to refund". The client
            // and the Admin both see it (payment history, notifications)

            if (!$this->paymentDAO->markRefundDue($paymentId)) {

                throw new RuntimeException(
                    'Unable to record the payment.'
                );
            }

        } elseif ($remoteStatus === 'paid') {

            // Confirm the payment only once

            if (!$this->paymentDAO->markSucceeded(
                $paymentId
            )) {

                throw new RuntimeException(
                    'Unable to confirm payment.'
                );
            }

            // Initial payment releases the order

            if (
                $payment['purpose'] === 'order' &&
                $order['status'] === 'pending_payment'
            ) {

                if (!$this->paymentDAO->markOrderPaid(
                    (int) $order['order_id']
                )) {

                    throw new RuntimeException(
                        'Unable to update order status.'
                    );
                }

                $order['status'] = 'paid';
            }

            // Extra fee paid (WP4): the order is resumed straight away,
            // back onto the courier's running route or as a reserved
            // offer on his Available Orders (RtoService)

            if ($payment['purpose'] === 'rto_adjustment') {
                (new RtoService())->resumeIfPaid((int) $order['order_id']);
            }

        } elseif (in_array(
            $remoteStatus,
            ['failed', 'canceled', 'cancelled', 'expired'],
            true
        )) {

            $this->paymentDAO->markFailed($paymentId);
        }

        $payment = $this->paymentDAO->getById(
            $paymentId
        );

        
        $checkoutUrl = null;

        // Do not reopen an RTO checkout after its payment deadline (WP4)

        $rtoDeadlineExpired =
            $payment['purpose'] === 'rto_adjustment' &&
            $this->paymentDAO->hasRtoDeadlineExpired(
                (int) $order['order_id']
            );

        if ($payment['status'] === 'pending' && !$rtoDeadlineExpired) {

            $url = $remote['_links']['checkout']['href']
                ?? $payment['checkout_url']
                ?? null;

            if (is_string($url)) {

                $parts = parse_url($url);

                if (
                    ($parts['scheme'] ?? '') === 'https' &&
                    ($parts['host'] ?? '') === 'mockgateway.com'
                ) {

                    $checkoutUrl = $url;

                    $this->paymentDAO->setCheckoutUrl(
                        $paymentId,
                        $checkoutUrl
                    );
                }
            }
        }


        return $this->buildResult(
            $payment,
            $order,
            $checkoutUrl
        );
    }


    // Prepare the payment response for the frontend

    private function buildResult(
        array $payment,
        array $order,
        ?string $checkoutUrl = null
    ): array {

        return [
            'payment_id' => (int) $payment['payment_id'],
            'order_id' => (int) $payment['order_id'],
            'purpose' => $payment['purpose'],
            'amount' => $payment['amount'],
            'currency' => 'EUR',
            'status' => $payment['status'],
            'order_status' => $order['status'],
            'checkout_url' => $checkoutUrl,
            'paid_at' => $payment['paid_at']
        ];
    }
    
    // List outstanding payments for the authenticated client

    public function getPendingPayments(int $clientId): array
    {
        return $this->paymentDAO->getPendingPayments(
            $clientId
        );
    }

    // Cancel an order only when no active
    // or successful payment exists.

    public function cancelOrder(
        int $clientId,
        int $orderId
    ): array {

        $this->db->beginTransaction();

        try {

            $order = $this->getOwnedOrder(
                $clientId,
                $orderId
            );

            if (
                $order['status'] !== 'pending_payment' ||
                $order['paid_at'] !== null
            ) {

                throw new DomainException(
                    'Only unpaid orders can be cancelled.',
                    409
                );
            }

            $payments = $this->paymentDAO
                ->getByOrderAndPurposeForUpdate(
                    $orderId,
                    'order'
                );

            foreach ($payments as $payment) {

                if ($payment['status'] === 'succeeded') {

                    throw new DomainException(
                        'This order has already been paid.',
                        409
                    );
                }

                if ($payment['status'] !== 'pending') {
                    continue;
                }

                // A checkout that never reached MockGateway can't be paid
                if (empty($payment['gateway_reference'])) {
                    $this->paymentDAO->markFailed((int) $payment['payment_id']);
                    continue;
                }

                // A checkout was opened: ask MockGateway how it ended, so the
                // order and its payment never disagree
                try {
                    $remote = (new MockGatewayService())->getPayment(
                        $payment['gateway_reference']
                    );
                } catch (Throwable $gatewayError) {
                    throw new DomainException(
                        'The payment you started could not be checked with MockGateway right now. Please try again in a moment.',
                        503
                    );
                }

                $result = $this->applyGatewayStatus($payment, $order, $remote);

                // Paid in the meantime: the order goes ahead instead
                if ($result['status'] === 'succeeded') {
                    $this->db->commit();

                    throw new DomainException(
                        'This order has just been paid, so it can no longer be cancelled.',
                        409
                    );
                }

                // Still open (the client left the checkout page): the order is
                // cancelled, but the payment stays "pending" and keeps being
                // checked (checkCancelledCheckouts). If the client still pays
                // that checkout, the order stays cancelled and the payment is
                // marked "to refund" (applyGatewayStatus)
            }

            if (!$this->paymentDAO->cancelUnpaidOrder(
                $orderId,
                $clientId
            )) {

                throw new DomainException(
                    'Unable to cancel this order.',
                    409
                );
            }

            $this->db->commit();

            return [
                'order_id' => $orderId,
                'order_status' => 'cancelled'
            ];

        } catch (Throwable $e) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $e;
        }
    }

    // Return the authenticated client's payment history

    public function getPaymentHistory(int $clientId): array
    {
        $this->checkCancelledCheckouts($clientId);

        return $this->paymentDAO->getPaymentHistory(
            $clientId
        );
    }

    // Asks MockGateway about the checkouts still open on the client's
    // cancelled orders, so a late payment is found even if the client
    // never came back from the gateway. Runs when the client opens
    // My Orders (payment list and history). A gateway that can't be
    // reached is skipped: the check runs again next time.

    public function checkCancelledCheckouts(int $clientId): void
    {
        foreach ($this->paymentDAO->getOpenCheckoutsOnCancelledOrders($clientId) as $paymentId) {

            try {
                $payment = $this->paymentDAO->getById($paymentId);

                // Same lock order as verifyPayment: the order, then the payment
                $this->db->beginTransaction();

                $order = $this->getOwnedOrder($clientId, (int) $payment['order_id']);
                $payment = $this->paymentDAO->getByIdForUpdate($paymentId);

                if ($payment['status'] !== 'pending' || $order['status'] !== 'cancelled') {
                    $this->db->commit();
                    continue;
                }

                $remote = (new MockGatewayService())->getPayment(
                    $payment['gateway_reference']
                );

                $this->applyGatewayStatus($payment, $order, $remote);

                $this->db->commit();

            } catch (Throwable $error) {

                if ($this->db->inTransaction()) {
                    $this->db->rollBack();
                }

                error_log('Cancelled checkout check failed: ' . $error->getMessage());
            }
        }
    }

}

