<?php

/*
 * DispatchProposalDAO
 * Reads and answers dispatch proposals (WP3): an order offered to one
 * courier, who has until expires_at to accept it.
 *
 * WP2 uses it so that a courier can only put on a route the orders that
 * dispatch offered to them: accepting a proposal is what creates the route
 * (RouteService::createRoute). Creating the proposals (nearest courier,
 * 60 seconds, next courier when declined/expired) is WP3's job.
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
