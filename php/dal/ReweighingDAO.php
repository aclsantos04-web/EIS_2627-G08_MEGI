<?php

/* ReweighingDAO
 * Responsável pelas operações SQL relacionadas com o WP4:
 * - consultar a encomenda atribuída ao courier;
 * - registar o peso real da encomenda;
 * - atualizar o estado e os encargos adicionais de RTO;
 * - guardar a data limite de pagamento do RTO.
 */

require_once __DIR__ . '/Database.php';

class ReweighingDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Obtém a encomenda apenas se estiver atribuída ao courier autenticado
    // Bloqueia o registo durante a transação para evitar alterações simultâneas
    public function getCourierOrderForUpdate(int $orderId, int $courierId): ?array
    {
        $sql = "
            SELECT
                o.*,
                dt.price_multiplier,
                r.route_id,
                r.status AS route_status
            FROM orders o
            INNER JOIN delivery_type dt
                ON dt.dtype_id = o.dtype_id
            INNER JOIN route_stop rs
                ON rs.order_id = o.order_id
                AND rs.attempt_no = o.attempt
            INNER JOIN route r
                ON r.route_id = rs.route_id
            WHERE o.order_id = ?
              AND r.courier_id = ?
              AND r.status IN ('initiated', 'in_progress')
              AND rs.delivered_at IS NULL
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId, $courierId]);

        $order = $stmt->fetch();

        return $order ?: null;
    }

    // Confirma uma nova recolha mantendo a pesagem anterior
    public function confirmNewPickup(int $orderId): bool
    {
        $sql = "
            UPDATE orders
            SET pickup_required = 0
            WHERE order_id = ?
              AND pickup_required = 1
              AND status IN ('initiated', 'in_progress')
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->rowCount() === 1;
    }    
    
    // Regista o peso real sem alterar o estado da encomenda
    public function saveRealWeight(int $orderId, int $courierId, float $realWeight): bool
    {
        $sql = "
            UPDATE orders
            SET real_weight_kg = ?,
                reweighed_by = ?,
                reweighed_at = CURRENT_TIMESTAMP
            WHERE order_id = ?
              AND status IN ('initiated', 'in_progress')
              AND reweighed_at IS NULL
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$realWeight, $courierId, $orderId]);

        return $stmt->rowCount() === 1;
    }

    // Regista o peso real, define o prazo de pagamento e coloca a encomenda em RTO Hold
    public function placeOnRtoHold(
        int $orderId,
        int $courierId,
        float $realWeight,
        float $extraFee,
        string $reason,
        int $paymentDays
    ): bool {
        $sql = "
            UPDATE orders
            SET real_weight_kg = ?,
                reweighed_by = ?,
                reweighed_at = CURRENT_TIMESTAMP,
                rto_extra_fee = ?,
                rto_reason = ?,
                rto_payment_deadline = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? DAY),
                status = 'rto_hold'
            WHERE order_id = ?
              AND status IN ('initiated', 'in_progress')
              AND reweighed_at IS NULL
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$realWeight, $courierId, $extraFee, $reason, $paymentDays, $orderId]);

        return $stmt->rowCount() === 1;
    }

    // Consulta a data limite de pagamento atribuída à encomenda
    public function getPaymentDeadline(int $orderId): ?string
    {
        $sql = "
            SELECT rto_payment_deadline
            FROM orders
            WHERE order_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        $deadline = $stmt->fetchColumn();

        return $deadline === false || $deadline === null ? null : $deadline;
    }
}