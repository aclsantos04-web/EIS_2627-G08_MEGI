<?php

/*
 * NotificationDAO
 * Read-only queries for the notification bell (top right of every page).
 * Notifications are worked out from the current state of the data, so
 * they always match what the pages show and disappear on their own once
 * the situation is dealt with.
 */

require_once __DIR__ . '/Database.php';

class NotificationDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }


    // Client: their orders that need attention or changed recently.
    // rto_fee_paid = 1 when the extra RTO fee was already paid (WP4).
    public function getClientOrderUpdates(int $clientId, int $recentDays): array
    {
        $sql = "
            SELECT
                o.order_id,
                o.status,
                o.rto_extra_fee,
                COALESCE(o.completed_at, o.rto_expired_at) AS completed_at,
                EXISTS (
                    SELECT 1
                    FROM route_stop s
                    WHERE s.order_id = o.order_id
                ) AS on_route,
                EXISTS (
                    SELECT 1
                    FROM payment p
                    WHERE p.order_id = o.order_id
                      AND p.purpose = 'rto_adjustment'
                      AND p.status = 'succeeded'
                      AND p.amount = o.rto_extra_fee
                ) AS rto_fee_paid
            FROM orders o
            WHERE o.client_id = ?
              AND (
                    o.status IN ('pending_payment', 'initiated', 'in_progress', 'rto_hold')
                 OR (o.status = 'paid'
                     AND o.paid_at >= NOW() - INTERVAL ? DAY)
                 OR (o.status IN ('completed', 'returned')
                     AND o.completed_at >= NOW() - INTERVAL ? DAY)
                 OR (o.status = 'rto_expired'
                     AND o.rto_expired_at >= NOW() - INTERVAL ? DAY)
              )
            ORDER BY o.order_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$clientId, $recentDays, $recentDays, $recentDays]);

        return $stmt->fetchAll();
    }


    // Courier: their orders on RTO hold, on the current route or set aside
    // from a route that already ended (still linked to them — WP4)
    public function getCourierHeldOrders(int $courierId): array
    {
        $sql = "
            SELECT
                o.order_id,
                -- The client already paid the RTO extra fee (or there is none):
                -- the courier can resume the order (WP4)
                (o.rto_extra_fee = 0 OR EXISTS (
                    SELECT 1
                    FROM payment pay
                    WHERE pay.order_id = o.order_id
                      AND pay.purpose = 'rto_adjustment'
                      AND pay.status = 'succeeded'
                      AND pay.amount = o.rto_extra_fee
                )) AS rto_fee_paid
            FROM route r
            INNER JOIN route_stop s
                ON s.route_id = r.route_id
            INNER JOIN orders o
                ON o.order_id = s.order_id
                AND o.attempt = s.attempt_no
            WHERE r.courier_id = ?
              AND o.status = 'rto_hold'
            ORDER BY o.order_id
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        return $stmt->fetchAll();
    }

    // Payments made after their order was cancelled, still to refund.
    // Null client = every client (Admin)
    public function getRefundsDue(?int $clientId): array
    {
        $sql = "
            SELECT p.payment_id, p.order_id, p.amount
            FROM payment p
            INNER JOIN orders o
                ON o.order_id = p.order_id
            WHERE p.status = 'refund_due'
              AND (? IS NULL OR o.client_id = ?)
            ORDER BY p.paid_at DESC, p.payment_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$clientId, $clientId]);

        return $stmt->fetchAll();
    }
}
