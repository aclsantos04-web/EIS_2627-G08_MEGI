<?php

/*
 * CsvDAO
 * Data Access Layer for CSV Export and Import of Users, Staff, Vehicles, and Orders.
 */

require_once __DIR__ . '/Database.php';

class CsvDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function beginTransaction(): void
    {
        if (!$this->db->inTransaction()) {
            $this->db->beginTransaction();
        }
    }

    public function commit(): void
    {
        if ($this->db->inTransaction()) {
            $this->db->commit();
        }
    }

    public function rollBack(): void
    {
        if ($this->db->inTransaction()) {
            $this->db->rollBack();
        }
    }

    /* =========================================================
       EXPORT QUERIES
       ========================================================= */

    public function exportUsers(): array
    {
        $sql = "
            SELECT
                user_id,
                username,
                email,
                name,
                COALESCE(phone, '') AS phone,
                COALESCE(nif, '')   AS nif,
                role,
                account_status,
                created_at
            FROM `user`
            WHERE role IN ('client', 'courier')
            ORDER BY user_id ASC
        ";

        return $this->db->query($sql)->fetchAll(PDO::FETCH_ASSOC);
    }

    public function exportStaff(): array
    {
        $sql = "
            SELECT
                user_id,
                username,
                email,
                name,
                COALESCE(phone, '') AS phone,
                COALESCE(nif, '')   AS nif,
                role,
                account_status,
                created_at
            FROM `user`
            WHERE role = 'staff'
            ORDER BY user_id ASC
        ";

        return $this->db->query($sql)->fetchAll(PDO::FETCH_ASSOC);
    }

    public function exportVehicles(): array
    {
        $sql = "
            SELECT
                v.vehicle_id,
                u.username          AS courier_username,
                vt.type_name        AS vehicle_type,
                v.license_plate,
                v.model,
                v.max_weight_kg,
                v.max_vol_m3,
                v.approval_status,
                v.created_at
            FROM vehicle v
            INNER JOIN `user` u
                ON u.user_id = v.courier_id
            INNER JOIN vehicle_type vt
                ON vt.type_id = v.type_id
            ORDER BY v.vehicle_id ASC
        ";

        return $this->db->query($sql)->fetchAll(PDO::FETCH_ASSOC);
    }

    public function exportOrders(): array
    {
        $sql = "
            SELECT
                o.order_id,
                u.username              AS client_username,
                dt.name                 AS delivery_type,
                o.origin_address,
                o.origin_lat,
                o.origin_long,
                o.dest_address,
                o.dest_lat,
                o.dest_long,
                o.distance_km,
                o.declared_weight_kg,
                o.declared_volume_m3,
                o.price,
                o.status,
                COALESCE(o.notes, '')   AS notes,
                o.created_at
            FROM orders o
            INNER JOIN `user` u
                ON u.user_id = o.client_id
            INNER JOIN delivery_type dt
                ON dt.dtype_id = o.dtype_id
            ORDER BY o.order_id ASC
        ";

        return $this->db->query($sql)->fetchAll(PDO::FETCH_ASSOC);
    }

    /* =========================================================
       LOOKUP & UPSERT HELPERS FOR IMPORT
       ========================================================= */

    public function findUserByUsernameOrEmail(string $username, string $email): ?array
    {
        $stmt = $this->db->prepare("
            SELECT user_id, username, email, role, account_status
            FROM `user`
            WHERE username = :username OR email = :email
            LIMIT 1
        ");
        $stmt->execute([
            ':username' => $username,
            ':email'    => $email
        ]);

        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ?: null;
    }

    public function nifExistsForOtherUser(string $nif, ?int $excludeUserId = null): bool
    {
        if ($excludeUserId !== null) {
            $stmt = $this->db->prepare("
                SELECT 1 FROM `user` WHERE nif = :nif AND user_id <> :uid LIMIT 1
            ");
            $stmt->execute([':nif' => $nif, ':uid' => $excludeUserId]);
        } else {
            $stmt = $this->db->prepare("
                SELECT 1 FROM `user` WHERE nif = :nif LIMIT 1
            ");
            $stmt->execute([':nif' => $nif]);
        }

        return (bool) $stmt->fetchColumn();
    }

    public function upsertUser(array $data): string
    {
        $existing = $this->findUserByUsernameOrEmail($data['username'], $data['email']);

        if ($existing !== null) {
            if (!empty($data['nif']) && $this->nifExistsForOtherUser($data['nif'], (int) $existing['user_id'])) {
                throw new InvalidArgumentException("NIF '{$data['nif']}' is already assigned to another account.");
            }

            if (!empty($data['password_hash'])) {
                $stmt = $this->db->prepare("
                    UPDATE `user`
                    SET username       = :username,
                        email          = :email,
                        name           = :name,
                        phone          = :phone,
                        nif            = :nif,
                        role           = :role,
                        account_status = :status,
                        password_hash  = :password_hash
                    WHERE user_id = :user_id
                ");
                $stmt->execute([
                    ':username'      => $data['username'],
                    ':email'         => $data['email'],
                    ':name'          => $data['name'],
                    ':phone'         => $data['phone'],
                    ':nif'           => $data['nif'],
                    ':role'          => $data['role'],
                    ':status'        => $data['account_status'],
                    ':password_hash' => $data['password_hash'],
                    ':user_id'       => (int) $existing['user_id']
                ]);
            } else {
                $stmt = $this->db->prepare("
                    UPDATE `user`
                    SET username       = :username,
                        email          = :email,
                        name           = :name,
                        phone          = :phone,
                        nif            = :nif,
                        role           = :role,
                        account_status = :status
                    WHERE user_id = :user_id
                ");
                $stmt->execute([
                    ':username' => $data['username'],
                    ':email'    => $data['email'],
                    ':name'     => $data['name'],
                    ':phone'    => $data['phone'],
                    ':nif'      => $data['nif'],
                    ':role'     => $data['role'],
                    ':status'   => $data['account_status'],
                    ':user_id'  => (int) $existing['user_id']
                ]);
            }

            return 'updated';
        }

        if (!empty($data['nif']) && $this->nifExistsForOtherUser($data['nif'], null)) {
            throw new InvalidArgumentException("NIF '{$data['nif']}' is already assigned to another account.");
        }

        $stmt = $this->db->prepare("
            INSERT INTO `user` (username, password_hash, email, name, phone, nif, role, account_status)
            VALUES (:username, :password_hash, :email, :name, :phone, :nif, :role, :status)
        ");
        $stmt->execute([
            ':username'      => $data['username'],
            ':password_hash' => $data['password_hash'],
            ':email'         => $data['email'],
            ':name'          => $data['name'],
            ':phone'         => $data['phone'],
            ':nif'           => $data['nif'],
            ':role'          => $data['role'],
            ':status'        => $data['account_status']
        ]);

        return 'inserted';
    }

    public function findCourierId(string $identifier): ?int
    {
        $stmt = $this->db->prepare("
            SELECT user_id
            FROM `user`
            WHERE role = 'courier'
              AND (username = :ident1 OR email = :ident2 OR CAST(user_id AS CHAR) = :ident3)
            LIMIT 1
        ");
        // Each placeholder used once: real prepared statements (no emulation)
        // do not accept the same named placeholder twice
        $stmt->execute([':ident1' => $identifier, ':ident2' => $identifier, ':ident3' => $identifier]);
        $id = $stmt->fetchColumn();

        return $id !== false ? (int) $id : null;
    }

    public function findClientId(string $identifier): ?int
    {
        $stmt = $this->db->prepare("
            SELECT user_id
            FROM `user`
            WHERE role = 'client'
              AND (username = :ident1 OR email = :ident2 OR CAST(user_id AS CHAR) = :ident3)
            LIMIT 1
        ");
        // Each placeholder used once: real prepared statements (no emulation)
        // do not accept the same named placeholder twice
        $stmt->execute([':ident1' => $identifier, ':ident2' => $identifier, ':ident3' => $identifier]);
        $id = $stmt->fetchColumn();

        return $id !== false ? (int) $id : null;
    }

    public function findVehicleType(string $identifier): ?array
    {
        $stmt = $this->db->prepare("
            SELECT type_id, type_name, max_weight_kg, max_vol_m3
            FROM vehicle_type
            WHERE LOWER(type_name) = LOWER(:ident1)
               OR CAST(type_id AS CHAR) = :ident2
            LIMIT 1
        ");
        $stmt->execute([':ident1' => $identifier, ':ident2' => $identifier]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return $row ?: null;
    }

    public function findVehicleByPlate(string $licensePlate): ?array
    {
        $stmt = $this->db->prepare("
            SELECT vehicle_id, license_plate
            FROM vehicle
            WHERE UPPER(license_plate) = UPPER(:plate)
            LIMIT 1
        ");
        $stmt->execute([':plate' => $licensePlate]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return $row ?: null;
    }

    public function upsertVehicle(array $data, int $adminUserId): string
    {
        $existing = $this->findVehicleByPlate($data['license_plate']);
        $approvedBy = $data['approval_status'] !== 'pending' ? $adminUserId : null;
        $approvedAt = $data['approval_status'] !== 'pending' ? date('Y-m-d H:i:s') : null;

        if ($existing !== null) {
            $stmt = $this->db->prepare("
                UPDATE vehicle
                SET courier_id      = :courier_id,
                    type_id         = :type_id,
                    model           = :model,
                    max_weight_kg   = :max_weight_kg,
                    max_vol_m3      = :max_vol_m3,
                    approval_status = :approval_status,
                    approved_by     = :approved_by,
                    approved_at     = :approved_at
                WHERE vehicle_id = :vehicle_id
            ");
            $stmt->execute([
                ':courier_id'      => $data['courier_id'],
                ':type_id'         => $data['type_id'],
                ':model'           => $data['model'],
                ':max_weight_kg'   => $data['max_weight_kg'],
                ':max_vol_m3'      => $data['max_vol_m3'],
                ':approval_status' => $data['approval_status'],
                ':approved_by'     => $approvedBy,
                ':approved_at'     => $approvedAt,
                ':vehicle_id'      => (int) $existing['vehicle_id']
            ]);

            return 'updated';
        }

        $stmt = $this->db->prepare("
            INSERT INTO vehicle (
                courier_id, type_id, license_plate, model,
                max_weight_kg, max_vol_m3, approval_status, approved_by, approved_at
            )
            VALUES (
                :courier_id, :type_id, :license_plate, :model,
                :max_weight_kg, :max_vol_m3, :approval_status, :approved_by, :approved_at
            )
        ");
        $stmt->execute([
            ':courier_id'      => $data['courier_id'],
            ':type_id'         => $data['type_id'],
            ':license_plate'   => $data['license_plate'],
            ':model'           => $data['model'],
            ':max_weight_kg'   => $data['max_weight_kg'],
            ':max_vol_m3'      => $data['max_vol_m3'],
            ':approval_status' => $data['approval_status'],
            ':approved_by'     => $approvedBy,
            ':approved_at'     => $approvedAt
        ]);

        return 'inserted';
    }

    public function findDeliveryType(string $identifier): ?array
    {
        if ($identifier === '') {
            $row = $this->db->query("
                SELECT dtype_id, name, price_multiplier
                FROM delivery_type
                ORDER BY dtype_id ASC
                LIMIT 1
            ")->fetch(PDO::FETCH_ASSOC);

            return $row ?: null;
        }

        $stmt = $this->db->prepare("
            SELECT dtype_id, name, price_multiplier
            FROM delivery_type
            WHERE LOWER(name) = LOWER(:ident1)
               OR CAST(dtype_id AS CHAR) = :ident2
            LIMIT 1
        ");
        $stmt->execute([':ident1' => $identifier, ':ident2' => $identifier]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return $row ?: null;
    }

    public function getActiveTariff(): ?array
    {
        $row = $this->db->query("
            SELECT tariff_id, base_fee, rate_km, rate_kg, volumetric_factor
            FROM tariff
            WHERE valid_to IS NULL
            ORDER BY tariff_id DESC
            LIMIT 1
        ")->fetch(PDO::FETCH_ASSOC);

        if ($row) {
            return $row;
        }

        $fallback = $this->db->query("
            SELECT tariff_id, base_fee, rate_km, rate_kg, volumetric_factor
            FROM tariff
            ORDER BY tariff_id DESC
            LIMIT 1
        ")->fetch(PDO::FETCH_ASSOC);

        return $fallback ?: null;
    }

    public function orderExists(int $orderId): bool
    {
        $stmt = $this->db->prepare("SELECT 1 FROM orders WHERE order_id = ?");
        $stmt->execute([$orderId]);

        return $stmt->fetchColumn() !== false;
    }

    public function insertOrder(array $data): string
    {
        $paidStatuses = ['paid', 'initiated', 'in_progress', 'rto_hold', 'completed', 'returned'];
        $paidAt = in_array($data['status'], $paidStatuses, true) ? date('Y-m-d H:i:s') : null;
        $completedAt = $data['status'] === 'completed' ? date('Y-m-d H:i:s') : null;

        $stmt = $this->db->prepare("
            INSERT INTO orders (
                client_id, dtype_id, tariff_id,
                origin_address, origin_lat, origin_long,
                dest_address, dest_lat, dest_long,
                distance_km, declared_weight_kg, declared_volume_m3,
                price, notes, status, paid_at, completed_at
            )
            VALUES (
                :client_id, :dtype_id, :tariff_id,
                :origin_address, :origin_lat, :origin_long,
                :dest_address, :dest_lat, :dest_long,
                :distance_km, :declared_weight_kg, :declared_volume_m3,
                :price, :notes, :status, :paid_at, :completed_at
            )
        ");

        $stmt->execute([
            ':client_id'          => $data['client_id'],
            ':dtype_id'           => $data['dtype_id'],
            ':tariff_id'          => $data['tariff_id'],
            ':origin_address'     => $data['origin_address'],
            ':origin_lat'         => $data['origin_lat'],
            ':origin_long'        => $data['origin_long'],
            ':dest_address'       => $data['dest_address'],
            ':dest_lat'           => $data['dest_lat'],
            ':dest_long'          => $data['dest_long'],
            ':distance_km'        => $data['distance_km'],
            ':declared_weight_kg' => $data['declared_weight_kg'],
            ':declared_volume_m3' => $data['declared_volume_m3'],
            ':price'              => $data['price'],
            ':notes'              => $data['notes'],
            ':status'             => $data['status'],
            ':paid_at'            => $paidAt,
            ':completed_at'       => $completedAt
        ]);

        return 'inserted';
    }
}