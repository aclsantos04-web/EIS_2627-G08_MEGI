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
                o.completed_at,
                EXISTS (
                    SELECT 1
                    FROM payment p
                    WHERE p.order_id = o.order_id
                      AND p.purpose = 'rto_adjustment'
                      AND p.status = 'succeeded'
                ) AS rto_fee_paid
            FROM orders o
            WHERE o.client_id = ?
              AND (
                    o.status IN ('pending_payment', 'initiated', 'in_progress', 'rto_hold')
                 OR (o.status IN ('completed', 'returned')
                     AND o.completed_at >= NOW() - INTERVAL ? DAY)
              )
            ORDER BY o.order_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$clientId, $recentDays]);

        return $stmt->fetchAll();
    }


    // Courier: orders of their unfinished route that are on RTO hold
    public function getCourierHeldOrders(int $courierId): array
    {
        $sql = "
            SELECT o.order_id
            FROM route r
            INNER JOIN route_stop s
                ON s.route_id = r.route_id
            INNER JOIN orders o
                ON o.order_id = s.order_id
            WHERE r.courier_id = ?
              AND r.status IN ('initiated', 'in_progress')
              AND o.status = 'rto_hold'
            ORDER BY o.order_id
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    }
}
