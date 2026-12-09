<?php

/*
 * PaymentDAO
 *
 * Handles database operations related to initial
 * order payments and RTO adjustment payments.
 */

require_once __DIR__ . '/Database.php';

class PaymentDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Find a payment by its internal ID

    public function getById(int $paymentId): ?array
    {
        $sql = "SELECT *
                FROM payment
                WHERE payment_id = ?";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$paymentId]);

        return $stmt->fetch() ?: null;
    }

    // Find and lock a payment during a transaction

    public function getByIdForUpdate(int $paymentId): ?array
    {
        $sql = "SELECT *
                FROM payment
                WHERE payment_id = ?
                FOR UPDATE";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$paymentId]);

        return $stmt->fetch() ?: null;
    }

    // Retrieve all payments associated with an order

    public function getByOrderId(int $orderId): array
    {
        $sql = "SELECT *
                FROM payment
                WHERE order_id = ?
                ORDER BY payment_id DESC";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->fetchAll();
    }

    // Retrieve payment attempts for a specific purpose

    public function getByOrderAndPurposeForUpdate(
        int $orderId,
        string $purpose
    ): array {

        $sql = "SELECT *
                FROM payment
                WHERE order_id = ?
                  AND purpose = ?
                ORDER BY payment_id DESC
                FOR UPDATE";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $orderId,
            $purpose
        ]);

        return $stmt->fetchAll();
    }

    // Create a new pending payment

    public function create(
        int $orderId,
        string $purpose,
        string $amount
    ): int {

        $sql = "INSERT INTO payment (
                    order_id,
                    purpose,
                    amount,
                    status
                )
                VALUES (?, ?, ?, 'pending')";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $orderId,
            $purpose,
            $amount
        ]);

        return (int) $this->db->lastInsertId();
    }

    // Associate the payment with the external gateway

    public function setGatewayReference(
        int $paymentId,
        string $gatewayReference
    ): bool {

        $sql = "UPDATE payment
                SET gateway_reference = ?
                WHERE payment_id = ?
                  AND status = 'pending'
                  AND gateway_reference IS NULL";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $gatewayReference,
            $paymentId
        ]);

        return $stmt->rowCount() === 1;
    }

    // Confirm a successfully verified payment

    public function markSucceeded(int $paymentId): bool
    {
        $sql = "UPDATE payment
                SET status = 'succeeded',
                    paid_at = CURRENT_TIMESTAMP
                WHERE payment_id = ?
                  AND status = 'pending'
                  AND gateway_reference IS NOT NULL";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$paymentId]);

        return $stmt->rowCount() === 1;
    }

    // Mark an unsuccessful payment attempt

    public function markFailed(int $paymentId): bool
    {
        $sql = "UPDATE payment
                SET status = 'failed'
                WHERE payment_id = ?
                  AND status = 'pending'";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$paymentId]);

        return $stmt->rowCount() === 1;
    }
    // Retrieve and lock the order during payment processing

    public function getOrderForUpdate(int $orderId): ?array
    {
        $sql = "SELECT *
                FROM orders
                WHERE order_id = ?
                FOR UPDATE";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->fetch() ?: null;
    }

    // Release an order after successful initial payment

    public function markOrderPaid(int $orderId): bool
    {
        $sql = "UPDATE orders
                SET status = 'paid',
                    paid_at = CURRENT_TIMESTAMP
                WHERE order_id = ?
                  AND status = 'pending_payment'";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->rowCount() === 1;
    }

    // Check whether the RTO payment deadline has expired (WP4)

    public function hasRtoDeadlineExpired(int $orderId): bool
    {
        $sql = "SELECT COUNT(*)
                FROM orders
                WHERE order_id = ?
                  AND rto_payment_deadline <= CURRENT_TIMESTAMP";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return (int) $stmt->fetchColumn() > 0;
    }    
    
    // Retrieve orders awaiting payment for this client

    public function getPendingPayments(int $clientId): array
    {
        $sql = "SELECT
                    o.order_id,
                    o.origin_address,
                    o.dest_address,
                    o.status,
                    o.rto_payment_deadline,
                    CASE
                        WHEN o.rto_payment_deadline <= CURRENT_TIMESTAMP
                        THEN 1
                        ELSE 0
                    END AS deadline_expired,
                    CASE
                        WHEN o.status = 'rto_hold'
                        THEN 'rto_adjustment'
                        ELSE 'order'
                    END AS purpose,
                    CASE
                        WHEN o.status = 'rto_hold'
                        THEN o.rto_extra_fee
                        ELSE o.price
                    END AS amount,
                    (
                        SELECT MAX(p.payment_id)
                        FROM payment p
                        WHERE p.order_id = o.order_id
                          AND p.status = 'pending'
                          AND p.purpose = CASE
                              WHEN o.status = 'rto_hold'
                              THEN 'rto_adjustment'
                              ELSE 'order'
                          END
                    ) AS pending_payment_id
                FROM orders o
                WHERE o.client_id = ?
                  AND (
                      o.status = 'pending_payment'
                      OR (
                          o.status = 'rto_hold'
                          AND o.rto_extra_fee > 0
                          AND (
                              o.rto_payment_deadline IS NULL
                              OR o.rto_payment_deadline > CURRENT_TIMESTAMP
                              OR EXISTS (
                                  SELECT 1
                                  FROM payment pending
                                  WHERE pending.order_id = o.order_id
                                    AND pending.purpose = 'rto_adjustment'
                                    AND pending.status = 'pending'
                              )
                          )
                      )
                  )
                  AND NOT EXISTS (
                      SELECT 1
                      FROM payment p
                      WHERE p.order_id = o.order_id
                        AND p.status = 'succeeded'
                        AND p.purpose = CASE
                            WHEN o.status = 'rto_hold'
                            THEN 'rto_adjustment'
                            ELSE 'order'
                        END
                  )
                ORDER BY o.order_id DESC";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$clientId]);

        return $stmt->fetchAll();
    }

    // Store the hosted checkout URL

    public function setCheckoutUrl(
        int $paymentId,
        string $checkoutUrl
    ): void {

        $sql = "UPDATE payment
                SET checkout_url = ?
                WHERE payment_id = ?
                  AND status = 'pending'";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $checkoutUrl,
            $paymentId
        ]);
    }

    // Cancel an unpaid order without deleting its history.

    public function cancelUnpaidOrder(
        int $orderId,
        int $clientId
    ): bool {

        $sql = "UPDATE orders
                SET status = 'cancelled'
                WHERE order_id = ?
                  AND client_id = ?
                  AND status = 'pending_payment'
                  AND paid_at IS NULL";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId, $clientId]);

        return $stmt->rowCount() === 1;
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

                if ($payment['status'] === 'pending') {

                    throw new DomainException(
                        'A payment is still pending. Check its status before cancelling the order.',
                        409
                    );
                }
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

}

