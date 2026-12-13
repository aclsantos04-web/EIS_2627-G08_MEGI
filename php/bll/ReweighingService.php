<?php

/* ReweighingService: deteta a discrepância de peso
 * 
 * Regras de negócio do WP4:
 * - validar o peso real introduzido pelo courier;
 * - comparar o peso real com o peso declarado;
 * - recalcular o preço da encomenda;
 * - iniciar o workflow de Return to Origin quando necessário;
 * - aplicar o prazo de pagamento definido pelo administrador.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/ReweighingDAO.php';
require_once __DIR__ . '/../dal/RouteDAO.php';
require_once __DIR__ . '/PricingService.php';
require_once __DIR__ . '/RtoSettingsService.php';

class ReweighingService
{
    private PDO $db;
    private ReweighingDAO $reweighingDAO;
    private PricingService $pricingService;
    private RtoSettingsService $rtoSettingsService;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->reweighingDAO = new ReweighingDAO();
        $this->pricingService = new PricingService();
        $this->rtoSettingsService = new RtoSettingsService();
    }


    /* ========================================================
       REGISTAR PESO REAL
       ======================================================== */

    public function reweigh(int $courierId, int $orderId, float $realWeight): array
    {
        // ---------- Validar peso ----------

        if (!is_finite($realWeight) || $realWeight <= 0 || $realWeight > 9999999.999) {
            throw new InvalidArgumentException('Invalid actual weight.', 422);
        }

        $realWeight = round($realWeight, 3);

        if ($realWeight <= 0) {
            throw new InvalidArgumentException('Actual weight must be greater than zero.', 422);
        }

        $this->db->beginTransaction();

        try {

            // ---------- Consultar encomenda ----------

            $order = $this->reweighingDAO->getCourierOrderForUpdate($orderId, $courierId);

            if ($order === null) {
                throw new DomainException('Order not found in your active route.', 404);
            }

            // A pesagem é feita na recolha (pickup), com a encomenda em
            // Initiated ou In Progress, como pede o enunciado (WP4)
            if (!in_array($order['status'], ['initiated', 'in_progress'], true)) {
                throw new DomainException('This order cannot be reweighed in its current status.', 409);
            }

            // Confirma uma nova recolha sem repetir a pesagem ou o pagamento RTO
            if (
                (int) $order['pickup_required'] === 1 &&
                $order['reweighed_at'] !== null
            ) {
                if ($realWeight !== (float) $order['real_weight_kg']) {
                    throw new DomainException(
                        'The previously recorded weight must be preserved.',
                        409
                    );
                }

                if (!$this->reweighingDAO->confirmNewPickup($orderId)) {
                    throw new DomainException(
                        'Could not confirm the new pickup.',
                        409
                    );
                }

                $this->db->commit();

                return [
                    'order_id' => $orderId,
                    'status' => $order['status'],
                    'rto_required' => false,
                    'message' => 'Pickup confirmed.'
                ];
            }
            
            // Evita que a mesma encomenda seja pesada novamente
            if ($order['reweighed_at'] !== null) {
                throw new DomainException('This order has already been reweighed.', 409);
            }

            $declaredWeight = (float) $order['declared_weight_kg'];
            $declaredVolume = (float) $order['declared_volume_m3'];
            $originalPrice = (float) $order['price'];
            $distanceKm = (float) $order['distance_km'];
            $tariffId = (int) $order['tariff_id'];
            $multiplier = (float) $order['price_multiplier'];
            
            // ---------- Peso real igual ou inferior ao declarado ----------

            if ($realWeight <= $declaredWeight) {

                
                
                if (!$this->reweighingDAO->saveRealWeight($orderId, $courierId, $realWeight)) {
                    throw new DomainException('Could not save the actual weight.', 409);
                }

                $this->db->commit();

                return [
                    'order_id' => $orderId,
                    'declared_weight_kg' => $declaredWeight,
                    'real_weight_kg' => $realWeight,
                    'original_price' => $originalPrice,
                    'rto_required' => false,
                    'rto_extra_fee' => 0,
                    'status' => $order['status'],
                    'message' => 'Actual weight recorded. Delivery can continue.'
                ];
            }


            // ---------- Peso real superior ao declarado ----------

            // Recalcula o preço utilizando o peso real e a tarifa original
            $pricing = $this->pricingService->calculatePrice(
                $distanceKm, $realWeight, $declaredVolume, $tariffId
            );

            // Aplica o multiplicador do tipo de entrega
            $newPrice = round($pricing['price'] * $multiplier, 2);

            // Calcula a diferença entre o preço recalculado e o preço original
            $remainingFee = round(max(0, $newPrice - $originalPrice), 2);

            // Calcula o encargo adicional associado à distância do RTO
            $distanceAdjustment = round($distanceKm * $pricing['rate_km'], 2);

            // Encargo total = diferença de preço + encargo de distância
            $extraFee = round($remainingFee + $distanceAdjustment, 2);

            if (!is_finite($extraFee) || $extraFee < 0 || $extraFee > 99999999.99) {
                throw new DomainException('Invalid RTO adjustment amount.', 422);
            }

            $reason = sprintf(
                'Actual weight (%.3f kg) exceeds declared weight (%.3f kg). Delivery is on hold pending settlement of the additional fee.',
                $realWeight, $declaredWeight
            );


            // ---------- Iniciar Return to Origin ----------

            // Consulta o prazo de pagamento atualmente definido pelo administrador
            $paymentDays = $this->rtoSettingsService->getPaymentDays();

            if (!$this->reweighingDAO->placeOnRtoHold(
                $orderId, $courierId, $realWeight, $extraFee, $reason, $paymentDays
            )) {
                throw new DomainException('Could not place the order on RTO hold.', 409);
            }

            // Consulta a data limite guardada para esta encomenda
            $paymentDeadline = $this->reweighingDAO->getPaymentDeadline($orderId);

            if ($paymentDeadline === null) {
                throw new RuntimeException('Could not retrieve the RTO payment deadline.');
            }

            // The order is set aside (still linked to this courier). If it
            // was the last thing left on the route, the route ends now, so
            // the courier is not stuck waiting for the client to pay.
            $routeDAO = new RouteDAO();
            $routeId = (int) $order['route_id'];
            $routeFinished = false;

            if ($routeDAO->countUndeliveredStops($routeId) === 0) {
                $routeFinished = $routeDAO->finish(
                    $routeId,
                    $routeDAO->countDeliveredStops($routeId) > 0 ? 'completed' : 'cancelled'
                );
            }

            $this->db->commit();

            return [
                'order_id' => $orderId,
                'declared_weight_kg' => $declaredWeight,
                'real_weight_kg' => $realWeight,
                'original_price' => $originalPrice,
                'recalculated_price' => $newPrice,
                'remaining_fee' => $remainingFee,
                'distance_adjustment' => $distanceAdjustment,
                'rto_required' => true,
                'rto_extra_fee' => $extraFee,
                'rto_reason' => $reason,
                'rto_payment_deadline' => $paymentDeadline,
                'status' => 'rto_hold',
                'route_finished' => $routeFinished,
                'message' => 'Weight discrepancy detected. The order is set aside until the client pays.'
            ];

        } catch (Throwable $e) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $e;
        }
    }
}
