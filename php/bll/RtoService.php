<?php

/* RtoService
 * Validar se dados inseridos/envolvidos obedecem regras de negócio da resolução do RTO:
 * - verificar o pagamento do encargo adicional;
 * - permitir retomar a entrega após pagamento;
 * - confirmar o retorno da encomenda à origem;
 * - concluir a rota quando todas as encomendas estiverem resolvidas.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/RtoDAO.php';
require_once __DIR__ . '/../dal/ReweighingDAO.php';
require_once __DIR__ . '/../dal/PaymentDAO.php';

class RtoService
{
    private PDO $db;
    private RtoDAO $rtoDAO;
    private ReweighingDAO $reweighingDAO;
    private PaymentDAO $paymentDAO;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->rtoDAO = new RtoDAO();
        $this->reweighingDAO = new ReweighingDAO();
        $this->paymentDAO = new PaymentDAO();
    }


    /* ========================================================
       VERIFICAR PAGAMENTO
       ======================================================== */

    // Verifica se o encargo adicional foi pago com sucesso
    private function isAdjustmentPaid(array $order): bool
    {
        $extraFee = (float) $order['rto_extra_fee'];

        // Se não existir encargo adicional, não é necessário pagamento
        if ($extraFee === 0.0) {
            return true;
        }

        $payments = $this->paymentDAO->getByOrderId((int) $order['order_id']);

        foreach ($payments as $payment) {
            if (
                $payment['purpose'] === 'rto_adjustment' &&
                $payment['status'] === 'succeeded' &&
                (float) $payment['amount'] === $extraFee
            ) {
                return true;
            }
        }

        return false;
    }


    /* ========================================================
       CONSULTAR ESTADO DO RTO
       ======================================================== */

    public function getStatus(int $courierId, int $orderId): array
    {
        $this->db->beginTransaction();

        try {

            $order = $this->reweighingDAO->getCourierOrderForUpdate($orderId, $courierId);

            if ($order === null) {
                throw new DomainException('Order not found in your active route.', 404);
            }

            if ($order['status'] !== 'rto_hold') {
                throw new DomainException('This order is not on RTO hold.', 409);
            }

            $paymentConfirmed = $this->isAdjustmentPaid($order);

            $this->db->commit();

            return [
                'order_id' => $orderId,
                'status' => $order['status'],
                'declared_weight_kg' => (float) $order['declared_weight_kg'],
                'real_weight_kg' => (float) $order['real_weight_kg'],
                'rto_extra_fee' => (float) $order['rto_extra_fee'],
                'rto_reason' => $order['rto_reason'],
                'payment_confirmed' => $paymentConfirmed
            ];

        } catch (Throwable $e) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $e;
        }
    }


    /* ========================================================
       RESOLVER RTO
       ======================================================== */

    public function resolve(int $courierId, int $orderId, string $decision): array
    {
        // Valida a decisão do courier
        if (!in_array($decision, ['resume', 'return'], true)) {
            throw new InvalidArgumentException('Invalid RTO decision.', 422);
        }

        $this->db->beginTransaction();

        try {

            // ---------- Consultar encomenda ----------

            $order = $this->reweighingDAO->getCourierOrderForUpdate($orderId, $courierId);

            if ($order === null) {
                throw new DomainException('Order not found in your active route.', 404);
            }

            if ($order['status'] !== 'rto_hold') {
                throw new DomainException('This order is not on RTO hold.', 409);
            }

            $routeId = (int) $order['route_id'];


            // ---------- Verificar pagamento ----------

            if (!$this->isAdjustmentPaid($order)) {
                throw new DomainException('The additional fee has not been paid yet.', 409);
            }


            // ---------- Retomar entrega ----------

            if ($decision === 'resume') {

                // Verifica se o veículo suporta a carga após a pesagem
                $this->validateVehicleCapacity($routeId);

                // Repõe o estado da encomenda de acordo com o estado atual da rota
                $newStatus = $order['route_status'] === 'initiated'
                    ? 'initiated'
                    : 'in_progress';

                $message = 'RTO resolved. Delivery can continue.';


            // ---------- Confirmar retorno à origem ----------

            } else {

                $newStatus = 'returned';
                $message = 'Order successfully returned to origin.';
            }


            // ---------- Atualizar encomenda ----------

            if (!$this->rtoDAO->resolveHold($orderId, $newStatus)) {
                throw new DomainException('Could not resolve the RTO hold.', 409);
            }


            // ---------- Verificar conclusão da rota ----------

            $routeFinished = false;

            if ($decision === 'return' && $this->rtoDAO->countRemainingOrders($routeId) === 0) {

                if (!$this->rtoDAO->finishRoute($routeId)) {
                    throw new DomainException('Could not finish the route.', 409);
                }

                $routeFinished = true;
            }

            $this->db->commit();

            return [
                'order_id' => $orderId,
                'route_id' => $routeId,
                'status' => $newStatus,
                'decision' => $decision,
                'payment_confirmed' => true,
                'route_finished' => $routeFinished,
                'message' => $message
            ];

        } catch (Throwable $e) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $e;
        }
    }


    /* ========================================================
       VALIDAR CAPACIDADE DO VEÍCULO
       ======================================================== */

    private function validateVehicleCapacity(int $routeId): void
    {
        $vehicle = $this->rtoDAO->getVehicleCapacity($routeId);

        // Se ainda não foi escolhido um veículo, a capacidade será
        // validada quando o courier iniciar a rota.
        if ($vehicle === null) {
            return;
        }

        $load = $this->rtoDAO->getRemainingLoad($routeId);

        if ((float) $load['weight_kg'] > (float) $vehicle['max_weight_kg']) {
            throw new DomainException('The actual load exceeds the vehicle weight capacity.', 409);
        }

        if ((float) $load['volume_m3'] > (float) $vehicle['max_vol_m3']) {
            throw new DomainException('The actual load exceeds the vehicle volume capacity.', 409);
        }
    }
}
