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
 * pooled route with several orders (WP2) both use it.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/RouteDAO.php';
require_once __DIR__ . '/../dal/ProofOfDeliveryDAO.php';
require_once __DIR__ . '/VehicleService.php';

class RouteService
{
    private PDO $db;
    private RouteDAO $routeDAO;
    private ProofOfDeliveryDAO $proofDAO;
    private VehicleService $vehicleService;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->routeDAO = new RouteDAO();
        $this->proofDAO = new ProofOfDeliveryDAO();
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
                'volume_m3' => (float) $stop['volume_m3'],
                'notes' => $stop['notes'],
                'products' => $stop['products'] === null ? [] : explode('||', $stop['products'])
            ];
        }, $this->routeDAO->getStops((int) $route['route_id']));

        $load = $this->totalLoad($stops);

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
            'stops' => $stops,
            'vehicles' => $vehicles
        ];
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

            // When the vehicle is chosen now, it must carry everything
            if ($vehicleId !== null) {
                $load = $this->totalLoad($orders);
                $this->requireUsableVehicle($courier, $vehicleId, $load);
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

            $this->db->commit();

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

            // Orders on RTO hold must be resolved before starting the route (WP4)
            if ($this->routeDAO->hasRtoHold($routeId)) {
                throw new DomainException(
                    'Resolve all orders on RTO hold before starting the route.',
                    409
                );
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
    public function cancel(array $courier, int $routeId): array
    {
        $this->db->beginTransaction();

        try {

            $route = $this->lockOwnRoute($courier, $routeId);

            if (!in_array($route['status'], ['initiated', 'in_progress'], true)) {
                throw new DomainException('This route has already ended.', 409);
            }

            // Prevent orders on RTO hold from being left without an active route (WP4)
            if ($this->routeDAO->hasRtoHold($routeId)) {
                throw new DomainException(
                    'This route cannot be cancelled while an order is on RTO hold.',
                    409
                );
            }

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


    // One order delivered, with its electronic proof of delivery
    // (a signature or a photo, mandatory). The proof file, the order's
    // new status and the stop are saved together. When the last order
    // is delivered, the route is completed.
    public function markDelivered(
        array $courier,
        int $routeId,
        int $orderId,
        string $podType,
        ?array $file
    ): array {

        if (!in_array($podType, ['signature', 'photo'], true)) {
            throw new InvalidArgumentException('Proof must be a signature or a photo.', 422);
        }

        $extension = $this->validateProofImage($file);
        $filePath = null;

        $this->db->beginTransaction();

        try {

            $route = $this->lockOwnRoute($courier, $routeId);

            if ($route['status'] !== 'in_progress') {
                throw new DomainException('Start the route before delivering.', 409);
            }

            // Check that the order belongs to this route and has been re-weighed (WP4)
            $orderStop = null;

            foreach ($this->routeDAO->getStops($routeId) as $stop) {
                if ((int) $stop['order_id'] === $orderId) {
                    $orderStop = $stop;
                    break;
                }
            }

            if ($orderStop === null) {
                throw new DomainException('Order #' . $orderId . ' is not on this route.', 404);
            }

            if ($orderStop['order_status'] === 'rto_hold') {
                throw new DomainException('Resolve the RTO hold before delivering this order.', 409);
            }

            if ($orderStop['reweighed_at'] === null || $orderStop['real_weight_kg'] === null) {
                throw new DomainException('The actual weight must be confirmed before delivery.', 409);
            }

            // Lock and validate the vehicle against the remaining load after re-weighing (WP4)
            $load = $this->totalLoad($this->routeDAO->getStops($routeId));

            if ($route['vehicle_id'] === null) {
                throw new DomainException('No vehicle is assigned to this route.', 409);
            }

            $this->requireUsableVehicle($courier, (int) $route['vehicle_id'], $load);

            if (!$this->routeDAO->setOrderStatus($orderId, 'in_progress', 'completed')) {
                throw new DomainException(
                    'Order #' . $orderId . ' is not in progress on this route.', 409
                );
            }

            if (!$this->routeDAO->markStopDelivered($routeId, $orderId)) {
                throw new DomainException('Order #' . $orderId . ' is not on this route.', 404);
            }

            $filePath = $this->storeProofImage($file, $orderId, $extension);
            $this->proofDAO->create($orderId, $routeId, $podType, $filePath);

            $routeCompleted = false;
            if ($this->routeDAO->countUndeliveredStops($routeId) === 0) {
                $this->routeDAO->finish($routeId, 'completed');
                $routeCompleted = true;
            }

            $this->db->commit();

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            // Nothing was saved, so remove the image too
            if ($filePath !== null) {
                $fullPath = dirname(__DIR__, 2) . '/public_html/' . $filePath;
                if (is_file($fullPath)) {
                    unlink($fullPath);
                }
            }

            throw $error;
        }

        return [
            'route_id' => $routeId,
            'order_id' => $orderId,
            'order_status' => 'completed',
            'pod_type' => $podType,
            'file_path' => $filePath,
            'route_completed' => $routeCompleted
        ];
    }


    /* ========== Proof of delivery image ========== */

    // The proof must be a PNG or JPG image up to 5 MB. Returns its extension.
    private function validateProofImage(?array $file): string
    {
        if ($file === null || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
            throw new InvalidArgumentException(
                'A signature or photo is required to confirm the delivery.', 422
            );
        }

        if ($file['error'] !== UPLOAD_ERR_OK || $file['size'] > 5 * 1024 * 1024) {
            throw new InvalidArgumentException(
                'The proof image could not be uploaded (5 MB maximum).', 422
            );
        }

        // Check the real content, not the name the browser sent
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        $types = ['image/png' => 'png', 'image/jpeg' => 'jpg'];

        if (!isset($types[$mime])) {
            throw new InvalidArgumentException('The proof must be a PNG or JPG image.', 422);
        }

        return $types[$mime];
    }


    // Moves the proof into public_html/uploads/pod under a name nobody can guess
    private function storeProofImage(array $file, int $orderId, string $extension): string
    {
        $folder = dirname(__DIR__, 2) . '/public_html/uploads/pod';

        if (!is_dir($folder) && !mkdir($folder, 0775, true)) {
            throw new RuntimeException('Upload folder is not available.');
        }

        $fileName = 'order' . $orderId . '_' . bin2hex(random_bytes(8)) . '.' . $extension;

        if (!move_uploaded_file($file['tmp_name'], $folder . '/' . $fileName)) {
            throw new RuntimeException('Could not save the proof of delivery.');
        }

        return 'uploads/pod/' . $fileName;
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

            // Delivered and returned orders no longer contribute to the remaining load (WP4)
            $status = $order['order_status'] ?? $order['status'] ?? null;

            if (in_array($status, ['completed', 'returned', 'cancelled'], true)) {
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


    // Throws unless the vehicle is the courier's and can carry the load
    private function requireUsableVehicle(array $courier, int $vehicleId, array $load): void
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