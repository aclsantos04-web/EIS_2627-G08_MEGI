<?php

/*
 * AdminDashboardDAO
 * Data Access Layer for Admin Dashboard operational statistics and analytics charts.
 */

require_once __DIR__ . '/Database.php';

class AdminDashboardDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Counts active users per role, pending staff accounts, and couriers currently on an active route
    public function getUserStats(): array
    {
        $sqlUsers = "
            SELECT
                SUM(CASE WHEN role = 'client'  AND account_status = 'active'  THEN 1 ELSE 0 END) AS clients,
                SUM(CASE WHEN role = 'courier' AND account_status = 'active'  THEN 1 ELSE 0 END) AS couriers,
                SUM(CASE WHEN role = 'staff'   AND account_status = 'active'  THEN 1 ELSE 0 END) AS staff,
                SUM(CASE WHEN role = 'staff'   AND account_status = 'pending' THEN 1 ELSE 0 END) AS pending_staff
            FROM `user`
        ";

        $row = $this->db->query($sqlUsers)->fetch() ?: [];

        $sqlActiveCouriers = "
            SELECT COUNT(DISTINCT courier_id)
            FROM route
            WHERE status IN ('initiated', 'in_progress')
        ";
        $couriersOnRoute = (int) $this->db->query($sqlActiveCouriers)->fetchColumn();

        return [
            'clients'         => (int) ($row['clients'] ?? 0),
            'couriers'        => (int) ($row['couriers'] ?? 0),
            'couriersOnRoute' => $couriersOnRoute,
            'staff'           => (int) ($row['staff'] ?? 0),
            'pendingStaff'    => (int) ($row['pending_staff'] ?? 0)
        ];
    }

    // Counts routes by operational status from the route table
    public function getRouteStats(): array
    {
        $sql = "
            SELECT
                SUM(CASE WHEN status IN ('initiated', 'in_progress') THEN 1 ELSE 0 END) AS active_routes,
                SUM(CASE WHEN status = 'completed'                   THEN 1 ELSE 0 END) AS completed_routes
            FROM route
        ";

        $row = $this->db->query($sql)->fetch() ?: [];

        return [
            'active'    => (int) ($row['active_routes'] ?? 0),
            'completed' => (int) ($row['completed_routes'] ?? 0)
        ];
    }

    // Counts orders by exact status from the orders table
    public function getOrderStatusStats(): array
    {
        $sql = "
            SELECT
                SUM(CASE WHEN status = 'pending_payment' THEN 1 ELSE 0 END) AS pending_payment,
                SUM(CASE WHEN status = 'paid'            THEN 1 ELSE 0 END) AS paid,
                SUM(CASE WHEN status = 'initiated'       THEN 1 ELSE 0 END) AS initiated,
                SUM(CASE WHEN status = 'in_progress'     THEN 1 ELSE 0 END) AS in_progress,
                SUM(CASE WHEN status = 'rto_hold'        THEN 1 ELSE 0 END) AS rto_hold,
                SUM(CASE WHEN status = 'rto_expired'     THEN 1 ELSE 0 END) AS rto_expired,
                SUM(CASE WHEN status = 'completed'       THEN 1 ELSE 0 END) AS completed,
                SUM(CASE WHEN status = 'returned'        THEN 1 ELSE 0 END) AS returned,
                SUM(CASE WHEN status = 'cancelled'       THEN 1 ELSE 0 END) AS cancelled
            FROM orders
        ";

        $row = $this->db->query($sql)->fetch() ?: [];

        return [
            'pendingPayment' => (int) ($row['pending_payment'] ?? 0),
            'paid'           => (int) ($row['paid'] ?? 0),
            'initiated'      => (int) ($row['initiated'] ?? 0),
            'inProgress'     => (int) ($row['in_progress'] ?? 0),
            'rtoHold'        => (int) ($row['rto_hold'] ?? 0),
            'rtoExpired'     => (int) ($row['rto_expired'] ?? 0),
            'completed'      => (int) ($row['completed'] ?? 0),
            'returned'       => (int) ($row['returned'] ?? 0),
            'cancelled'      => (int) ($row['cancelled'] ?? 0)
        ];
    }

    // Delivery speed (days, hours, km/h) and RTO rate analytics
    public function getDeliveryAndRtoAnalytics(): array
    {
        $sqlSpeed = "
            SELECT
                COUNT(*) AS completed_count,
                AVG(
                    TIMESTAMPDIFF(SECOND, COALESCE(paid_at, created_at), completed_at) / 86400.0
                ) AS avg_days,
                AVG(
                    TIMESTAMPDIFF(SECOND, COALESCE(paid_at, created_at), completed_at) / 3600.0
                ) AS avg_hours,
                AVG(
                    CASE
                        WHEN TIMESTAMPDIFF(SECOND, COALESCE(paid_at, created_at), completed_at) > 0
                        THEN distance_km / (TIMESTAMPDIFF(SECOND, COALESCE(paid_at, created_at), completed_at) / 3600.0)
                        ELSE NULL
                    END
                ) AS avg_speed_kmh
            FROM orders
            WHERE status = 'completed'
              AND completed_at IS NOT NULL
        ";

        $speedRow = $this->db->query($sqlSpeed)->fetch() ?: [];

        $sqlRto = "
            SELECT
                COUNT(*) AS eligible_orders,
                SUM(CASE WHEN status IN ('rto_hold', 'returned') OR rto_extra_fee IS NOT NULL THEN 1 ELSE 0 END) AS rto_orders,
                SUM(CASE WHEN status = 'rto_hold' THEN 1 ELSE 0 END) AS rto_hold_count,
                SUM(CASE WHEN status = 'rto_expired' THEN 1 ELSE 0 END) AS rto_expired_count,
                SUM(CASE WHEN status = 'returned' THEN 1 ELSE 0 END) AS returned_count
            FROM orders
            WHERE status <> 'pending_payment'
        ";

        $rtoRow = $this->db->query($sqlRto)->fetch() ?: [];

        $eligibleOrders = (int) ($rtoRow['eligible_orders'] ?? 0);
        $rtoOrders      = (int) ($rtoRow['rto_orders'] ?? 0);
        $rtoRate        = $eligibleOrders > 0 ? ($rtoOrders / $eligibleOrders) : 0.0;

        return [
            'completedCount' => (int) ($speedRow['completed_count'] ?? 0),
            'avgDays'        => max(0.0, (float) ($speedRow['avg_days'] ?? 0)),
            'avgHours'       => max(0.0, (float) ($speedRow['avg_hours'] ?? 0)),
            'avgSpeedKmh'    => max(0.0, (float) ($speedRow['avg_speed_kmh'] ?? 0)),
            'eligibleOrders' => $eligibleOrders,
            'rtoOrders'      => $rtoOrders,
            'rtoHoldCount'   => (int) ($rtoRow['rto_hold_count'] ?? 0),
            'rtoExpiredCount' => (int) ($rtoRow['rto_expired_count'] ?? 0),
            'returnedCount'  => (int) ($rtoRow['returned_count'] ?? 0),
            'rtoRate'        => $rtoRate
        ];
    }

    // Approved vehicles grouped by vehicle_type
    public function getVehiclesByType(): array
    {
        $sql = "
            SELECT
                vt.type_id,
                vt.type_name,
                COUNT(v.vehicle_id) AS vehicle_count
            FROM vehicle_type vt
            LEFT JOIN vehicle v
                ON v.type_id = vt.type_id
               AND v.approval_status = 'approved'
            GROUP BY vt.type_id, vt.type_name
            ORDER BY vt.type_id ASC
        ";

        $rows = $this->db->query($sql)->fetchAll();
        $result = [];

        foreach ($rows as $row) {
            $result[] = [
                'typeId'   => (int) $row['type_id'],
                'typeName' => $row['type_name'],
                'count'    => (int) $row['vehicle_count']
            ];
        }

        return $result;
    }

    // Monthly revenue (current month + last 6 months trend) from succeeded payments
    public function getRevenueStats(): array
    {
        $sqlSummary = "
            SELECT
                COALESCE(SUM(CASE
                    WHEN YEAR(COALESCE(paid_at, created_at)) = YEAR(CURDATE())
                     AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURDATE())
                    THEN amount ELSE 0
                END), 0) AS monthly_total,
                COALESCE(SUM(CASE
                    WHEN YEAR(COALESCE(paid_at, created_at)) = YEAR(CURDATE())
                     AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURDATE())
                     AND purpose = 'order'
                    THEN amount ELSE 0
                END), 0) AS monthly_orders,
                COALESCE(SUM(CASE
                    WHEN YEAR(COALESCE(paid_at, created_at)) = YEAR(CURDATE())
                     AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURDATE())
                     AND purpose = 'rto_adjustment'
                    THEN amount ELSE 0
                END), 0) AS monthly_rto,
                COALESCE(SUM(amount), 0) AS all_time_total
            FROM payment
            WHERE status = 'succeeded'
        ";

        $summary = $this->db->query($sqlSummary)->fetch() ?: [];

        $sqlTrend = "
            SELECT
                DATE_FORMAT(COALESCE(paid_at, created_at), '%Y-%m') AS ym,
                COALESCE(SUM(amount), 0) AS total_amount
            FROM payment
            WHERE status = 'succeeded'
              AND COALESCE(paid_at, created_at) >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 5 MONTH), '%Y-%m-01')
            GROUP BY ym
            ORDER BY ym ASC
        ";

        $rows = $this->db->query($sqlTrend)->fetchAll();
        $byMonth = [];
        foreach ($rows as $row) {
            $byMonth[$row['ym']] = (float) $row['total_amount'];
        }

        $trend = [];
        for ($i = 5; $i >= 0; $i--) {
            $ts    = strtotime("-{$i} months");
            $ym    = date('Y-m', $ts);
            $label = date('M Y', $ts);
            $trend[] = [
                'month'   => $label,
                'revenue' => round($byMonth[$ym] ?? 0.0, 2)
            ];
        }

        return [
            'currentMonthTotal'  => round((float) ($summary['monthly_total'] ?? 0), 2),
            'currentMonthOrders' => round((float) ($summary['monthly_orders'] ?? 0), 2),
            'currentMonthRto'    => round((float) ($summary['monthly_rto'] ?? 0), 2),
            'allTimeTotal'       => round((float) ($summary['all_time_total'] ?? 0), 2),
            'lastSixMonths'      => $trend
        ];
    }

    // Orders created across the last 4 weeks
    public function getOrdersLastFourWeeks(): array
    {
        $sql = "
            SELECT
                FLOOR(DATEDIFF(CURDATE(), DATE(created_at)) / 7) AS weeks_ago,
                COUNT(*) AS order_count
            FROM orders
            WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 27 DAY)
            GROUP BY weeks_ago
        ";

        $rows = $this->db->query($sql)->fetchAll();
        $countsByWeeksAgo = [];

        foreach ($rows as $row) {
            $countsByWeeksAgo[(int) $row['weeks_ago']] = (int) $row['order_count'];
        }

        $result = [];
        for ($i = 3; $i >= 0; $i--) {
            $weekNumber = 4 - $i;
            $result[] = [
                'week'   => 'W' . $weekNumber,
                'orders' => $countsByWeeksAgo[$i] ?? 0
            ];
        }

        return $result;
    }

    // Active validated vehicle documents expired or expiring within 3 days
    public function getExpiringDocumentsStats(): array
    {
        $sql = "
            SELECT
                SUM(CASE WHEN active_doc.doc_type = 'insurance'  THEN 1 ELSE 0 END) AS insurance_count,
                SUM(CASE WHEN active_doc.doc_type = 'inspection' THEN 1 ELSE 0 END) AS inspection_count
            FROM (
                SELECT
                    vd.vehicle_id,
                    vd.doc_type,
                    MAX(vd.expiry_date) AS current_expiry
                FROM vehicle_document vd
                INNER JOIN vehicle v
                    ON v.vehicle_id = vd.vehicle_id
                WHERE vd.review_status = 'validated'
                  AND v.approval_status = 'approved'
                GROUP BY vd.vehicle_id, vd.doc_type
            ) AS active_doc
            WHERE active_doc.current_expiry <= DATE_ADD(CURDATE(), INTERVAL 3 DAY)
        ";

        $row = $this->db->query($sql)->fetch() ?: [];

        return [
            'insurance'  => (int) ($row['insurance_count'] ?? 0),
            'inspection' => (int) ($row['inspection_count'] ?? 0)
        ];
    }

    // Average weight load utilization across routes with an assigned vehicle
    public function getAverageLoadUtilization(): float
    {
        $sql = "
            SELECT
                AVG(route_load.utilization) AS avg_utilization
            FROM (
                SELECT
                    r.route_id,
                    LEAST(
                        1.0,
                        COALESCE(SUM(COALESCE(o.real_weight_kg, o.declared_weight_kg)), 0) / v.max_weight_kg
                    ) AS utilization
                FROM route r
                INNER JOIN vehicle v
                    ON v.vehicle_id = r.vehicle_id
                LEFT JOIN route_stop rs
                    ON rs.route_id = r.route_id
                LEFT JOIN orders o
                    ON o.order_id = rs.order_id
                   AND o.status NOT IN ('cancelled', 'rto_expired')
                WHERE r.vehicle_id IS NOT NULL
                  AND r.status IN ('initiated', 'in_progress', 'completed')
                  AND v.max_weight_kg > 0
                GROUP BY r.route_id, v.max_weight_kg
            ) AS route_load
        ";

        $value = $this->db->query($sql)->fetchColumn();

        return $value !== false && $value !== null ? max(0.0, (float) $value) : 0.0;
    }
}