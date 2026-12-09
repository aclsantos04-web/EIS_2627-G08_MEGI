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

class RtoMaintenanceService
{
    private PDO $db;
    private RtoService $rtoService;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->rtoService = new RtoService();
    }

    // Executa a manutenção das encomendas RTO
    public function run(): void
    {
        // Evita executar a manutenção simultaneamente em vários pedidos
        $lockName = 'cms_rto_maintenance_' . $this->db->query("SELECT DATABASE()")->fetchColumn();

        $stmt = $this->db->prepare("SELECT GET_LOCK(?, 0)");
        $stmt->execute([$lockName]);

        if ((int) $stmt->fetchColumn() !== 1) {
            return;
        }

        try {

            // Confirma primeiro os pagamentos que ainda estão pendentes
            $this->reconcilePendingPayments();

            // Expira as encomendas cujo prazo terminou sem pagamento
            $this->rtoService->expireOverdueOrders();

        } finally {

            $stmt = $this->db->prepare("SELECT RELEASE_LOCK(?)");
            $stmt->execute([$lockName]);
        }
    }

    // Consulta o estado dos pagamentos pendentes no MockGateway
    private function reconcilePendingPayments(): void
    {
        $sql = "
            SELECT p.payment_id, o.client_id
            FROM payment p
            INNER JOIN orders o
                ON o.order_id = p.order_id
            WHERE o.status = 'rto_hold'
              AND o.rto_payment_deadline <= CURRENT_TIMESTAMP
              AND p.purpose = 'rto_adjustment'
              AND p.status = 'pending'
              AND p.gateway_reference IS NOT NULL
            ORDER BY p.payment_id
        ";

        $payments = $this->db->query($sql)->fetchAll();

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
