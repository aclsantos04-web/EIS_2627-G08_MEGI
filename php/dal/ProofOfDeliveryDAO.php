<?php

/*
 * ProofOfDeliveryDAO
 * Data Access Layer for Proof of Delivery (e-POD) persistence,
 * active delivery lookup, and completed deliveries history.
 */

require_once __DIR__ . '/Database.php';

class ProofOfDeliveryDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Finds the active order for a courier (either a specific order_id or the next in_progress stop)
    public function findCourierDeliveryContext(int $courierId, ?int $orderId = null): ?array
    {
        $sql = "
            SELECT
                o.order_id,
                o.client_id,
                c.name AS client_name,
                o.origin_address,
                o.dest_address,
                o.declared_weight_kg,
                o.real_weight_kg,
                o.reweighed_at,
                o.status AS order_status,
                r.route_id,
                r.status AS route_status,
                rs.stop_sequence,
                rs.delivered_at,
                v.vehicle_id,
                v.license_plate,
                v.model AS vehicle_model,
                pod.pod_id
            FROM route r
            INNER JOIN route_stop rs
                ON rs.route_id = r.route_id
            INNER JOIN orders o
                ON o.order_id = rs.order_id
            INNER JOIN `user` c
                ON c.user_id = o.client_id
            INNER JOIN vehicle v
                ON v.vehicle_id = r.vehicle_id
            LEFT JOIN proof_of_delivery pod
                ON pod.order_id = o.order_id
            WHERE r.courier_id = ?
              AND r.status = 'in_progress'
              AND o.status = 'in_progress'
              AND o.reweighed_at IS NOT NULL
              AND o.real_weight_kg IS NOT NULL
              AND rs.attempt_no = o.attempt
              AND rs.delivered_at IS NULL
              AND pod.pod_id IS NULL
        ";

        $params = [$courierId];

        if ($orderId !== null) {$sql .= " AND o.order_id = ? ";
            $params[] =$orderId;
        }

        $sql .= "
            ORDER BY
                CASE WHEN o.status = 'in_progress' THEN 0 ELSE 1 END ASC,
                rs.stop_sequence ASC,
                o.order_id ASC
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);
        $row =$stmt->fetch();

        return $row ?: null;
    }

    // Lists all completed orders delivered by a specific courier, newest first
    public function getCompletedByCourier(int $courierId): array
    {
        $sql = "
            SELECT
                o.order_id,
                o.origin_address,
                o.dest_address,
                o.declared_weight_kg,
                o.real_weight_kg,
                DATE_FORMAT(
                    COALESCE(rs.delivered_at, o.completed_at, pod.submitted_at, o.created_at),
                    '%Y-%m-%d'
                ) AS delivered_date,
                COALESCE(rs.delivered_at, o.completed_at, pod.submitted_at, o.created_at) AS delivered_at,
                v.license_plate,
                v.model AS vehicle_model,
                COALESCE(
                    (SELECT SUM(ol.quantity) FROM order_line ol WHERE ol.order_id = o.order_id),
                    1
                ) AS package_count,
                pod.pod_id,
                pod.pod_type,
                pod.file_path
            FROM route r
            INNER JOIN route_stop rs
                ON rs.route_id = r.route_id
            INNER JOIN orders o
                ON o.order_id = rs.order_id
            INNER JOIN vehicle v
                ON v.vehicle_id = r.vehicle_id
            LEFT JOIN proof_of_delivery pod
                ON pod.order_id = o.order_id
            WHERE r.courier_id = ?
              AND o.status = 'completed'
              AND (rs.delivered_at IS NOT NULL OR rs.attempt_no = o.attempt)
            ORDER BY delivered_at DESC, o.order_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        return $stmt->fetchAll();
    }

    // Locks the order and route stop inside a transaction before saving POD
    public function lockOrderForPod(int $courierId, int$orderId): ?array
    {
        $sql = "
            SELECT
                o.order_id,
                o.status AS order_status,
                o.real_weight_kg,
                o.reweighed_at,
                r.route_id,
                r.status AS route_status,
                rs.delivered_at,
                pod.pod_id
            FROM route r
            INNER JOIN route_stop rs
                ON rs.route_id = r.route_id
            INNER JOIN orders o
                ON o.order_id = rs.order_id
            LEFT JOIN proof_of_delivery pod
                ON pod.order_id = o.order_id
            WHERE r.courier_id = ?
              AND o.order_id = ?
              AND rs.attempt_no = o.attempt
              AND r.status IN ('initiated', 'in_progress')
            FOR UPDATE
        ";

        $stmt =$this->db->prepare($sql);$stmt->execute([$courierId,$orderId]);
        $row =$stmt->fetch();

        return $row ?: null;
    }

    // Gets all product lines for an order
    public function getOrderProducts(int $orderId): array
    {
        $sql = "
            SELECT
                p.product_id,
                p.name,
                ol.quantity
            FROM order_line ol
            INNER JOIN product p
                ON ol.product_id = p.product_id
            WHERE ol.order_id = ?
            ORDER BY p.name ASC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->fetchAll();
    }

    // Inserts the POD record into proof_of_delivery
    public function create(
        int $orderId,
        int $routeId,
        string $podType,
        string $filePath
    ): int {
        $sql = "
            INSERT INTO proof_of_delivery (
                order_id,
                route_id,
                pod_type,
                file_path
            )
            VALUES (?, ?, ?, ?)
        ";

        $stmt =$this->db->prepare($sql);$stmt->execute([$orderId,$routeId, $podType,$filePath]);

        return (int) $this->db->lastInsertId();
    }

    // Marks the order as completed
    public function markOrderCompleted(int $orderId): bool
    {
        $sql = "
            UPDATE orders
            SET status = 'completed',
                completed_at = CURRENT_TIMESTAMP
            WHERE order_id = ?
              AND status = 'in_progress'
              AND reweighed_at IS NOT NULL
              AND real_weight_kg IS NOT NULL
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->rowCount() === 1;
    }

    // Marks the stop as delivered (also serves as courier's last drop-off location in WP3)
    public function markRouteStopDelivered(int $routeId, int$orderId): bool
    {
        $sql = "
            UPDATE route_stop
            SET delivered_at = CURRENT_TIMESTAMP
            WHERE route_id = ?
              AND order_id = ?
              AND delivered_at IS NULL
        ";

        $stmt =$this->db->prepare($sql);$stmt->execute([$routeId,$orderId]);

        return $stmt->rowCount() === 1;
    }

    // Counts how many stops in the route are still undelivered
    // Orders on RTO hold remain pending, while returned orders are resolved (WP4).
    public function countRemainingStops(int $routeId): int
    {
        $sql = "
            SELECT COUNT(*)
            FROM route_stop rs
            INNER JOIN orders o
                ON rs.order_id = o.order_id
            WHERE rs.route_id = ?
              AND rs.attempt_no = o.attempt
              AND rs.delivered_at IS NULL
              AND o.status IN ('initiated', 'in_progress', 'rto_hold')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return (int) $stmt->fetchColumn();
    }

    // Marks the entire route as completed when all stops have been delivered
    public function markRouteCompleted(int $routeId): bool
    {
        $sql = "
            UPDATE route
            SET status = 'completed',
                completed_at = CURRENT_TIMESTAMP
            WHERE route_id = ?
              AND status IN ('initiated', 'in_progress')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return $stmt->rowCount() === 1;
    }

    // Reads a single POD by order_id
    public function getByOrderId(int $orderId): ?array
    {
        $sql = "
            SELECT
                pod_id,
                order_id,
                route_id,
                pod_type,
                file_path,
                submitted_at
            FROM proof_of_delivery
            WHERE order_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);
        $row =$stmt->fetch();

        return $row ?: null;
    }
}