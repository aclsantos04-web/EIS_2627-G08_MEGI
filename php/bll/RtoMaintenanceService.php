<?php

/* RtoMaintenanceService
 *
 * Responsável pela manutenção automática do workflow RTO:
 * - verificar pagamentos pendentes cujo prazo terminou;
 * - atualizar o estado dos pagamentos através do MockGateway;
 * - executar a expiração das encomendas não pagas.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/PaymentService.php';
require_once __DIR__ . '/RtoService.php';
require_once __DIR__ . '/../dal/RtoDAO.php';

class RtoMaintenanceService
{
    private PDO $db;
    private RtoService $rtoService;
    private RtoDAO $rtoDAO;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->rtoService = new RtoService();
        $this->rtoDAO = new RtoDAO();
    }

    // Executa a manutenção das encomendas RTO
    public function run(): void
    {
        // Evita executar a manutenção simultaneamente em vários pedidos
        if (!$this->rtoDAO->lockMaintenance()) {
            return;
        }

        try {

            // Confirma primeiro os pagamentos que ainda estão pendentes
            $this->reconcilePendingPayments();

            // Retoma as encomendas cujo encargo adicional já foi pago
            $this->rtoService->resumePaidHolds();

            // Expira as encomendas cujo prazo terminou sem pagamento
            $this->rtoService->expireOverdueOrders();

        } finally {

            $this->rtoDAO->unlockMaintenance();
        }
    }

    // Consulta o estado dos pagamentos pendentes no MockGateway
    private function reconcilePendingPayments(): void
    {
        // Pagamentos RTO pendentes cujo prazo já terminou (consulta no RtoDAO)
        $payments = $this->rtoDAO->getOverduePendingPayments();

        if (empty($payments)) {
            return;
        }

        $paymentService = new PaymentService();

        foreach ($payments as $payment) {

            try {

                $paymentService->verifyPayment(
                    (int) $payment['client_id'],
                    (int) $payment['payment_id']
                );

            } catch (Throwable $e) {

                // Uma falha no gateway não deve invalidar um pagamento
                // nem impedir a verificação das restantes encomendas
                error_log(
                    'RTO payment reconciliation failed for payment #' .
                    $payment['payment_id'] . ': ' . $e->getMessage()
                );
            }
        }
    }
}
