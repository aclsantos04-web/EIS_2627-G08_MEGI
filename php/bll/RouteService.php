<?php

/*
 * RouteService
 * Business rules for courier routes:
 * - a courier has at most one unfinished route
 * - only paid orders that are not on another route can be taken
 * - the vehicle must be approved, have valid documents and carry the load
 * - Initiated -> In Progress (start) -> Completed, or Cancelled
 *
 * createRoute() is shared: accepting one order (WP3) and building a
 * pooled route with several orders (WP2) both use it. Either way the
 * courier can only take orders that dispatch (WP3) offered to them, so
 * nobody skips the proposal queue.
 *
 * Delivering an order (proof of delivery) is NOT here: it lives only in
 * ProofOfDeliveryService, which uses this service's vehicle check.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/RouteDAO.php';
require_once __DIR__ . '/../dal/DispatchProposalDAO.php';
require_once __DIR__ . '/VehicleService.php';

class RouteService
{
    // true  = a courier can only take orders dispatch offered to them (WP3).
    // false = any paid order can be taken. Only for testing WP2 on its own.
    public const REQUIRE_DISPATCH_PROPOSAL = true;

    private PDO $db;
    private RouteDAO $routeDAO;
    private DispatchProposalDAO $proposalDAO;
    private VehicleService $vehicleService;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->routeDAO = new RouteDAO();
        $this->proposalDAO = new DispatchProposalDAO();
        $this->vehicleService = new VehicleService();
    }


    /* ========== Reading ========== */

    // The courier's unfinished route with its stops, total load and
    // the courier's vehicles (each with the reason it can't be used, if any).
    // Returns null when the courier has no active route.
    public function getActiveRoute(array $courier): ?array
    {
        $route = $this->routeDAO->getActiveByCourier((int) $courier['user_id']);

        if ($route === null) {
            return null;
        }

        // Nothing left to do (e.g. delivered everything except orders set
        // aside on RTO hold): the route ends, so the courier is free
        if ($this->closeIfNothingLeft($route)) {
            return null;
        }

        $stops = array_map(function (array $stop): array {
            return [
                'order_id' => (int) $stop['order_id'],
                'stop_sequence' => (int) $stop['stop_sequence'],
                'attempt_no' => (int) $stop['attempt_no'],
                'delivered_at' => $stop['delivered_at'],
                'order_status' => $stop['order_status'],
                'client_name' => $stop['client_name'],
                'delivery_type' => $stop['delivery_type'],
                'origin_address' => $stop['origin_address'],
                'origin' => [(float) $stop['origin_lat'], (float) $stop['origin_long']],
                'dest_address' => $stop['dest_address'],
                'destination' => [(float) $stop['dest_lat'], (float) $stop['dest_long']],
                'distance_km' => (float) $stop['distance_km'],
                'weight_kg' => (float) $stop['weight_kg'],
                'declared_weight_kg' => (float) $stop['declared_weight_kg'],
                'real_weight_kg' => $stop['real_weight_kg'] === null ? null : (float) $stop['real_weight_kg'],
                'reweighed_at' => $stop['reweighed_at'],
                'rto_extra_fee' => $stop['rto_extra_fee'] === null ? null : (float) $stop['rto_extra_fee'],
                'rto_reason' => $stop['rto_reason'],
                'rto_payment_deadline' => $stop['rto_payment_deadline'],
                'rto_fee_paid' => (bool) $stop['rto_fee_paid'],
                'volume_m3' => (float) $stop['volume_m3'],
                'notes' => $stop['notes'],
                'products' => $stop['products'] === null ? [] : explode('||', $stop['products']),
                // A weighed parcel is collected unless a cancelled route
                // requires a new pickup confirmation
                'picked_up' => $stop['reweighed_at'] !== null
                    && (int) $stop['pickup_required'] === 0
                    
            ];
        }, $this->routeDAO->getStops((int) $route['route_id']));

        $load = $this->totalLoad($stops);

        // Progress: delivered (or returned) out of the orders still to be
        // done on this route. Orders on RTO hold are set aside (WP4), so
        // they are counted apart.
        $finished = 0;
        $onHold = 0;
        foreach ($stops as $stop) {
            if ($stop['order_status'] === 'rto_hold') {
                $onHold++;
            } elseif ($stop['delivered_at'] !== null ||
                in_array($stop['order_status'], ['completed', 'returned'], true)) {
                $finished++;
            }
        }

        // The courier's vehicles, with why each one can or can't be used
        $vehicles = array_map(function (array $vehicle) use ($load): array {
            return [
                'vehicle_id' => $vehicle['vehicle_id'],
                'license_plate' => $vehicle['license_plate'],
                'model' => $vehicle['model'],
                'type_name' => $vehicle['type_name'],
                'max_weight_kg' => $vehicle['max_weight_kg'],
                'max_vol_m3' => $vehicle['max_vol_m3'],
                'problem' => $this->vehicleProblem($vehicle, $load['weight_kg'], $load['volume_m3'])
            ];
        }, $this->vehicleService->getCourierVehicles($courier));

        return [
            'route_id' => (int) $route['route_id'],
            'status' => $route['status'],
            'accepted_at' => $route['accepted_at'],
            'started_at' => $route['started_at'],
            'vehicle' => $route['vehicle_id'] === null ? null : [
                'vehicle_id' => (int) $route['vehicle_id'],
                'license_plate' => $route['license_plate'],
                'model' => $route['model'],
                'type_name' => $route['type_name']
            ],
            'load' => $load,
            'progress' => ['done' => $finished, 'total' => count($stops) - $onHold, 'on_hold' => $onHold],
            'stops' => $stops,
            'vehicles' => $vehicles
        ];
    }


    // The courier's orders on RTO hold whose route already ended: set
    // aside and still linked to the courier until the client pays (WP4)
    public function getHeldOrders(array $courier): array
    {
        return array_map(function (array $order): array {
            return [
                'order_id' => (int) $order['order_id'],
                'order_status' => 'rto_hold',
                'client_name' => $order['client_name'],
                'delivery_type' => $order['delivery_type'],
                'origin_address' => $order['origin_address'],
                'dest_address' => $order['dest_address'],
                'declared_weight_kg' => (float) $order['declared_weight_kg'],
                'real_weight_kg' => $order['real_weight_kg'] === null ? null : (float) $order['real_weight_kg'],
                'rto_extra_fee' => $order['rto_extra_fee'] === null ? null : (float) $order['rto_extra_fee'],
                'rto_payment_deadline' => $order['rto_payment_deadline'],
                'rto_fee_paid' => (bool) $order['rto_fee_paid']
            ];
        }, $this->routeDAO->getHeldOrdersForCourier((int) $courier['user_id']));
    }


    // Ends a started route whose orders are all delivered or set aside on
    // RTO hold (WP4). Returns true if it was ended.
    private function closeIfNothingLeft(array $route): bool
    {
        $routeId = (int) $route['route_id'];

        if ($route['status'] !== 'in_progress' ||
            count($this->routeDAO->getStops($routeId)) === 0 ||
            $this->routeDAO->countUndeliveredStops($routeId) > 0) {
            return false;
        }

        return $this->routeDAO->finish(
            $routeId,
            $this->routeDAO->countDeliveredStops($routeId) > 0 ? 'completed' : 'cancelled'
        );
    }


    /* ========== Orders the courier can take ========== */

    // The orders this courier may put on a route: the ones dispatch
    // offered to them (or every paid order when the WP3 rule is off)
    public function getAvailableOrders(array $courier): array
    {
        $rows = self::REQUIRE_DISPATCH_PROPOSAL
            ? $this->proposalDAO->getOpenOrdersForCourier((int) $courier['user_id'])
            : $this->routeDAO->getAvailableOrders();

        return array_map(function (array $order): array {
            return [
                'order_id' => (int) $order['order_id'],
                'proposal_id' => isset($order['proposal_id']) ? (int) $order['proposal_id'] : null,
                'seconds_left' => isset($order['seconds_left']) ? (int) $order['seconds_left'] : null,
                'distance_to_pickup_km' => isset($order['distance_to_pickup_km'])
                    ? (float) $order['distance_to_pickup_km'] : null,
                'client_name' => $order['client_name'],
                'delivery_type' => $order['delivery_type'],
                'origin_address' => $order['origin_address'],
                'origin' => [(float) $order['origin_lat'], (float) $order['origin_long']],
                'dest_address' => $order['dest_address'],
                'destination' => [(float) $order['dest_lat'], (float) $order['dest_long']],
                'distance_km' => (float) $order['distance_km'],
                'weight_kg' => (float) $order['weight_kg'],
                'volume_m3' => (float) $order['volume_m3'],
                'price' => (float) $order['price'],
                'notes' => $order['notes'],
                // Back from RTO hold after the client paid: already weighed,
                // reserved for the courier who weighed it (WP4)
                'resumed_after_rto' => $order['rto_extra_fee'] !== null
                    && (int) $order['pickup_required'] === 0
            ];
        }, $rows);
    }


    /* ========== Creating a route (shared by WP3 and WP2) ========== */

    // Puts one or more paid orders on a new route for this courier.
    // $vehicleId may be null: the courier then chooses it when starting.
    public function createRoute(
        array $courier,
        array $orderIds,
        ?int $vehicleId
    ): array {

        $courierId = (int) $courier['user_id'];

        // Clean the list: whole numbers, no repeats
        $orderIds = array_values(array_unique(array_map('intval', $orderIds)));
        $orderIds = array_values(array_filter($orderIds, function (int $id): bool {
            return $id > 0;
        }));

        if (empty($orderIds)) {
            throw new InvalidArgumentException('Choose at least one order.', 422);
        }

        $this->db->beginTransaction();

        try {

            // Requests from the same courier wait here for each other
            $this->routeDAO->lockCourier($courierId);

            // A route with nothing left to do does not count as active
            $current = $this->routeDAO->getActiveByCourier($courierId);
            if ($current !== null) {
                $this->closeIfNothingLeft($current);
            }

            // One unfinished route per courier
            if ($this->routeDAO->courierHasActiveRoute($courierId)) {
                throw new DomainException(
                    'You already have an active route. Finish or cancel it first.',
                    409
                );
            }

            // Lock the orders, so two couriers can't take the same one
            $orders = $this->routeDAO->getOrdersForUpdate($orderIds);

            if (count($orders) !== count($orderIds)) {
                throw new DomainException('Order not found.', 404);
            }

            foreach ($orders as $order) {
                if ($order['status'] !== 'paid' || (int) $order['on_active_route'] === 1) {
                    throw new DomainException(
                        'Order #' . $order['order_id'] . ' is no longer available.',
                        409
                    );
                }
            }

            // Every order must have been offered to this courier by
            // dispatch (WP3), and the offer must still be open
            $proposalIds = [];

            if (self::REQUIRE_DISPATCH_PROPOSAL) {
                $proposals = $this->proposalDAO->lockOpenForCourier($courierId, $orderIds);
                $offered = [];

                foreach ($proposals as $proposal) {
                    $offered[(int) $proposal['order_id']] = (int) $proposal['proposal_id'];
                }

                foreach ($orderIds as $orderId) {
                    if (!isset($offered[$orderId])) {
                        throw new DomainException(
                            'Order #' . $orderId . ' was not offered to you, or the offer has expired.',
                            409
                        );
                    }
                }

                $proposalIds = array_values($offered);
            }
            
            // Validate the cumulative weight and volume before creating the route
            $load = $this->totalLoad($orders);

            if ($vehicleId !== null) {
                $this->requireUsableVehicle($courier, $vehicleId, $load);
            } else {
                // At least one eligible vehicle must be able to carry the entire load
                $hasUsableVehicle = false;

                foreach ($this->vehicleService->getCourierVehicles($courier) as $vehicle) {
                    if ($this->vehicleProblem($vehicle, $load['weight_kg'], $load['volume_m3']) === '') {
                        $hasUsableVehicle = true;
                        break;
                    }
                }

                if (!$hasUsableVehicle) {
                    throw new DomainException(
                        'None of your eligible vehicles can carry the total weight and volume of these orders.',
                        422
                    );
                }
            }

            $routeId = $this->routeDAO->create($courierId, $vehicleId);

            // Keep the order in which the courier listed the orders
            $byId = [];
            foreach ($orders as $order) {
                $byId[(int) $order['order_id']] = $order;
            }

            $sequence = 1;
            foreach ($orderIds as $orderId) {
                $this->routeDAO->addStop(
                    $routeId,
                    $orderId,
                    $sequence,
                    (int) $byId[$orderId]['attempt']
                );
                $this->routeDAO->setOrderStatus($orderId, 'paid', 'initiated');
                $sequence++;
            }

            // The proposals are answered in the same transaction
            $this->proposalDAO->markAccepted($proposalIds);
            $this->proposalDAO->closeOtherPending($orderIds, $courierId);

            $this->db->commit();

        } catch (PDOException $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $this->friendlyConflict($error);

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $error;
        }

        return [
            'route_id' => $routeId,
            'order_ids' => $orderIds,
            'status' => 'initiated'
        ];
    }


    /* ========== Route lifecycle ========== */

    // Initiated -> In Progress, with the chosen vehicle
    public function start(array $courier, int $routeId, ?int $vehicleId): array
    {
        $this->db->beginTransaction();

        try {

            $route = $this->lockOwnRoute($courier, $routeId);

            if ($route['status'] !== 'initiated') {
                throw new DomainException('This route has already started.', 409);
            }

            // A pooled route already has its vehicle; otherwise one is required
            $vehicleId = $vehicleId ?? ($route['vehicle_id'] === null ? null : (int) $route['vehicle_id']);

            if ($vehicleId === null) {
                throw new InvalidArgumentException('Please select a vehicle first.', 422);
            }

            $load = $this->totalLoad($this->routeDAO->getStops($routeId));
            $this->requireUsableVehicle($courier, $vehicleId, $load);

            $this->routeDAO->start($routeId, $vehicleId);
            $this->routeDAO->setOrdersStatus($routeId, 'initiated', 'in_progress');

            $this->db->commit();

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $error;
        }

        return ['route_id' => $routeId, 'status' => 'in_progress', 'vehicle_id' => $vehicleId];
    }


    // Cancels the route: its unfinished orders go back to Available Orders
    public function cancel(
        array $courier,
        int $routeId,
        bool $returnConfirmed = false
    ): array

    {
        $this->db->beginTransaction();

        try {

            $route = $this->lockOwnRoute($courier, $routeId);

            if (!in_array($route['status'], ['initiated', 'in_progress'], true)) {
                throw new DomainException('This route has already ended.', 409);
            } 
            
                        // Collected parcels must be returned before cancellation
            $stops = $this->routeDAO->getStops($routeId);

            foreach ($stops as $stop) {
                if (
                    in_array($stop['order_status'], ['initiated', 'in_progress'], true) &&
                    $stop['reweighed_at'] !== null &&
                    (int) $stop['pickup_required'] === 0 &&
                    $stop['delivered_at'] === null &&
                    !$returnConfirmed
                ) {
                    throw new DomainException(
                        'Confirm that collected parcels have been returned to their pickup locations.',
                        409
                    );
                }
            }
            
            // Orders on RTO hold are not released: they stay set aside and
            // linked to this courier until the client pays (WP4)
            $released = $this->routeDAO->releaseOrders($routeId);
            $this->routeDAO->finish($routeId, 'cancelled');

            $this->db->commit();

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $error;
        }

        return ['route_id' => $routeId, 'status' => 'cancelled', 'released_orders' => $released];
    }


    // Changes the order of the stops before the route starts.
    // $orderIds = every order of the route, in the new order.
    public function reorderStops(array $courier, int $routeId, array $orderIds): array
    {
        $orderIds = array_values(array_map('intval', $orderIds));

        $this->db->beginTransaction();

        try {

            $route = $this->lockOwnRoute($courier, $routeId);

            if ($route['status'] !== 'initiated') {
                throw new DomainException('Stops can only be reordered before the route starts.', 409);
            }

            $current = array_map(function (array $stop): int {
                return (int) $stop['order_id'];
            }, $this->routeDAO->getStops($routeId));

            $sortedNew = $orderIds;
            $sortedOld = $current;
            sort($sortedNew);
            sort($sortedOld);

            if ($sortedNew !== $sortedOld) {
                throw new InvalidArgumentException('Send every order of the route exactly once.', 422);
            }

            $sequence = 1;
            foreach ($orderIds as $orderId) {
                $this->routeDAO->setStopSequence($routeId, $orderId, $sequence);
                $sequence++;
            }

            $this->db->commit();

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $error;
        }

        return ['route_id' => $routeId, 'order_ids' => $orderIds];
    }


    /* ========== Rules ========== */

    // Locks a route and checks it belongs to the courier
    private function lockOwnRoute(array $courier, int $routeId): array
    {
        $route = $this->routeDAO->getByIdForUpdate($routeId);

        if ($route === null || (int) $route['courier_id'] !== (int) $courier['user_id']) {
            throw new DomainException('Route not found.', 404);
        }

        return $route;
    }


    // Total weight and volume of a list of orders or stops
    public function totalLoad(array $orders): array
    {
        $weight = 0.0;
        $volume = 0.0;

        foreach ($orders as $order) {

            // Delivered, returned, cancelled and expired orders no longer contribute to the remaining load,
            // and neither do orders on RTO hold: they are set aside until the client pays (WP4)
            $status = $order['order_status'] ?? $order['status'] ?? null;

            if (in_array($status, ['completed', 'returned', 'cancelled', 'rto_expired', 'rto_hold'], true)) {
                continue;
            }

            $weight += (float) $order['weight_kg'];
            $volume += (float) $order['volume_m3'];
        }

        return [
            'weight_kg' => round($weight, 3),
            'volume_m3' => round($volume, 4)
        ];
    }


    // Why a vehicle can't take this load ('' = it can)
    public function vehicleProblem(array $vehicle, float $weightKg, float $volumeM3): string
    {
        if ($vehicle['approval_status'] !== 'approved') {
            return 'waiting for Staff approval';
        }

        $today = date('Y-m-d');

        foreach (['insurance', 'inspection'] as $docType) {
            $expiry = $vehicle['documents'][$docType]['expiry_date'];
            if ($expiry === null || $expiry < $today) {
                return $docType . ' expired';
            }
        }

        if ($weightKg > $vehicle['max_weight_kg']) {
            return 'too small for ' . $weightKg . ' kg';
        }

        if ($volumeM3 > $vehicle['max_vol_m3']) {
            return 'too small for ' . $volumeM3 . ' m³';
        }

        return '';
    }


    // A clear message instead of a database error when two requests collide:
    // 1062 = a unique key stopped a second active route / the same order twice,
    // 1213 / 1205 = deadlock / lock wait timeout (the other request won)
    private function friendlyConflict(PDOException $error): Throwable
    {
        $code = (int) ($error->errorInfo[1] ?? 0);

        if (in_array($code, [1062, 1213, 1205], true)) {
            return new DomainException(
                'Someone else changed these orders at the same time. Reload and try again.',
                409
            );
        }

        return $error;
    }


    // Throws unless the vehicle is the courier's and can carry the load.
    // Also used by ProofOfDeliveryService before each delivery (WP4 re-weighing).
    public function requireUsableVehicle(array $courier, int $vehicleId, array $load): void
    {
        foreach ($this->vehicleService->getCourierVehicles($courier) as $vehicle) {

            if ($vehicle['vehicle_id'] !== $vehicleId) {
                continue;
            }

            $problem = $this->vehicleProblem($vehicle, $load['weight_kg'], $load['volume_m3']);

            if ($problem !== '') {
                throw new DomainException(
                    'Vehicle ' . $vehicle['license_plate'] . ' cannot be used: ' . $problem . '.',
                    422
                );
            }
            return;
        }

        throw new DomainException('Vehicle not found.', 404);
    }
}