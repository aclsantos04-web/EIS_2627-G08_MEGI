<?php

/*
 * TariffService
 * Manages tariff configuration and pricing history.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/TariffDAO.php';

class TariffService
{
    private PDO $db;
    private TariffDAO $tariffDAO;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->tariffDAO = new TariffDAO();
    }


    // Verifies administrator permissions
    private function requireAdmin(array $admin): void
    {
        if ($admin['role'] !== 'admin' ||
            $admin['account_status'] !== 'active') {

            throw new DomainException(
                'Only administrators can manage tariffs.',
                403
            );
        }
    }


    // Retrieves the currently active tariff
    public function getCurrent(): array
    {
        $tariff = $this->tariffDAO->getCurrent();

        if ($tariff === null) {
            throw new DomainException(
                'No active tariff is available.',
                404
            );
        }

        return $tariff;
    }


    // Retrieves the complete tariff history
    public function getHistory(array $admin): array
    {
        $this->requireAdmin($admin);

        return $this->tariffDAO->getHistory();
    }


    // Validates a tariff value
    private function validateRate(
        float $value,
        string $field
    ): void {

        if (!is_finite($value) ||
            $value < 0 ||
            $value > 999999.99) {

            throw new InvalidArgumentException(
                'Invalid value for ' . $field . '.',
                422
            );
        }
    }


    // Updates the official pricing tariff
    public function updateTariff(
        array $admin,
        float $baseFee,
        float $rateKm,
        float $rateKg,
        int $expectedTariffId
    ): array {

        $this->requireAdmin($admin);

        // Validate the new tariff values
        $this->validateRate($baseFee, 'Base Fee');
        $this->validateRate($rateKm, 'Rate per km');
        $this->validateRate($rateKg, 'Rate per kg');

        $baseFee = round($baseFee, 2);
        $rateKm = round($rateKm, 2);
        $rateKg = round($rateKg, 2);
        
        // Prevent tariffs that would make all orders free
        if ($baseFee === 0.0 && $rateKm === 0.0 && $rateKg === 0.0) {
            throw new InvalidArgumentException(
                'At least one tariff component must be greater than zero.',
                422
            );
        }

        $this->db->beginTransaction();

        try {

            // Lock the current tariff
            $current = $this->tariffDAO
                ->getCurrentForUpdate();

            if ($current === null) {

                throw new DomainException(
                    'No active tariff is available.',
                    409
                );
            }

            // Prevent changes based on outdated data
            if ((int) $current['tariff_id']
                !== $expectedTariffId) {

                throw new DomainException(
                    'The tariff has changed. Please refresh and try again.',
                    409
                );
            }

            // Avoid creating duplicate tariff versions
            if (
                (float) $current['base_fee'] === $baseFee &&
                (float) $current['rate_km'] === $rateKm &&
                (float) $current['rate_kg'] === $rateKg
            ) {

                throw new DomainException(
                    'No changes were made to the tariff.',
                    409
                );
            }

            // Use the database timestamp
            $now = $this->tariffDAO->now();

            // Archive the previous tariff
            $closed = $this->tariffDAO->closeTariff(
                (int) $current['tariff_id'],
                $now
            );

            if (!$closed) {

                throw new DomainException(
                    'Unable to update the current tariff.',
                    409
                );
            }

            // Create a new active tariff
            $newTariffId = $this->tariffDAO->create(
                $baseFee,
                $rateKm,
                $rateKg,
                $now,
                (int) $admin['user_id']
            );

            $newTariff = $this->tariffDAO
                ->getById($newTariffId);

            if ($newTariff === null) {
                throw new RuntimeException(
                    'Unable to retrieve the new tariff.'
                );
            }

            $this->db->commit();

            return $newTariff;

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $error;
        }
    }
}

