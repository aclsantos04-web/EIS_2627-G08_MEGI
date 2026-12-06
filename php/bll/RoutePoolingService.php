<?php

/*
 * RoutePoolingService (WP2 — Route Pooling & Merging)
 * A courier combines several paid orders into one route (1 route : N orders).
 * The server checks that the total weight (kg) and volume (m³) of the
 * chosen orders fit the chosen vehicle before the route is created.
 */

require_once __DIR__ . '/../dal/RouteDAO.php';
require_once __DIR__ . '/RouteService.php';
require_once __DIR__ . '/VehicleService.php';

class RoutePoolingService
{
    // Most orders one route may combine (keeps the map and OSRM request small)
    public const MAX_ORDERS = 10;

    private RouteDAO $routeDAO;
    private RouteService $routeService;
    private VehicleService $vehicleService;

    public function __construct()
    {
        $this->routeDAO = new RouteDAO();
        $this->routeService = new RouteService();
        $this->vehicleService = new VehicleService();
    }


    // Everything the Route Builder page needs:
    // the orders that can be pooled, and the courier's vehicles
    public function getBuilderData(array $courier): array
    {
        $orders = array_map(function (array $order): array {
            return [
                'order_id' => (int) $order['order_id'],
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
                'notes' => $order['notes']
            ];
        }, $this->routeDAO->getAvailableOrders());

        // A vehicle can be chosen if it is approved with valid documents;
        // whether it is big enough depends on the orders picked
        $vehicles = [];
        foreach ($this->vehicleService->getCourierVehicles($courier) as $vehicle) {
            $vehicles[] = [
                'vehicle_id' => $vehicle['vehicle_id'],
                'license_plate' => $vehicle['license_plate'],
                'model' => $vehicle['model'],
                'type_name' => $vehicle['type_name'],
                'max_weight_kg' => $vehicle['max_weight_kg'],
                'max_vol_m3' => $vehicle['max_vol_m3'],
                // checked with an empty load: only approval and documents
                'problem' => $this->routeService->vehicleProblem($vehicle, 0, 0)
            ];
        }

        return [
            'has_active_route' => $this->routeDAO->courierHasActiveRoute((int) $courier['user_id']),
            'max_orders' => self::MAX_ORDERS,
            'orders' => $orders,
            'vehicles' => $vehicles
        ];
    }


    // Creates the pooled route. The stops keep the order of $orderIds.
    public function buildRoute(array $courier, array $orderIds, int $vehicleId): array
    {
        $orderIds = array_values(array_unique(array_map('intval', $orderIds)));

        if (count($orderIds) === 0) {
            throw new InvalidArgumentException('Choose at least one order.', 422);
        }

        if (count($orderIds) > self::MAX_ORDERS) {
            throw new InvalidArgumentException(
                'A route can combine at most ' . self::MAX_ORDERS . ' orders.', 422
            );
        }

        // createRoute() locks the orders, checks they are still available,
        // adds up their weight and volume and refuses the route if the
        // vehicle can't carry it — all inside one transaction
        return $this->routeService->createRoute($courier, $orderIds, $vehicleId);
    }
}
