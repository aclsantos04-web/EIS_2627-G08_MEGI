<?php

/*
 * PublicStatsService
 * Business Logic Layer for public homepage statistics (no authentication required).
 */

require_once __DIR__ . '/../dal/PublicStatsDAO.php';

class PublicStatsService
{
    private PublicStatsDAO $publicStatsDAO;

    public function __construct()
    {
        $this->publicStatsDAO = new PublicStatsDAO();
    }

    public function getPublicStats(): array
    {
        $routesCompletedToday = $this->publicStatsDAO->getRoutesCompletedToday();
        $activeCouriers       = $this->publicStatsDAO->getActiveCouriersCount();
        $vehiclesByType       = $this->publicStatsDAO->getVehiclesByType();

        $totalApprovedVehicles = 0;
        foreach ($vehiclesByType as $item) {
            $totalApprovedVehicles += $item['count'];
        }

        return [
            'routesCompletedToday'  => $routesCompletedToday,
            'activeCouriers'        => $activeCouriers,
            'totalApprovedVehicles' => $totalApprovedVehicles,
            'vehiclesByType'        => $vehiclesByType,
            'date'                  => date('Y-m-d')
        ];
    }
}