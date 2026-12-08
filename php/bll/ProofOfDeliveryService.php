<?php

/*
 * ProofOfDeliveryService
 * Business rules for registering Proof of Delivery (signature or photo),
 * persisting the file under public_html/uploads/pod, completing
 * the order / route stop atomically, and listing completed deliveries.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/ProofOfDeliveryDAO.php';
require_once __DIR__ . '/../dal/RouteDAO.php';
require_once __DIR__ . '/RouteService.php';
require_once __DIR__ . '/VehicleService.php';

class ProofOfDeliveryService
{
    public const POD_TYPES = ['signature', 'photo'];

    private const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
    private const ALLOWED_TYPES = [
        'image/png'  => 'png',
        'image/jpeg' => 'jpg',
        'image/webp' => 'webp'
    ];

    private PDO $db;
    private ProofOfDeliveryDAO $podDAO;
    private RouteDAO $routeDAO;
    private RouteService $routeService;
    private VehicleService $vehicleService;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->podDAO = new ProofOfDeliveryDAO();
        $this->routeDAO = new RouteDAO();
        $this->routeService = new RouteService();
        $this->vehicleService = new VehicleService();
    }

    // Returns the active order details for the POD page
    public function getActiveDeliveryForPod(array $courier, ?int $orderId = null): array
    {
        $context = $this->podDAO->findCourierDeliveryContext(
            (int) $courier['user_id'],
            $orderId
        );

        if ($context === null) {
            return [
                'has_active_order' => false,
                'order' => null
            ];
        }

        $products = $this->podDAO->getOrderProducts((int) $context['order_id']);

        $totalPackages = 0;
        foreach ($products as $p) {
            $totalPackages += (int) $p['quantity'];
        }

        $weightKg = $context['real_weight_kg'] !== null
            ? (float) $context['real_weight_kg']
            : (float) $context['declared_weight_kg'];

        return [
            'has_active_order' => true,
            'order' => [
                'order_id'       => (int) $context['order_id'],
                'route_id'       => (int) $context['route_id'],
                'status'         => $context['order_status'],
                'route_status'   => $context['route_status'],
                'origin_address' => $context['origin_address'],
                'dest_address'   => $context['dest_address'],
                'client_name'    => $context['client_name'],
                'vehicle_id'     => (int) $context['vehicle_id'],
                'vehicle_label'  => $context['vehicle_model'] . ' (' . $context['license_plate'] . ')',
                'package_count'  => max(1, $totalPackages),
                'weight_kg'      => $weightKg,
                'products'       => array_map(static function (array $item): array {
                    return [
                        'product_id' => (int) $item['product_id'],
                        'name'       => $item['name'],
                        'quantity'   => (int) $item['quantity']
                    ];
                }, $products)
            ]
        ];
    }

    // Returns all completed deliveries of the authenticated courier
    public function getCompletedDeliveries(array $courier): array
    {
        $rows = $this->podDAO->getCompletedByCourier((int) $courier['user_id']);

        return array_map(static function (array $row): array {
            $weightKg = $row['real_weight_kg'] !== null
                ? (float) $row['real_weight_kg']
                : (float) $row['declared_weight_kg'];

            return [
                'id'            => (int) $row['order_id'],
                'origin'        => $row['origin_address'],
                'destination'   => $row['dest_address'],
                'deliveredOn'   => $row['delivered_date'],
                'deliveredAt'   => $row['delivered_at'],
                'vehicle'       => $row['license_plate'],
                'vehicleModel'  => $row['vehicle_model'],
                'packages'      => max(1, (int) $row['package_count']),
                'weightKg'      => $weightKg,
                'podId'         => $row['pod_id'] !== null ? (int) $row['pod_id'] : null,
                'podType'       => $row['pod_type'],
                'podFilePath'   => $row['file_path']
            ];
        }, $rows);
    }

    // Validates, saves the image file, inserts POD, and marks order/stop completed
    public function submitPod(
        array $courier,
        int $orderId,
        string $podType,
        ?array $file
    ): array {
        if (!in_array($podType, self::POD_TYPES, true)) {
            throw new InvalidArgumentException(
                'Proof type must be signature or photo.', 422
            );
        }

        $this->validateImageFile($file, $podType);

        $storedRelativePath = null;

        $this->db->beginTransaction();

        try {
            $locked = $this->podDAO->lockOrderForPod(
                (int) $courier['user_id'],
                $orderId
            );

            if ($locked === null) {
                throw new DomainException(
                    'Active order not found for your account.', 404
                );
            }

            if ($locked['pod_id'] !== null || $locked['delivered_at'] !== null) {
                throw new DomainException(
                    'Proof of Delivery was already submitted for this order.', 409
                );
            }

            // Orders on RTO hold cannot be delivered (WP4)
            if ($locked['order_status'] === 'rto_hold') {
                throw new DomainException(
                    'Resolve the RTO hold before registering Proof of Delivery.', 409
                );
            }

            if ($locked['order_status'] !== 'in_progress' ||
                $locked['route_status'] !== 'in_progress') {
                throw new DomainException(
                    'Start the delivery on Active Route before registering Proof of Delivery.', 409
                );
            }

            // Actual weight must be confirmed before completing delivery (WP4)
            if ($locked['reweighed_at'] === null || $locked['real_weight_kg'] === null) {
                throw new DomainException(
                    'The actual weight must be confirmed before delivery.', 409
                );
            }

            $routeId = (int) $locked['route_id'];

            // Validate vehicle capacity using the remaining load after re-weighing (WP4)
            $this->validateRemainingLoad($courier, $routeId);

            // Store image on disk under public_html/uploads/pod
            $storedRelativePath = $this->storeImageFile(
                $file,
                'pod_order' . $orderId . '_' . $podType
            );

            $podId = $this->podDAO->create(
                $orderId,
                $routeId,
                $podType,
                $storedRelativePath
            );

            if (!$this->podDAO->markOrderCompleted($orderId)) {
                throw new DomainException(
                    'Could not update the order status to completed.', 409
                );
            }

            if (!$this->podDAO->markRouteStopDelivered($routeId, $orderId)) {
                throw new DomainException(
                    'Could not mark the route stop as delivered.', 409
                );
            }

            // If no undelivered stops remain in this route, complete the route too
            $routeCompleted = false;
            if ($this->podDAO->countRemainingStops($routeId) === 0) {
                $routeCompleted = $this->podDAO->markRouteCompleted($routeId);
            }

            $this->db->commit();

            return [
                'pod_id'          => $podId,
                'order_id'        => $orderId,
                'route_id'        => $routeId,
                'pod_type'        => $podType,
                'file_path'       => $storedRelativePath,
                'route_completed' => $routeCompleted
            ];

        } catch (Throwable $e) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            if ($storedRelativePath !== null) {
                $this->deleteStoredFile($storedRelativePath);
            }

            throw $e;
        }
    }

    // Checks whether the assigned vehicle can carry the remaining load (WP4)
    private function validateRemainingLoad(array $courier, int $routeId): void
    {
        $route = $this->routeDAO->getByIdForUpdate($routeId);

        if ($route === null || $route['vehicle_id'] === null) {
            throw new DomainException(
                'No vehicle is assigned to this route.', 409
            );
        }

        if ((int) $route['courier_id'] !== (int) $courier['user_id']) {
            throw new DomainException('Route not found.', 404);
        }

        $load = $this->routeService->totalLoad($this->routeDAO->getStops($routeId));

        foreach ($this->vehicleService->getCourierVehicles($courier) as $vehicle) {
            if ((int) $vehicle['vehicle_id'] !== (int) $route['vehicle_id']) {
                continue;
            }

            $problem = $this->routeService->vehicleProblem(
                $vehicle,
                $load['weight_kg'],
                $load['volume_m3']
            );

            if ($problem !== '') {
                throw new DomainException(
                    'Vehicle ' . $vehicle['license_plate'] . ' cannot be used: ' . $problem . '.', 422
                );
            }

            return;
        }

        throw new DomainException('Vehicle not found.', 404);
    }

    private function validateImageFile(?array $file, string $podType): void
    {
        $label = $podType === 'signature' ? 'Signature image' : 'Delivery photo';

        if ($file === null ||
            ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
            throw new InvalidArgumentException($label . ' is required.', 422);
        }

        if (($file['error'] ?? null) !== UPLOAD_ERR_OK) {
            throw new InvalidArgumentException($label . ' could not be uploaded.', 422);
        }

        $tmpPath = $file['tmp_name'] ?? '';
        if (!is_string($tmpPath) || !is_uploaded_file($tmpPath)) {
            throw new InvalidArgumentException('Invalid uploaded file.', 422);
        }

        $size = filesize($tmpPath);
        if ($size === false || $size <= 0 || $size > self::MAX_FILE_BYTES) {
            throw new InvalidArgumentException(
                $label . ' must be smaller than 5 MB.', 422
            );
        }

        $mime = (string) (new finfo(FILEINFO_MIME_TYPE))->file($tmpPath);
        if (!isset(self::ALLOWED_TYPES[$mime])) {
            throw new InvalidArgumentException(
                $label . ' must be a PNG, JPG or WEBP image.', 422
            );
        }

        $imageInfo = @getimagesize($tmpPath);
        if ($imageInfo === false || ($imageInfo['mime'] ?? '') !== $mime) {
            throw new InvalidArgumentException('Invalid image content.', 422);
        }
    }

    private function storeImageFile(array $file, string $prefix): string
    {
        $mime = (string) (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        $ext = self::ALLOWED_TYPES[$mime];
        $fileName = $prefix . '_' . bin2hex(random_bytes(8)) . '.' . $ext;

        $folder = dirname(__DIR__, 2) . '/public_html/uploads/pod';
        if (!is_dir($folder) && !mkdir($folder, 0775, true)) {
            throw new RuntimeException('POD upload folder is not available.');
        }

        $destination = $folder . '/' . $fileName;
        if (!move_uploaded_file($file['tmp_name'], $destination)) {
            throw new RuntimeException('Could not save the POD file.');
        }

        return 'uploads/pod/' . $fileName;
    }

    private function deleteStoredFile(string $relativePath): void
    {
        if (!str_starts_with($relativePath, 'uploads/pod/')) {
            return;
        }

        $fullPath = dirname(__DIR__, 2) . '/public_html/' . $relativePath;
        if (is_file($fullPath)) {
            @unlink($fullPath);
        }
    }
}