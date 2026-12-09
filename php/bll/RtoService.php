<?php

/* RtoService
 * Regras de negócio da resolução do RTO:
 * - verificar o pagamento do encargo adicional;
 * - permitir retomar a entrega após pagamento;
 * - manter a encomenda associada ao courier enquanto aguarda pagamento;
 * - registar a expiração do prazo de pagamento;
 * - libertar a rota quando todas as encomendas estiverem resolvidas.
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
    private function isAdjustmentPaid(array $order, array $payments): bool
    {
        $extraFee = (float) $order['rto_extra_fee'];

        // Se não existir encargo adicional, não é necessário pagamento
        if ($extraFee === 0.0) {
            return true;
        }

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

    // Verifica se existe um pagamento que ainda aguarda confirmação
    private function hasPendingPayment(array $payments): bool
    {
        foreach ($payments as $payment) {
            if (
                $payment['purpose'] === 'rto_adjustment' &&
                $payment['status'] === 'pending'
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

            $payments = $this->paymentDAO->getByOrderAndPurposeForUpdate(
                $orderId, 'rto_adjustment'
            );

            $paymentConfirmed = $this->isAdjustmentPaid($order, $payments);
            $paymentPending = $this->hasPendingPayment($payments);
            $deadlineExpired = $this->rtoDAO->hasDeadlineExpired($orderId);

            $this->db->commit();

            return [
                'order_id' => $orderId,
                'status' => $order['status'],
                'declared_weight_kg' => (float) $order['declared_weight_kg'],
                'real_weight_kg' => (float) $order['real_weight_kg'],
                'rto_extra_fee' => (float) $order['rto_extra_fee'],
                'rto_reason' => $order['rto_reason'],
                'rto_payment_deadline' => $order['rto_payment_deadline'],
                'payment_confirmed' => $paymentConfirmed,
                'payment_pending' => $paymentPending,
                'deadline_expired' => $deadlineExpired
            ];

        } catch (Throwable $e) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $e;
        }
    }


    /* ========================================================
       RETOMAR ENTREGA
       ======================================================== */

    public function resolve(int $courierId, int $orderId, string $decision): array
    {
        // Após pagamento, a encomenda deve retomar o procedimento normal
        if ($decision !== 'resume') {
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

            $payments = $this->paymentDAO->getByOrderAndPurposeForUpdate(
                $orderId, 'rto_adjustment'
            );

            if (!$this->isAdjustmentPaid($order, $payments)) {
                throw new DomainException('The additional fee has not been paid yet.', 409);
            }


            // ---------- Retomar entrega ----------

            // Verifica se o veículo suporta a carga após a pesagem
            $this->validateVehicleCapacity($routeId);

            // Repõe o estado da encomenda de acordo com o estado atual da rota
            $newStatus = $order['route_status'] === 'initiated'
                ? 'initiated'
                : 'in_progress';

            if (!$this->rtoDAO->resolveHold($orderId, $newStatus)) {
                throw new DomainException('Could not resolve the RTO hold.', 409);
            }

            $this->db->commit();

            return [
                'order_id' => $orderId,
                'route_id' => $routeId,
                'status' => $newStatus,
                'decision' => 'resume',
                'payment_confirmed' => true,
                'route_finished' => false,
                'message' => 'RTO resolved. Delivery can continue.'
            ];

        } catch (Throwable $e) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $e;
        }
    }


    /* ========================================================
       EXPIRAR ENCOMENDAS RTO
       ======================================================== */

    public function expireOverdueOrders(): int
    {
        $candidates = $this->rtoDAO->getExpiredCandidates();
        $expiredCount = 0;

        foreach ($candidates as $candidate) {

            $orderId = (int) $candidate['order_id'];
            $courierId = (int) $candidate['courier_id'];

            $this->db->beginTransaction();

            try {

                // Confirma o estado da encomenda após obter o bloqueio
                $order = $this->reweighingDAO->getCourierOrderForUpdate($orderId, $courierId);

                if (
                    $order === null ||
                    $order['status'] !== 'rto_hold' ||
                    !$this->rtoDAO->hasDeadlineExpired($orderId)
                ) {
                    $this->db->commit();
                    continue;
                }

                // Verifica se o cliente já pagou ou tem um pagamento pendente
                $payments = $this->paymentDAO->getByOrderAndPurposeForUpdate(
                    $orderId, 'rto_adjustment'
                );

                if (
                    $this->isAdjustmentPaid($order, $payments) ||
                    $this->hasPendingPayment($payments)
                ) {
                    $this->db->commit();
                    continue;
                }

                $routeId = (int) $order['route_id'];

                // Regista a expiração sem devolver o pagamento inicial
                if (!$this->rtoDAO->expireHold($orderId)) {
                    throw new DomainException('Could not expire the RTO hold.', 409);
                }

                // Liberta o courier se já não existirem encomendas pendentes
                if ($this->rtoDAO->countRemainingOrders($routeId) === 0) {

                    if (!$this->rtoDAO->finishRoute($routeId)) {
                        throw new DomainException('Could not finish the route.', 409);
                    }
                }

                $this->db->commit();
                $expiredCount++;

            } catch (Throwable $e) {

                if ($this->db->inTransaction()) {
                    $this->db->rollBack();
                }

                throw $e;
            }
        }

        return $expiredCount;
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