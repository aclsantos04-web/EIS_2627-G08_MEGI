<?php

/*
 * VehicleDAO
 * Handles database operations related to vehicles and vehicle types.
 */

require_once __DIR__ . '/Database.php';

class VehicleDAO
{
    private PDO $db;

    // Columns returned for every vehicle, with its type and courier names
    private const SELECT_VEHICLE = "
        SELECT
            v.vehicle_id,
            v.courier_id,
            u.name AS courier_name,
            u.username AS courier_username,
            v.type_id,
            vt.type_name,
            vt.max_weight_kg AS type_max_weight_kg,
            vt.max_vol_m3 AS type_max_vol_m3,
            v.license_plate,
            v.model,
            v.max_weight_kg,
            v.max_vol_m3,
            v.approval_status,
            v.approved_by,
            a.name AS approved_by_name,
            v.approved_at,
            v.created_at
        FROM vehicle v
        INNER JOIN vehicle_type vt
            ON v.type_id = vt.type_id
        INNER JOIN `user` u
            ON v.courier_id = u.user_id
        LEFT JOIN `user` a
            ON v.approved_by = a.user_id
    ";

    public function __construct()
    {
        $this->db = Database::getConnection();
    }


    /* ---------- Vehicle types ---------- */

    // Retrieves all vehicle types with their capacity limits
    public function getTypes(): array
    {
        $sql = "
            SELECT type_id, type_name, max_weight_kg, max_vol_m3
            FROM vehicle_type
            ORDER BY max_weight_kg
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute();

        return $stmt->fetchAll();
    }


    // Retrieves one vehicle type
    public function getTypeById(int $typeId): ?array
    {
        $sql = "
            SELECT type_id, type_name, max_weight_kg, max_vol_m3
            FROM vehicle_type
            WHERE type_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$typeId]);

        $type = $stmt->fetch();

        return $type ?: null;
    }


    /* ---------- Reading vehicles ---------- */

    // Retrieves a specific vehicle by ID
    public function getById(int $vehicleId): ?array
    {
        $sql = self::SELECT_VEHICLE . "
            WHERE v.vehicle_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$vehicleId]);

        $vehicle = $stmt->fetch();

        return $vehicle ?: null;
    }


    // Locks a vehicle row while a decision is being made (use inside a transaction)
    public function getByIdForUpdate(int $vehicleId): ?array
    {
        $sql = "
            SELECT *
            FROM vehicle
            WHERE vehicle_id = ?
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$vehicleId]);

        $vehicle = $stmt->fetch();

        return $vehicle ?: null;
    }


    // Retrieves all vehicles of one courier
    public function getByCourier(int $courierId): array
    {
        $sql = self::SELECT_VEHICLE . "
            WHERE v.courier_id = ?
            ORDER BY v.created_at DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        return $stmt->fetchAll();
    }


    // Retrieves the approved vehicles of one courier (used to build routes)
    public function getApprovedByCourier(int $courierId): array
    {
        $sql = self::SELECT_VEHICLE . "
            WHERE v.courier_id = ?
              AND v.approval_status = 'approved'
            ORDER BY v.max_weight_kg DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$courierId]);

        return $stmt->fetchAll();
    }


    // Retrieves every vehicle for Staff, optionally filtered by approval status
    public function getAll(?string $status = null): array
    {
        $sql = self::SELECT_VEHICLE;
        $params = [];

        if ($status !== null) {
            $sql .= " WHERE v.approval_status = ?";
            $params[] = $status;
        }

        // Pending vehicles first, then the newest
        $sql .= "
            ORDER BY v.approval_status = 'pending' DESC,
                     v.created_at DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);

        return $stmt->fetchAll();
    }


    // Checks whether a license plate is already registered
    public function plateExists(string $licensePlate): bool
    {
        $sql = "
            SELECT 1
            FROM vehicle
            WHERE license_plate = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$licensePlate]);

        return $stmt->fetchColumn() !== false;
    }


    // Checks whether the vehicle is on a route that has not finished yet
    public function hasActiveRoute(int $vehicleId): bool
    {
        $sql = "
            SELECT 1
            FROM route
            WHERE vehicle_id = ?
              AND status IN ('initiated', 'in_progress')
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$vehicleId]);

        return $stmt->fetchColumn() !== false;
    }


    /* ---------- Writing vehicles ---------- */

    // Registers a new vehicle as pending and returns its ID
    public function create(
        int $courierId,
        int $typeId,
        string $licensePlate,
        string $model,
        float $maxWeightKg,
        float $maxVolM3
    ): int {

        $sql = "
            INSERT INTO vehicle (
                courier_id,
                type_id,
                license_plate,
                model,
                max_weight_kg,
                max_vol_m3,
                approval_status
            )
            VALUES (?, ?, ?, ?, ?, ?, 'pending')
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $courierId,
            $typeId,
            $licensePlate,
            $model,
            $maxWeightKg,
            $maxVolM3
        ]);

        return (int) $this->db->lastInsertId();
    }


    // Sends a disapproved vehicle back to Staff (the courier sent new documents)
    public function resetToPending(int $vehicleId): bool
    {
        $sql = "
            UPDATE vehicle
            SET approval_status = 'pending',
                approved_by = NULL,
                approved_at = NULL
            WHERE vehicle_id = ?
              AND approval_status = 'disapproved'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$vehicleId]);

        return $stmt->rowCount() === 1;
    }


    // Changes the approval status, only if it is still the expected one
    public function updateApprovalStatus(
        int $vehicleId,
        string $previousStatus,
        string $newStatus,
        int $staffId
    ): bool {

        $sql = "
            UPDATE vehicle
            SET approval_status = ?,
                approved_by = ?,
                approved_at = CURRENT_TIMESTAMP
            WHERE vehicle_id = ?
              AND approval_status = ?
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $newStatus,
            $staffId,
            $vehicleId,
            $previousStatus
        ]);

        return $stmt->rowCount() === 1;
    }
}
