<?php

/*
 * AdminDashboardService
 * Business Logic Layer for assembling real-time Admin Dashboard KPIs and analytics data.
 */

require_once __DIR__ . '/../dal/AdminDashboardDAO.php';

class AdminDashboardService
{
    private AdminDashboardDAO $dashboardDAO;

    public function __construct()
    {
        $this->dashboardDAO = new AdminDashboardDAO();
    }

    public function getDashboardSummary(): array
    {
        $users             = $this->dashboardDAO->getUserStats();
        $routes            = $this->dashboardDAO->getRouteStats();
        $orders            = $this->dashboardDAO->getOrderStatusStats();
        $analytics         = $this->dashboardDAO->getDeliveryAndRtoAnalytics();
        $vehiclesByType    = $this->dashboardDAO->getVehiclesByType();
        $revenue           = $this->dashboardDAO->getRevenueStats();
        $ordersPerWeek     = $this->dashboardDAO->getOrdersLastFourWeeks();
        $expiringDocuments = $this->dashboardDAO->getExpiringDocumentsStats();
        $averageLoad       = $this->dashboardDAO->getAverageLoadUtilization();

        return [
            'periodLabel'         => 'Overview as of ' . date('F Y'),
            'users'               => $users,
            'routes'              => $routes,
            'orders'              => $orders,
            'analytics'           => [
                'completedCount' => $analytics['completedCount'],
                'avgDays'        => round($analytics['avgDays'], 1),
                'avgHours'       => round($analytics['avgHours'], 1),
                'avgSpeedKmh'    => round($analytics['avgSpeedKmh'], 1),
                'eligibleOrders' => $analytics['eligibleOrders'],
                'rtoOrders'      => $analytics['rtoOrders'],
                'rtoHoldCount'   => $analytics['rtoHoldCount'],
                'rtoExpiredCount' => $analytics['rtoExpiredCount'],
                'returnedCount'  => $analytics['returnedCount'],
                'rtoRate'        => round($analytics['rtoRate'], 4)
            ],
            'vehiclesByType'      => $vehiclesByType,
            'revenue'             => $revenue,
            'ordersPerWeek'       => $ordersPerWeek,
            'expiringDocuments'   => $expiringDocuments,
            'averageLoad'         => round($averageLoad, 4)
        ];
    }
}