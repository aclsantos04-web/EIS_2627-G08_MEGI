<?php

/*
 * RoutePoolingService (WP2 — Route Pooling & Merging)
 * A courier combines several orders that dispatch offered them (WP3)
 * into one route (1 route : N orders).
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


    // Everything the Available Orders page needs:
    // the orders that can be pooled, and the courier's vehicles
    public function getBuilderData(array $courier): array
    {
        // Only the orders dispatch offered to this courier (WP3)
        $orders = $this->routeService->getAvailableOrders($courier);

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
            // Start of the route, used to suggest the shortest stop order
            'courier_position' => $this->routeDAO->getLastDropOff((int) $courier['user_id']),
            'dispatch_required' => RouteService::REQUIRE_DISPATCH_PROPOSAL,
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
