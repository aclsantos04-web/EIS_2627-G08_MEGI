<?php

/* RtoDAO
 * Responsável pelas operações SQL relacionadas com a resolução do RTO:
 * - atualizar o estado da encomenda após pagamento;
 * - identificar encomendas cujo prazo de pagamento expirou;
 * - registar a expiração do RTO;
 * - verificar se todas as encomendas da rota foram resolvidas.
 */

require_once __DIR__ . '/Database.php';

class RtoDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    /* ---------- Manutenção automática (RtoMaintenanceService) ---------- */

    // Bloqueio para que só um pedido de cada vez faça a manutenção
    public function lockMaintenance(): bool
    {
        $stmt = $this->db->prepare("SELECT GET_LOCK(CONCAT('cms_rto_maintenance_', DATABASE()), 0)");
        $stmt->execute();

        return (int) $stmt->fetchColumn() === 1;
    }

    public function unlockMaintenance(): void
    {
        $this->db->query("SELECT RELEASE_LOCK(CONCAT('cms_rto_maintenance_', DATABASE()))");
    }

    // Pagamentos do encargo RTO ainda pendentes, de encomendas cujo prazo terminou
    public function getOverduePendingPayments(): array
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
              AND p.gateway_reference <> ''
            ORDER BY p.payment_id
        ";

        return $this->db->query($sql)->fetchAll();
    }

    // Invalida os pagamentos locais que não possuem referência do gateway
    // após terminar o prazo de pagamento da encomenda
    public function failUninitializedPayments(int $orderId): void
    {
        $sql = "
            UPDATE payment p
            INNER JOIN orders o
                ON o.order_id = p.order_id
            SET p.status = 'failed'
            WHERE p.order_id = ?
              AND p.purpose = 'rto_adjustment'
              AND p.status = 'pending'
              AND (p.gateway_reference IS NULL OR p.gateway_reference = '')
              AND o.status = 'rto_hold'
              AND o.rto_payment_deadline <= CURRENT_TIMESTAMP
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);
    }


    // Retoma a entrega de uma encomenda que se encontra em RTO Hold
    public function resolveHold(int $orderId, string $newStatus): bool
    {
        $sql = "
            UPDATE orders
            SET status = ?
            WHERE order_id = ?
              AND status = 'rto_hold'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$newStatus, $orderId]);

        return $stmt->rowCount() === 1;
    }

    // Encomenda em RTO Hold do courier que a pesou, esteja a rota ainda
    // ativa ou já terminada (a encomenda fica "posta de parte" e associada
    // ao courier, enquanto o cliente não paga — resposta do docente no fórum)
    public function getHeldOrderForUpdate(int $orderId, int $courierId): ?array
    {
        $sql = "
            SELECT
                o.*,
                r.route_id,
                r.status AS route_status
            FROM orders o
            INNER JOIN route_stop rs
                ON rs.order_id = o.order_id
                AND rs.attempt_no = o.attempt
            INNER JOIN route r
                ON r.route_id = rs.route_id
            WHERE o.order_id = ?
              AND r.courier_id = ?
              AND o.status = 'rto_hold'
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId, $courierId]);

        $order = $stmt->fetch();

        return $order === false ? null : $order;
    }

    // Same as getHeldOrderForUpdate, for any courier (automatic resume
    // after the client pays the extra fee)
    public function getHeldOrderAnyCourierForUpdate(int $orderId): ?array
    {
        $sql = "
            SELECT
                o.*,
                r.route_id,
                r.courier_id,
                r.status AS route_status
            FROM orders o
            INNER JOIN route_stop rs
                ON rs.order_id = o.order_id
                AND rs.attempt_no = o.attempt
            INNER JOIN route r
                ON r.route_id = rs.route_id
            WHERE o.order_id = ?
              AND o.status = 'rto_hold'
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        $order = $stmt->fetch();

        return $order === false ? null : $order;
    }

    // Orders on hold whose extra fee is already paid (or there is none):
    // they are resumed automatically
    public function getPaidHoldIds(): array
    {
        $sql = "
            SELECT o.order_id
            FROM orders o
            WHERE o.status = 'rto_hold'
              AND (o.rto_extra_fee = 0 OR EXISTS (
                    SELECT 1
                    FROM payment p
                    WHERE p.order_id = o.order_id
                      AND p.purpose = 'rto_adjustment'
                      AND p.status = 'succeeded'
                      AND p.amount = o.rto_extra_fee
              ))
            ORDER BY o.order_id
        ";

        return array_map('intval', $this->db->query($sql)->fetchAll(PDO::FETCH_COLUMN));
    }

    // A encomenda volta ao estado Paid, como nova tentativa de entrega
    // (a rota original já terminou)
    public function reopenAsNewAttempt(int $orderId): bool
    {
        $sql = "
            UPDATE orders
            SET status = 'paid',
                attempt = attempt + 1
            WHERE order_id = ?
              AND status = 'rto_hold'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->rowCount() === 1;
    }

    // Identifica encomendas em RTO Hold cujo prazo já terminou
    public function getExpiredCandidates(): array
    {
        $sql = "
            SELECT o.order_id, r.courier_id
            FROM orders o
            INNER JOIN route_stop rs
                ON rs.order_id = o.order_id
                AND rs.attempt_no = o.attempt
            INNER JOIN route r
                ON r.route_id = rs.route_id
            WHERE o.status = 'rto_hold'
              AND o.rto_payment_deadline <= CURRENT_TIMESTAMP
            ORDER BY o.order_id
        ";

        return $this->db->query($sql)->fetchAll();
    }

    // Confirma se o prazo de pagamento da encomenda já terminou
    public function hasDeadlineExpired(int $orderId): bool
    {
        $sql = "
            SELECT COUNT(*)
            FROM orders
            WHERE order_id = ?
              AND rto_payment_deadline <= CURRENT_TIMESTAMP
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return (int) $stmt->fetchColumn() > 0;
    }

    // Regista a expiração do RTO sem eliminar o histórico da encomenda
    public function expireHold(int $orderId): bool
    {
        $sql = "
            UPDATE orders
            SET status = 'rto_expired',
                rto_expired_at = CURRENT_TIMESTAMP
            WHERE order_id = ?
              AND status = 'rto_hold'
              AND rto_payment_deadline <= CURRENT_TIMESTAMP
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->rowCount() === 1;
    }

    // Calcula a carga restante da rota, incluindo apenas a encomenda
    // em RTO que o courier pretende retomar
    public function getRemainingLoad(int $routeId, int $orderId): array
    {
        $sql = "
            SELECT
                COALESCE(SUM(COALESCE(o.real_weight_kg, o.declared_weight_kg)), 0) AS weight_kg,
                COALESCE(SUM(o.declared_volume_m3), 0) AS volume_m3
            FROM route_stop rs
            INNER JOIN orders o
                ON o.order_id = rs.order_id
                AND o.attempt = rs.attempt_no
            WHERE rs.route_id = ?
              AND rs.delivered_at IS NULL
              AND (
                  o.status IN ('initiated', 'in_progress')
                  OR (o.status = 'rto_hold' AND o.order_id = ?)
              )
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId, $orderId]);

        return $stmt->fetch();
    }

    // Obtém os limites de capacidade do veículo associado à rota
    public function getVehicleCapacity(int $routeId): ?array
    {
        $sql = "
            SELECT
                v.max_weight_kg,
                v.max_vol_m3
            FROM route r
            INNER JOIN vehicle v
                ON v.vehicle_id = r.vehicle_id
            WHERE r.route_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        $vehicle = $stmt->fetch();

        return $vehicle ?: null;
    }

    // Conta as encomendas da rota que ainda estão pendentes
    public function countRemainingOrders(int $routeId): int
    {
        $sql = "
            SELECT COUNT(*)
            FROM route_stop rs
            INNER JOIN orders o
                ON o.order_id = rs.order_id
                AND o.attempt = rs.attempt_no
            WHERE rs.route_id = ?
              AND rs.delivered_at IS NULL
              AND o.status IN ('initiated', 'in_progress', 'rto_hold')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return (int) $stmt->fetchColumn();
    }

    // Termina a rota quando já não existem encomendas pendentes
    public function finishRoute(int $routeId): bool
    {
        $sql = "
            UPDATE route
            SET status = CASE
                    WHEN vehicle_id IS NULL THEN 'cancelled'
                    WHEN EXISTS (
                        SELECT 1
                        FROM route_stop rs
                        WHERE rs.route_id = route.route_id
                          AND rs.delivered_at IS NOT NULL
                    ) THEN 'completed'
                    ELSE 'cancelled'
                END,
                completed_at = CURRENT_TIMESTAMP
            WHERE route_id = ?
              AND status IN ('initiated', 'in_progress')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return $stmt->rowCount() === 1;
    }
}