<?php

/* RtoDAO
 * Responsável pelas operações SQL relacionadas com a resolução do RTO:
 * - atualizar o estado da encomenda após pagamento;
 * - registar o retorno à origem;
 * - verificar se todas as encomendas da rota foram entregues ou devolvidas à origem.
 */

require_once __DIR__ . '/Database.php';

class RtoDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Atualiza o estado de uma encomenda que se encontra em RTO Hold
    public function resolveHold(int $orderId, string $newStatus): bool
    {
        $sql = "
            UPDATE orders
            SET status = ?,
                completed_at = IF(? = 'returned', CURRENT_TIMESTAMP, completed_at)
            WHERE order_id = ?
              AND status = 'rto_hold'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$newStatus, $newStatus, $orderId]);

        return $stmt->rowCount() === 1;
    }

    // Calcula o peso e volume das encomendas ainda não concluídas
    public function getRemainingLoad(int $routeId): array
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
              AND o.status IN ('initiated', 'in_progress', 'rto_hold')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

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

    // Conta as encomendas da rota que ainda não foram entregues ou devolvidas
    public function countRemainingOrders(int $routeId): int
    {
        $sql = "
            SELECT COUNT(*)
            FROM route_stop rs
            INNER JOIN orders o
                ON o.order_id = rs.order_id
                AND o.attempt = rs.attempt_no
            WHERE rs.route_id = ?
              AND o.status IN ('initiated', 'in_progress', 'rto_hold')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$routeId]);

        return (int) $stmt->fetchColumn();
    }

    // Termina a rota quando todas as encomendas estiverem resolvidas
    public function finishRoute(int $routeId): bool
    {
        $sql = "
            UPDATE route
            SET status = CASE
                    WHEN vehicle_id IS NULL THEN 'cancelled'
                    ELSE 'completed'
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
