<?php

/* RtoService
 * Regras de negócio da resolução do RTO:
 * - verificar o pagamento do encargo adicional;
 * - permitir retomar a entrega após pagamento;
 * - manter a encomenda associada ao courier enquanto aguarda pagamento
 *   (posta de parte: o courier pode terminar a rota e aceitar outras);
 * - registar a expiração do prazo de pagamento;
 * - libertar a rota quando todas as encomendas estiverem resolvidas.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/RtoDAO.php';
require_once __DIR__ . '/../dal/ReweighingDAO.php';
require_once __DIR__ . '/../dal/PaymentDAO.php';
require_once __DIR__ . '/../dal/DispatchProposalDAO.php';

class RtoService
{
    private PDO $db;
    private RtoDAO $rtoDAO;
    private ReweighingDAO $reweighingDAO;
    private PaymentDAO $paymentDAO;

    // A paid order whose route already ended is offered back to the same
    // courier for this long (then dispatch can offer it to anyone)
    private const RESERVED_OFFER_HOURS = 24;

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

            $order = $this->rtoDAO->getHeldOrderForUpdate($orderId, $courierId);

            if ($order === null) {
                throw new DomainException('Order not found among your orders on hold.', 404);
            }

            // (getHeldOrderForUpdate only returns orders on RTO hold)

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

    // Courier's manual "Resume" (api/rto.php). Normally not needed any
    // more: the order is resumed automatically once the fee is paid.
    public function resolve(int $courierId, int $orderId, string $decision): array
    {
        if ($decision !== 'resume') {
            throw new InvalidArgumentException('Invalid RTO decision.', 422);
        }

        $this->db->beginTransaction();

        try {
            $order = $this->rtoDAO->getHeldOrderForUpdate($orderId, $courierId);

            if ($order === null) {
                throw new DomainException('Order not found among your orders on hold.', 404);
            }

            $order['courier_id'] = $courierId;
            $result = $this->resumeLocked($order, true);

            if ($result === null) {
                throw new DomainException('The additional fee has not been paid yet.', 409);
            }

            $this->db->commit();

            return $result;

        } catch (Throwable $e) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $e;
        }
    }


    /* ========================================================
       RETOMAR AUTOMATICAMENTE APÓS O PAGAMENTO
       ======================================================== */

    // Called inside the caller's transaction, right after the extra-fee
    // payment is confirmed (PaymentService)
    public function resumeIfPaid(int $orderId): void
    {
        $order = $this->rtoDAO->getHeldOrderAnyCourierForUpdate($orderId);

        if ($order !== null) {
            $this->resumeLocked($order, false);
        }
    }

    // Safety net run with the RTO maintenance (on requests): resumes any
    // paid hold that is still waiting, e.g. one that did not fit the
    // vehicle while its route was running
    public function resumePaidHolds(): int
    {
        $resumed = 0;

        foreach ($this->rtoDAO->getPaidHoldIds() as $orderId) {

            $this->db->beginTransaction();

            try {
                $order = $this->rtoDAO->getHeldOrderAnyCourierForUpdate($orderId);

                if ($order !== null && $this->resumeLocked($order, false) !== null) {
                    $resumed++;
                }

                $this->db->commit();

            } catch (Throwable $e) {

                if ($this->db->inTransaction()) {
                    $this->db->rollBack();
                }

                error_log('Automatic RTO resume failed: ' . $e->getMessage());
            }
        }

        return $resumed;
    }

    // Resumes a locked order on hold whose extra fee is paid (WP4):
    // - route still running: back onto it (the parcel is in the vehicle),
    //   if the load fits; otherwise it waits and is retried later
    // - route already ended: a reserved offer for the same courier on
    //   Available Orders (he chooses a vehicle and can pool it)
    // Returns null when the fee is not paid (or it must wait).
    private function resumeLocked(array $order, bool $manual): ?array
    {
        $orderId = (int) $order['order_id'];
        $routeId = (int) $order['route_id'];
        $courierId = (int) $order['courier_id'];

        $payments = $this->paymentDAO->getByOrderAndPurposeForUpdate($orderId, 'rto_adjustment');

        if (!$this->isAdjustmentPaid($order, $payments)) {
            return null;
        }

        // Route already ended: new delivery, offered to the same courier
        if (!in_array($order['route_status'], ['initiated', 'in_progress'], true)) {

            if (!$this->rtoDAO->reopenAsNewAttempt($orderId)) {
                throw new DomainException('Could not resolve the RTO hold.', 409);
            }

            (new DispatchProposalDAO())->createReserved($orderId, $courierId, self::RESERVED_OFFER_HOURS);

            return [
                'order_id' => $orderId,
                'route_id' => null,
                'status' => 'paid',
                'decision' => 'resume',
                'payment_confirmed' => true,
                'route_finished' => true,
                'message' => 'The order is waiting for you in Available Orders.'
            ];
        }

        // Route still running: back onto it if the vehicle can carry it
        try {
            $this->validateVehicleCapacity($routeId, $orderId);
        } catch (DomainException $tooHeavy) {
            if ($manual) {
                throw $tooHeavy;
            }
            return null;               // retried by resumePaidHolds later
        }

        $newStatus = $order['route_status'] === 'initiated' ? 'initiated' : 'in_progress';

        if (!$this->rtoDAO->resolveHold($orderId, $newStatus)) {
            throw new DomainException('Could not resolve the RTO hold.', 409);
        }

        return [
            'order_id' => $orderId,
            'route_id' => $routeId,
            'status' => $newStatus,
            'decision' => 'resume',
            'payment_confirmed' => true,
            'route_finished' => false,
            'message' => 'The order is back on your route.'
        ];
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
                $order = $this->rtoDAO->getHeldOrderForUpdate($orderId, $courierId);

                if (
                    $order === null ||
                    $order['status'] !== 'rto_hold' ||
                    !$this->rtoDAO->hasDeadlineExpired($orderId)
                ) {
                    $this->db->commit();
                    continue;
                }

                // Bloqueia os pagamentos associados à encomenda
                $payments = $this->paymentDAO->getByOrderAndPurposeForUpdate(
                    $orderId, 'rto_adjustment'
                );

                // Preserva as encomendas cujo encargo adicional já foi pago
                if ($this->isAdjustmentPaid($order, $payments)) {
                    $this->db->commit();
                    continue;
                }

                // Invalida pagamentos locais sem referência do gateway
                $this->rtoDAO->failUninitializedPayments($orderId);

                // Consulta novamente os pagamentos após a atualização
                $payments = $this->paymentDAO->getByOrderAndPurposeForUpdate(
                    $orderId, 'rto_adjustment'
                );

                // Preserva pagamentos externos que ainda aguardam confirmação
                if ($this->hasPendingPayment($payments)) {
                    $this->db->commit();
                    continue;
                }

                $routeId = (int) $order['route_id'];

                // Regista a expiração sem devolver o pagamento inicial
                if (!$this->rtoDAO->expireHold($orderId)) {
                    throw new DomainException('Could not expire the RTO hold.', 409);
                }

                // Liberta o courier se a rota ainda estiver ativa e já não
                // existirem encomendas pendentes
                if (in_array($order['route_status'], ['initiated', 'in_progress'], true) &&
                    $this->rtoDAO->countRemainingOrders($routeId) === 0) {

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

    private function validateVehicleCapacity(int $routeId, int $orderId): void
    {
        $vehicle = $this->rtoDAO->getVehicleCapacity($routeId);

        // Se ainda não foi escolhido um veículo, a capacidade será
        // validada quando o courier iniciar a rota.
        if ($vehicle === null) {
            return;
        }

        // Inclui a carga ativa e a encomenda que vai ser retomada,
        // excluindo as restantes encomendas em RTO Hold
        $load = $this->rtoDAO->getRemainingLoad($routeId, $orderId);

        if ((float) $load['weight_kg'] > (float) $vehicle['max_weight_kg']) {
            throw new DomainException(
                'The actual load exceeds the vehicle weight capacity. Complete the other deliveries first or resume this order on a new route after the current route ends.',
                409
            );
        }

        if ((float) $load['volume_m3'] > (float) $vehicle['max_vol_m3']) {
            throw new DomainException(
                'The actual load exceeds the vehicle volume capacity. Complete the other deliveries first or resume this order on a new route after the current route ends.',
                409
            );
        }
    }
}