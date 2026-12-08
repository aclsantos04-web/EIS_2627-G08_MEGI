<?php

/*
 * PublicStatsDAO
 * Data Access Layer for unauthenticated public homepage statistics:
 * - Routes completed today
 * - Active couriers count
 * - Approved vehicles grouped by vehicle type
 */

require_once __DIR__ . '/Database.php';

class PublicStatsDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Counts routes completed on the current date
    public function getRoutesCompletedToday(): int
    {
        $sql = "
            SELECT COUNT(*)
            FROM route
            WHERE status = 'completed'
              AND DATE(COALESCE(completed_at, accepted_at)) = CURDATE()
        ";

        return (int) $this->db->query($sql)->fetchColumn();
    }

    // Counts active courier accounts
    public function getActiveCouriersCount(): int
    {
        $sql = "
            SELECT COUNT(*)
            FROM `user`
            WHERE role = 'courier'
              AND account_status = 'active'
        ";

        return (int) $this->db->query($sql)->fetchColumn();
    }

    // Counts approved vehicles grouped by vehicle_type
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
}