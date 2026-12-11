<?php

/*
 * TariffDAO
 * Handles database operations related to pricing tariffs.
 */

require_once __DIR__ . '/Database.php';

class TariffDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Retrieves the currently active tariff
    // The database's current date and time (same clock as every other row)
    public function now(): string
    {
        return (string) $this->db->query('SELECT CURRENT_TIMESTAMP')->fetchColumn();
    }

    public function getCurrent(): ?array
    {
        $sql = "
            SELECT *
            FROM tariff
            WHERE valid_to IS NULL
            ORDER BY tariff_id DESC
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute();

        $tariff = $stmt->fetch();

        return $tariff ?: null;
    }


    // Retrieves a specific tariff by ID
    public function getById(int $tariffId): ?array
    {
        $sql = "
            SELECT *
            FROM tariff
            WHERE tariff_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$tariffId]);

        $tariff = $stmt->fetch();

        return $tariff ?: null;
    }


    // Retrieves the complete tariff history
    public function getHistory(): array
    {
        $sql = "
            SELECT
                t.*,
                u.name AS created_by_name
            FROM tariff t
            LEFT JOIN `user` u
                ON t.created_by = u.user_id
            ORDER BY t.tariff_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute();

        return $stmt->fetchAll();
    }


    // Locks active tariffs during a pricing update
    public function getCurrentForUpdate(): ?array
    {
        $sql = "
            SELECT *
            FROM tariff
            WHERE valid_to IS NULL
            ORDER BY tariff_id DESC
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute();

        $tariffs = $stmt->fetchAll();

        if (count($tariffs) > 1) {
            throw new RuntimeException(
                'Multiple active tariffs detected.'
            );
        }

        return $tariffs[0] ?? null;
    }


    // Closes the current tariff without deleting its history
    public function closeTariff(
        int $tariffId,
        string $validTo
    ): bool {

        $sql = "
            UPDATE tariff
            SET valid_to = ?
            WHERE tariff_id = ?
              AND valid_to IS NULL
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $validTo,
            $tariffId
        ]);

        return $stmt->rowCount() === 1;
    }


    // Creates a new tariff
    public function create(
        float $baseFee,
        float $rateKm,
        float $rateKg,
        string $validFrom,
        int $adminId
    ): int {

        $sql = "
            INSERT INTO tariff (
                base_fee,
                rate_km,
                rate_kg,
                volumetric_factor,
                valid_from,
                valid_to,
                created_by
            )
            VALUES (?, ?, ?, 200, ?, NULL, ?)
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $baseFee,
            $rateKm,
            $rateKg,
            $validFrom,
            $adminId
        ]);

        return (int) $this->db->lastInsertId();
    }
}

