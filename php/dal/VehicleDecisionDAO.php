<?php

/*
 * VehicleDecisionDAO
 * Handles the history of Staff approval and disapproval
 * decisions about vehicles.
 */

require_once __DIR__ . '/Database.php';

class VehicleDecisionDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Retrieves the decision history of a vehicle
    public function getByVehicleId(int $vehicleId): array
    {
        $sql = "
            SELECT
                vd.decision_id,
                vd.vehicle_id,
                vd.decided_by,
                vd.previous_status,
                vd.decision,
                vd.justification,
                vd.decided_at,
                u.name AS decided_by_name
            FROM vehicle_decision vd
            INNER JOIN `user` u
                ON vd.decided_by = u.user_id
            WHERE vd.vehicle_id = ?
            ORDER BY vd.decided_at DESC,
                     vd.decision_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$vehicleId]);

        return $stmt->fetchAll();
    }

    // Records a new decision
    public function create(
        int $vehicleId,
        int $decidedBy,
        string $previousStatus,
        string $decision,
        string $justification
    ): int {

        $sql = "
            INSERT INTO vehicle_decision (
                vehicle_id,
                decided_by,
                previous_status,
                decision,
                justification
            )
            VALUES (?, ?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $vehicleId,
            $decidedBy,
            $previousStatus,
            $decision,
            $justification
        ]);

        return (int) $this->db->lastInsertId();
    }
}
