<?php

/*
 * RouteDAO
 * Handles database operations related to routes, their stops
 * (route_stop) and the status of the orders on a route.
 */

require_once __DIR__ . '/Database.php';

class RouteDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }


    /* ---------- Reading routes ---------- */

    // The courier's route that has not finished yet (at most one)
    public function getActiveByCourier(int $courierId): ?array
    {
        $sql = "
            SELECT
                r.route_id,
                r.courier_id,
                r.vehicle_id,
                r.status,
                r.accepted_at,
                r.started_at,
                r.completed_at,
                v.license_plate,
                v.model,
                vt.type_name
            FROM route r
            LEFT JOIN vehicle v
                ON r.vehicle_id = v.vehicle_id
            LEFT JOIN vehicle_type vt
                ON v.type_id = vt.type_id
            WHERE r.courier_id = ?
              AND r.status IN ('initiated', 'in_progress')
            ORDER BY r.accepted_at DESC
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        $route = $stmt->fetch();

        return $route ?: null;
    }


    // Locks a route while it is being changed (use inside a transaction)
    public function getByIdForUpdate(int $routeId): ?array
    {
        $sql = "
            SELECT *
            FROM route
            WHERE route_id = ?
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        $route = $stmt->fetch();

        return $route ?: null;
    }


    // Checks whether the courier already has a route that has not finished
    public function courierHasActiveRoute(int $courierId): bool
    {
        $sql = "
            SELECT 1
            FROM route
            WHERE courier_id = ?
              AND status IN ('initiated', 'in_progress')
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        return $stmt->fetchColumn() !== false;
    }

    // Where the courier's last delivery was (the destination of the most
    // recently delivered stop): the courier's position for WP3, and the
    // start of a new route. Null if they never delivered.
    public function getLastDropOff(int $courierId): ?array
    {
        $sql = "
            SELECT o.dest_lat, o.dest_long
            FROM route_stop s
            INNER JOIN route r
                ON r.route_id = s.route_id
            INNER JOIN orders o
                ON o.order_id = s.order_id
            WHERE r.courier_id = ?
              AND s.delivered_at IS NOT NULL
            ORDER BY s.delivered_at DESC
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);
        $row = $stmt->fetch();

        return $row === false ? null : [(float) $row['dest_lat'], (float) $row['dest_long']];
    }


    // The stops of a route in delivery order, with each order's details.
    // weight_kg = the real weight if the parcel was re-weighed (WP4),
    // otherwise the weight declared by the client.
    public function getStops(int $routeId): array
    {
        $sql = "
            SELECT
                s.stop_sequence,
                s.attempt_no,
                s.delivered_at,
                o.order_id,
                o.status AS order_status,
                o.origin_address,
                o.origin_lat,
                o.origin_long,
                o.dest_address,
                o.dest_lat,
                o.dest_long,
                o.distance_km,
                COALESCE(o.real_weight_kg, o.declared_weight_kg) AS weight_kg,
                o.declared_weight_kg,
                o.real_weight_kg,
                o.reweighed_at,
                o.pickup_required,
                o.rto_extra_fee,
                o.rto_reason,
                o.rto_payment_deadline,
                -- The client already paid the RTO extra fee (or there is none):
                -- the courier can resume the order (WP4)
                (o.rto_extra_fee = 0 OR EXISTS (
                    SELECT 1
                    FROM payment pay
                    WHERE pay.order_id = o.order_id
                      AND pay.purpose = 'rto_adjustment'
                      AND pay.status = 'succeeded'
                      AND pay.amount = o.rto_extra_fee
                )) AS rto_fee_paid,
                o.declared_volume_m3 AS volume_m3,
                o.notes,
                dt.name AS delivery_type,
                c.name AS client_name,
                (
                    SELECT GROUP_CONCAT(
                        CONCAT(p.name, ' × ', ol.quantity)
                        ORDER BY p.name
                        SEPARATOR '||'
                    )
                    FROM order_line ol
                    INNER JOIN product p
                        ON ol.product_id = p.product_id
                    WHERE ol.order_id = o.order_id
                ) AS products
            FROM route_stop s
            INNER JOIN orders o
                ON s.order_id = o.order_id
            INNER JOIN delivery_type dt
                ON o.dtype_id = dt.dtype_id
            INNER JOIN `user` c
                ON o.client_id = c.user_id
            WHERE s.route_id = ?
              AND o.status <> 'rto_expired'
            ORDER BY s.stop_sequence
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return $stmt->fetchAll();
    }


    // Locks the courier's user row (use inside a transaction). Two requests
    // from the same courier then run one after the other, so the
    // "one active route" check can't be passed by both at the same time.
    public function lockCourier(int $courierId): void
    {
        $stmt = $this->db->prepare("SELECT user_id FROM `user` WHERE user_id = ? FOR UPDATE");
        $stmt->execute([$courierId]);
    }


    /* ---------- Orders that can join a route ---------- */

    // Locks the given orders and returns them (use inside a transaction).
    // on_active_route = 1 when the order is already on an unfinished route.
    // Always locked in order_id order, so two couriers asking for the same
    // orders in a different order wait for each other instead of deadlocking.
    public function getOrdersForUpdate(array $orderIds): array
    {
        if (empty($orderIds)) {
            return [];
        }

        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));

        $sql = "
            SELECT
                o.order_id,
                o.status,
                o.attempt,
                COALESCE(o.real_weight_kg, o.declared_weight_kg) AS weight_kg,
                o.declared_volume_m3 AS volume_m3,
                EXISTS (
                    SELECT 1
                    FROM route_stop s
                    INNER JOIN route r
                        ON s.route_id = r.route_id
                    WHERE s.order_id = o.order_id
                      AND r.status IN ('initiated', 'in_progress')
                ) AS on_active_route
            FROM orders o
            WHERE o.order_id IN ($placeholders)
            ORDER BY o.order_id
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute(array_values($orderIds));

        return $stmt->fetchAll();
    }


    // Paid orders that are on no unfinished route: the ones a courier
    // can take (the Available Orders page)
    public function getAvailableOrders(): array
    {
        $sql = "
            SELECT
                o.order_id,
                o.origin_address,
                o.origin_lat,
                o.origin_long,
                o.dest_address,
                o.dest_lat,
                o.dest_long,
                o.distance_km,
                COALESCE(o.real_weight_kg, o.declared_weight_kg) AS weight_kg,
                o.declared_volume_m3 AS volume_m3,
                o.price,
                o.notes,
                o.attempt,
                o.paid_at,
                dt.name AS delivery_type,
                c.name AS client_name
            FROM orders o
            INNER JOIN delivery_type dt
                ON o.dtype_id = dt.dtype_id
            INNER JOIN `user` c
                ON o.client_id = c.user_id
            WHERE o.status = 'paid'
              AND NOT EXISTS (
                  SELECT 1
                  FROM route_stop s
                  INNER JOIN route r
                      ON s.route_id = r.route_id
                  WHERE s.order_id = o.order_id
                    AND r.status IN ('initiated', 'in_progress')
              )
            ORDER BY o.paid_at ASC, o.order_id ASC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute();

        return $stmt->fetchAll();
    }


    /* ---------- Writing routes ---------- */

    // Creates a route as 'initiated' and returns its ID
    public function create(int $courierId, ?int $vehicleId): int
    {
        $sql = "
            INSERT INTO route (courier_id, vehicle_id, status)
            VALUES (?, ?, 'initiated')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId, $vehicleId]);

        return (int) $this->db->lastInsertId();
    }


    // Adds an order to a route at the given position
    public function addStop(
        int $routeId,
        int $orderId,
        int $sequence,
        int $attemptNo
    ): void {

        $sql = "
            INSERT INTO route_stop (route_id, order_id, stop_sequence, attempt_no)
            VALUES (?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId, $orderId, $sequence, $attemptNo]);
    }


    // Starts the route with the chosen vehicle
    public function start(int $routeId, int $vehicleId): bool
    {
        $sql = "
            UPDATE route
            SET vehicle_id = ?,
                status = 'in_progress',
                started_at = CURRENT_TIMESTAMP
            WHERE route_id = ?
              AND status = 'initiated'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$vehicleId, $routeId]);

        return $stmt->rowCount() === 1;
    }


    // Ends the route as 'completed' or 'cancelled'
    public function finish(int $routeId, string $status): bool
    {
        $sql = "
            UPDATE route
            SET status = ?,
                completed_at = CURRENT_TIMESTAMP
            WHERE route_id = ?
              AND status IN ('initiated', 'in_progress')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$status, $routeId]);

        return $stmt->rowCount() === 1;
    }


    // Moves one stop to a new position (reordering before the route starts)
    public function setStopSequence(int $routeId, int $orderId, int $sequence): void
    {
        $sql = "
            UPDATE route_stop
            SET stop_sequence = ?
            WHERE route_id = ?
              AND order_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$sequence, $routeId, $orderId]);
    }


    // Records that one stop was delivered (its time = the courier's
    // new location, used by WP3 to find the nearest courier)
    public function markStopDelivered(int $routeId, int $orderId): bool
    {
        $sql = "
            UPDATE route_stop
            SET delivered_at = CURRENT_TIMESTAMP
            WHERE route_id = ?
              AND order_id = ?
              AND delivered_at IS NULL
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId, $orderId]);

        return $stmt->rowCount() === 1;
    }


    // How many stops of the route are not delivered yet
    // Orders on RTO hold must also be resolved before the route can finish (WP4).
    public function countUndeliveredStops(int $routeId): int
    {
        $sql = "
            SELECT COUNT(*)
            FROM route_stop s
            INNER JOIN orders o
                ON s.order_id = o.order_id
            WHERE s.route_id = ?
              AND s.attempt_no = o.attempt
              AND s.delivered_at IS NULL
              AND o.status IN ('initiated', 'in_progress')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return (int) $stmt->fetchColumn();
    }


    // How many stops of the route were delivered
    public function countDeliveredStops(int $routeId): int
    {
        $stmt = $this->db->prepare("
            SELECT COUNT(*)
            FROM route_stop
            WHERE route_id = ?
              AND delivered_at IS NOT NULL
        ");
        $stmt->execute([$routeId]);

        return (int) $stmt->fetchColumn();
    }


    // The courier's orders on RTO hold from routes that already ended
    // (set aside, waiting for the client to pay — WP4)
    public function getHeldOrdersForCourier(int $courierId): array
    {
        $sql = "
            SELECT
                o.order_id,
                o.origin_address,
                o.dest_address,
                o.declared_weight_kg,
                o.real_weight_kg,
                o.rto_extra_fee,
                o.rto_reason,
                o.rto_payment_deadline,
                -- The client already paid the RTO extra fee (or there is none):
                -- the courier can resume the order (WP4)
                (o.rto_extra_fee = 0 OR EXISTS (
                    SELECT 1
                    FROM payment pay
                    WHERE pay.order_id = o.order_id
                      AND pay.purpose = 'rto_adjustment'
                      AND pay.status = 'succeeded'
                      AND pay.amount = o.rto_extra_fee
                )) AS rto_fee_paid,
                dt.name AS delivery_type,
                c.name AS client_name
            FROM orders o
            INNER JOIN route_stop s
                ON s.order_id = o.order_id
                AND s.attempt_no = o.attempt
            INNER JOIN route r
                ON r.route_id = s.route_id
            INNER JOIN delivery_type dt
                ON dt.dtype_id = o.dtype_id
            INNER JOIN `user` c
                ON c.user_id = o.client_id
            WHERE r.courier_id = ?
              AND r.status IN ('completed', 'cancelled')
              AND o.status = 'rto_hold'
            ORDER BY o.rto_payment_deadline, o.order_id
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        return $stmt->fetchAll();
    }


    // Checks whether the route contains orders awaiting RTO resolution (WP4)
    public function hasRtoHold(int $routeId): bool
    {
        $sql = "
            SELECT 1
            FROM route_stop s
            INNER JOIN orders o
                ON s.order_id = o.order_id
            WHERE s.route_id = ?
              AND s.attempt_no = o.attempt
              AND o.status = 'rto_hold'
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return $stmt->fetchColumn() !== false;
    }


    /* ---------- Order status on a route ---------- */

    // Moves the route's orders from one status to another
    // (e.g. initiated -> in_progress when the route starts)
    public function setOrdersStatus(
        int $routeId,
        string $fromStatus,
        string $toStatus
    ): int {

        $sql = "
            UPDATE orders o
            INNER JOIN route_stop s
                ON s.order_id = o.order_id
            SET o.status = ?
            WHERE s.route_id = ?
              AND o.status = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$toStatus, $routeId, $fromStatus]);

        return $stmt->rowCount();
    }


    // Sets the status of one order, only if it is still the expected one
    public function setOrderStatus(
        int $orderId,
        string $fromStatus,
        string $toStatus
    ): bool {

        $sql = "
            UPDATE orders
            SET status = ?,
                completed_at = IF(? = 'completed', CURRENT_TIMESTAMP, completed_at)
            WHERE order_id = ?
              AND status = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$toStatus, $toStatus, $orderId, $fromStatus]);

        return $stmt->rowCount() === 1;
    }


    // Cancelled route: its unfinished orders go back to the list of
    // available (paid) orders, counting one more delivery attempt
    public function releaseOrders(int $routeId): int
    {
        $sql = "
            UPDATE orders o
            INNER JOIN route_stop s
                ON s.order_id = o.order_id
                AND s.attempt_no = o.attempt
            SET o.status = 'paid',
                o.pickup_required = IF(o.reweighed_at IS NOT NULL, 1, 0),
                o.attempt = o.attempt + 1
            WHERE s.route_id = ?
              AND o.status IN ('initiated', 'in_progress')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return $stmt->rowCount();
    }
}