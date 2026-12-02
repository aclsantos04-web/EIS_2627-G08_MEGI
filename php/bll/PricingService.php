
<?php

/*
 * PricingService
 * Implements the official Sprint 2 pricing model.
 * Shared by order creation, quotations and re-weighting.
 */

require_once __DIR__ . '/../dal/TariffDAO.php';

class PricingService
{
    private TariffDAO $tariffDAO;

    private const VOLUMETRIC_FACTOR = 200;

    public function __construct()
    {
        $this->tariffDAO = new TariffDAO();
    }


    // Retrieves the currently active tariff
    public function getCurrentTariff(): array
    {
        $tariff = $this->tariffDAO->getCurrent();

        if ($tariff === null) {
            throw new RuntimeException(
                'No active tariff is available.'
            );
        }

        return $tariff;
    }


    // Validates shipment measurements
    private function validateMeasurements(
        float $distanceKm,
        float $weightKg,
        float $volumeM3
    ): void {

        if (!is_finite($distanceKm) ||
            $distanceKm < 0 ||
            $distanceKm > 999999.99) {

            throw new InvalidArgumentException(
                'Invalid shipment distance.', 422
            );
        }

        if (!is_finite($weightKg) ||
            $weightKg <= 0 ||
            $weightKg > 9999999.999) {

            throw new InvalidArgumentException(
                'Invalid shipment weight.', 422
            );
        }

        if (!is_finite($volumeM3) ||
            $volumeM3 <= 0 ||
            $volumeM3 > 999999.9999) {

            throw new InvalidArgumentException(
                'Invalid shipment volume.', 422
            );
        }
    }


    // Calculates dimensional weight in kilograms
    public function calculateVolumetricWeight(
        float $volumeM3
    ): float {

        return $volumeM3 * self::VOLUMETRIC_FACTOR;
    }


    // Selects the higher physical or volumetric weight
    public function calculateChargeableWeight(
        float $weightKg,
        float $volumeM3
    ): float {

        return max(
            $weightKg,
            $this->calculateVolumetricWeight($volumeM3)
        );
    }


    // Calculates an order price using the official formula
    public function calculatePrice(
        float $distanceKm,
        float $weightKg,
        float $volumeM3,
        ?int $tariffId = null
    ): array {

        $this->validateMeasurements(
            $distanceKm,
            $weightKg,
            $volumeM3
        );

        // New orders use the active tariff.
        // Existing orders can retain their original tariff.

        $tariff = $tariffId === null
            ? $this->getCurrentTariff()
            : $this->tariffDAO->getById($tariffId);

        if ($tariff === null) {
            throw new DomainException(
                'Tariff not found.', 404
            );
        }

        $baseFee = (float) $tariff['base_fee'];
        $rateKm = (float) $tariff['rate_km'];
        $rateKg = (float) $tariff['rate_kg'];

        $volumetricWeight =
            $this->calculateVolumetricWeight($volumeM3);

        $chargeableWeight =
            $this->calculateChargeableWeight(
                $weightKg,
                $volumeM3
            );

        $distanceCharge = $distanceKm * $rateKm;
        $weightCharge = $chargeableWeight * $rateKg;

        $totalPrice = round(
            $baseFee + $distanceCharge + $weightCharge,
            2
        );

        if (!is_finite($totalPrice) ||
            $totalPrice < 0 ||
            $totalPrice > 99999999.99) {

            throw new DomainException(
                'The calculated price is outside the supported range.',
                422
            );
        }

        return [
            'tariff_id' => (int) $tariff['tariff_id'],
            'distance_km' => $distanceKm,
            'weight_kg' => $weightKg,
            'volume_m3' => $volumeM3,
            'volumetric_factor' => self::VOLUMETRIC_FACTOR,
            'volumetric_weight_kg' => $volumetricWeight,
            'chargeable_weight_kg' => $chargeableWeight,
            'base_fee' => $baseFee,
            'rate_km' => $rateKm,
            'rate_kg' => $rateKg,
            'distance_charge' => round($distanceCharge, 2),
            'weight_charge' => round($weightCharge, 2),
            'price' => $totalPrice
        ];
    }
}

