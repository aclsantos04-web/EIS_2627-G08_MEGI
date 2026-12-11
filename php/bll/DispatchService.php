<?php

/*
 * DispatchService (WP3 – Dynamic Dispatch Queue & Proximity Allocation)
 *
 * Every paid order is offered to the courier nearest to its pickup point.
 * A courier's position is where they made their last drop-off (brief).
 * The courier has 5 minutes to accept (Available Orders)
 * or decline. If they decline, or the time runs out, the order is offered
 * to the next nearest courier.
 *
 * Who can receive an offer: active courier, no unfinished route, and an
 * approved vehicle with valid insurance and inspection that can carry the
 * order. A courier can hold a few offers at once, so they can pool them
 * into one route (WP2).
 *
 * run() is called on authenticated requests (see api/_auth.php), so the
 * queue keeps moving while people use the site: there is no cron job in
 * a XAMPP installation.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/DispatchProposalDAO.php';

class DispatchService
{
    // Time a courier has to answer an offer (the brief's example is
    // 60 seconds; 5 minutes leaves time to read the offers and pool them)
    public const OFFER_SECONDS = 300;

    // A courier who declined / ignored an order is skipped for this long,
    // so the order goes to the other couriers first
    public const SKIP_MINUTES = 5;

    // Offers one courier can hold at the same time (to pool them, WP2)
    public const MAX_OPEN_OFFERS = 3;

    private PDO $db;
    private DispatchProposalDAO $proposalDAO;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->proposalDAO = new DispatchProposalDAO();
    }


    /* ========== The queue ========== */

    // Expires old offers and offers every waiting order to the nearest
    // available courier. Returns how many offers were made.
    public function run(): int
    {
        // Only one request hands out offers at a time
        if (!$this->proposalDAO->lockQueue()) {
            return 0;
        }

        $made = 0;

        try {
            $this->proposalDAO->expireOverdue();

            $orders = $this->proposalDAO->getOrdersToDispatch();
            if (empty($orders)) {
                return 0;
            }

            $couriers = $this->proposalDAO->getAvailableCouriers();

            foreach ($orders as $order) {
                $courier = $this->nearestCourier($order, $couriers);

                if ($courier === null) {
                    continue;                   // nobody can take it right now
                }

                $this->proposalDAO->createOffer(
                    (int) $order['order_id'],
                    (int) $courier['courier_id'],
                    $courier['distance_km'],
                    self::OFFER_SECONDS
                );
                $made++;

                // This courier now holds one more offer
                foreach ($couriers as &$candidate) {
                    if ($candidate['courier_id'] === $courier['courier_id']) {
                        $candidate['open_offers']++;
                    }
                }
                unset($candidate);
            }

        } finally {
            $this->proposalDAO->unlockQueue();
        }

        return $made;
    }

    // The courier closest to the order's pickup point who can carry it.
    // Couriers who never delivered (no known position) come last.
    private function nearestCourier(array $order, array $couriers): ?array
    {
        $skip = $this->proposalDAO->getRecentRefusals((int) $order['order_id'], self::SKIP_MINUTES);

        $best = null;
        $bestDistance = INF;

        foreach ($couriers as $courier) {
            if (in_array((int) $courier['courier_id'], $skip, true) ||
                (int) $courier['open_offers'] >= self::MAX_OPEN_OFFERS ||
                (float) $courier['max_weight_kg'] < (float) $order['weight_kg'] ||
                (float) $courier['max_vol_m3'] < (float) $order['volume_m3']) {
                continue;
            }

            $distance = $courier['last_lat'] === null
                ? null
                : self::distanceKm(
                    (float) $courier['last_lat'], (float) $courier['last_long'],
                    (float) $order['origin_lat'], (float) $order['origin_long']
                );

            // Unknown position counts as very far away
            $rank = $distance ?? 1e9 + (int) $courier['courier_id'];

            if ($rank < $bestDistance) {
                $bestDistance = $rank;
                $best = $courier;
                $best['distance_km'] = $distance;
            }
        }

        return $best;
    }

    // Straight-line distance between two GPS points (haversine), in km
    public static function distanceKm(float $lat1, float $long1, float $lat2, float $long2): float
    {
        $earthRadius = 6371.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLong = deg2rad($long2 - $long1);

        $a = sin($dLat / 2) ** 2 +
            cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLong / 2) ** 2;

        return 2 * $earthRadius * asin(min(1.0, sqrt($a)));
    }


    /* ========== Courier's answer ========== */

    // The courier declines an offer: the order goes to the next courier
    public function decline(array $courier, int $orderId): array
    {
        if ($orderId <= 0) {
            throw new InvalidArgumentException('Invalid order.', 422);
        }

        if (!$this->proposalDAO->decline((int) $courier['user_id'], $orderId)) {
            throw new DomainException('This order is no longer offered to you.', 409);
        }

        // Offer it to the next nearest courier straight away
        $this->run();

        return ['order_id' => $orderId, 'response' => 'declined'];
    }
}
