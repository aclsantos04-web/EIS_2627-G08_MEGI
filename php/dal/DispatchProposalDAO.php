<?php

/*
 * DispatchProposalDAO
 * Reads and answers dispatch proposals (WP3): an order offered to one
 * courier, who has until expires_at to accept it.
 *
 * DispatchService (WP3) uses it to create the offers: nearest courier,
 * 5 minutes, next courier when declined or expired.
 * WP2 uses it so that a courier can only put on a route the orders that
 * dispatch offered to them: accepting a proposal is what creates the route
 * (RouteService::createRoute).
 */

require_once __DIR__ . '/Database.php';

class DispatchProposalDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }


    /* ---------- Reading ---------- */

    // The paid orders currently offered to this courier (proposal still
    // pending and not expired, order not on any unfinished route)
    public function getOpenOrdersForCourier(int $courierId): array
    {
        $sql = "
            SELECT
                p.proposal_id,
                p.expires_at,
                GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), p.expires_at)) AS seconds_left,
                p.distance_km AS distance_to_pickup_km,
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
                o.reweighed_at,
                o.rto_extra_fee,
                o.pickup_required,
                dt.name AS delivery_type,
                c.name AS client_name
            FROM dispatch_proposal p
            INNER JOIN orders o
                ON p.order_id = o.order_id
            INNER JOIN delivery_type dt
                ON o.dtype_id = dt.dtype_id
            INNER JOIN `user` c
                ON o.client_id = c.user_id
            WHERE p.courier_id = ?
              AND p.response = 'pending'
              AND p.expires_at > NOW()
              AND o.status = 'paid'
              AND NOT EXISTS (
                  SELECT 1
                  FROM route_stop s
                  INNER JOIN route r
                      ON s.route_id = r.route_id
                  WHERE s.order_id = o.order_id
                    AND r.status IN ('initiated', 'in_progress')
              )
            ORDER BY p.expires_at ASC, o.order_id ASC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        return $stmt->fetchAll();
    }


    /* ---------- Dispatch queue (WP3) ---------- */

    // Locks the dispatch queue so only one request hands out offers at a time.
    // Returns false if another request is already doing it.
    public function lockQueue(): bool
    {
        $stmt = $this->db->prepare("SELECT GET_LOCK(CONCAT('cms_dispatch_', DATABASE()), 0)");
        $stmt->execute();

        return (int) $stmt->fetchColumn() === 1;
    }

    public function unlockQueue(): void
    {
        $this->db->query("SELECT RELEASE_LOCK(CONCAT('cms_dispatch_', DATABASE()))");
    }

    // Offers whose time ran out without an answer
    public function expireOverdue(): int
    {
        return $this->db->exec("
            UPDATE dispatch_proposal
            SET response = 'expired'
            WHERE response = 'pending'
              AND expires_at <= NOW()
        ");
    }

    // Paid orders that nobody is looking at: not on an unfinished route and
    // without an open offer. Oldest payment first.
    public function getOrdersToDispatch(): array
    {
        $sql = "
            SELECT
                o.order_id,
                o.origin_lat,
                o.origin_long,
                COALESCE(o.real_weight_kg, o.declared_weight_kg) AS weight_kg,
                o.declared_volume_m3 AS volume_m3
            FROM orders o
            WHERE o.status = 'paid'
              AND NOT EXISTS (
                  SELECT 1
                  FROM dispatch_proposal p
                  WHERE p.order_id = o.order_id
                    AND p.response = 'pending'
                    AND p.expires_at > NOW()
              )
              AND NOT EXISTS (
                  SELECT 1
                  FROM route_stop s
                  INNER JOIN route r
                      ON r.route_id = s.route_id
                  WHERE s.order_id = o.order_id
                    AND r.status IN ('initiated', 'in_progress')
              )
            ORDER BY o.paid_at, o.order_id
        ";

        return $this->db->query($sql)->fetchAll();
    }

    // Couriers who could take an order now: active account, no unfinished
    // route, and an approved vehicle with valid insurance and inspection.
    // last_lat / last_long = where they made their last drop-off (NULL if
    // they never delivered). max_weight_kg / max_vol_m3 = their biggest
    // usable vehicle. open_offers = offers they have not answered yet.
    public function getAvailableCouriers(): array
    {
        $sql = "
            SELECT
                u.user_id AS courier_id,
                v.vehicle_id,
                v.max_weight_kg,
                v.max_vol_m3,
                (
                    SELECT o.dest_lat
                    FROM route_stop s
                    INNER JOIN route r ON r.route_id = s.route_id
                    INNER JOIN orders o ON o.order_id = s.order_id
                    WHERE r.courier_id = u.user_id
                      AND s.delivered_at IS NOT NULL
                    ORDER BY s.delivered_at DESC
                    LIMIT 1
                ) AS last_lat,
                (
                    SELECT o.dest_long
                    FROM route_stop s
                    INNER JOIN route r ON r.route_id = s.route_id
                    INNER JOIN orders o ON o.order_id = s.order_id
                    WHERE r.courier_id = u.user_id
                      AND s.delivered_at IS NOT NULL
                    ORDER BY s.delivered_at DESC
                    LIMIT 1
                ) AS last_long,
                (
                    SELECT COUNT(*)
                    FROM dispatch_proposal p
                    WHERE p.courier_id = u.user_id
                      AND p.response = 'pending'
                      AND p.expires_at > NOW()
                ) AS open_offers
            FROM `user` u
            INNER JOIN vehicle v
                ON v.courier_id = u.user_id
               AND v.approval_status = 'approved'
            WHERE u.role = 'courier'
              AND u.account_status = 'active'
              AND NOT EXISTS (
                  SELECT 1
                  FROM route r
                  WHERE r.courier_id = u.user_id
                    AND r.status IN ('initiated', 'in_progress')
              )
              AND EXISTS (
                  SELECT 1
                  FROM vehicle_document d
                  WHERE d.vehicle_id = v.vehicle_id
                    AND d.doc_type = 'insurance'
                    AND d.review_status = 'validated'
                    AND d.expiry_date >= CURDATE()
              )
              AND EXISTS (
                  SELECT 1
                  FROM vehicle_document d
                  WHERE d.vehicle_id = v.vehicle_id
                    AND d.doc_type = 'inspection'
                    AND d.review_status = 'validated'
                    AND d.expiry_date >= CURDATE()
              )
            
        ";

        return $this->db->query($sql)->fetchAll();
    }

    // Couriers who declined or let this order expire in the last minutes:
    // the order goes to someone else first
    public function getRecentRefusals(int $orderId, int $minutes): array
    {
        $stmt = $this->db->prepare("
            SELECT DISTINCT courier_id
            FROM dispatch_proposal
            WHERE order_id = ?
              AND response IN ('declined', 'expired')
              AND COALESCE(responded_at, expires_at) >= NOW() - INTERVAL ? MINUTE
        ");
        $stmt->execute([$orderId, $minutes]);

        return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    }

    // Offers one order to one courier for some seconds
    public function createOffer(int $orderId, int $courierId, ?float $distanceKm, int $seconds): void
    {
        $stmt = $this->db->prepare("
            INSERT INTO dispatch_proposal (order_id, courier_id, distance_km, offered_at, expires_at, response)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL ? SECOND, 'pending')
        ");
        $stmt->execute([$orderId, $courierId, $distanceKm === null ? null : round($distanceKm, 2), $seconds]);
    }

    // The courier says no to an offer (use inside a transaction)
    public function decline(int $courierId, int $orderId): bool
    {
        $stmt = $this->db->prepare("
            UPDATE dispatch_proposal
            SET response = 'declined',
                responded_at = CURRENT_TIMESTAMP
            WHERE courier_id = ?
              AND order_id = ?
              AND response = 'pending'
              AND expires_at > NOW()
        ");
        $stmt->execute([$courierId, $orderId]);

        return $stmt->rowCount() > 0;
    }


    /* ---------- Creating ---------- */

    // Offers an order to one courier for some hours. Used when a client pays
    // the RTO fee after the courier's route ended: the order goes back to
    // the same courier who weighed it (WP4).
    public function createReserved(int $orderId, int $courierId, int $hours): void
    {
        $sql = "
            INSERT INTO dispatch_proposal (order_id, courier_id, offered_at, expires_at, response)
            VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL ? HOUR, 'pending')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId, $courierId, $hours]);
    }


    /* ---------- Answering (use inside a transaction) ---------- */

    // Locks this courier's open proposals for the given orders.
    // Returns one row per order that really is offered to the courier.
    public function lockOpenForCourier(int $courierId, array $orderIds): array
    {
        if (empty($orderIds)) {
            return [];
        }

        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));

        $sql = "
            SELECT proposal_id, order_id, expires_at
            FROM dispatch_proposal
            WHERE courier_id = ?
              AND order_id IN ($placeholders)
              AND response = 'pending'
              AND expires_at > NOW()
            ORDER BY proposal_id
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute(array_merge([$courierId], array_values($orderIds)));

        return $stmt->fetchAll();
    }


    // Marks the proposals as accepted
    public function markAccepted(array $proposalIds): int
    {
        if (empty($proposalIds)) {
            return 0;
        }

        $placeholders = implode(',', array_fill(0, count($proposalIds), '?'));

        $sql = "
            UPDATE dispatch_proposal
            SET response = 'accepted',
                responded_at = CURRENT_TIMESTAMP
            WHERE proposal_id IN ($placeholders)
              AND response = 'pending'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute(array_values($proposalIds));

        return $stmt->rowCount();
    }


    // Once an order is taken, any other courier's pending proposal for it
    // can no longer be accepted
    public function closeOtherPending(array $orderIds, int $courierId): int
    {
        if (empty($orderIds)) {
            return 0;
        }

        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));

        $sql = "
            UPDATE dispatch_proposal
            SET response = 'expired'
            WHERE order_id IN ($placeholders)
              AND courier_id <> ?
              AND response = 'pending'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute(array_merge(array_values($orderIds), [$courierId]));

        return $stmt->rowCount();
    }
}
