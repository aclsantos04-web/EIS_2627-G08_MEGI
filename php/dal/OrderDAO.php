<?php

/* Página responsável pelo acesso às encomendas na base de dados. */

/* OrderDAO
 * Esta classe contém as operações SQL relacionadas com encomendas:
 * - criar uma nova encomenda;
 * - associar os produtos da encomenda através de order_line;
 * - listar as encomendas de um cliente;
 * - consultar os detalhes e produtos de uma encomenda.
 */

require_once __DIR__ . '/Database.php';

class OrderDAO
{
    // Ligação à base de dados
    private PDO $db;

    // Obtém a ligação à base de dados quando a classe é criada
    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Inicia uma transação na base de dados
    // (conjunto de operações que devem ser executadas como se fossem uma única operação)
    public function beginTransaction(): void
    {
        $this->db->beginTransaction();
    }

    // Confirma as operações realizadas na transação e guarda as alterações
    public function commit(): void
    {
        $this->db->commit();
    }

    // Desfaz as alterações caso ocorra um erro
    public function rollback(): void
    {
        if ($this->db->inTransaction()) {
            $this->db->rollBack();
        }
    }


    /* ========================================================
       CRIAR ENCOMENDA
       ======================================================== */

    // Cria uma encomenda e devolve o ID criado
    public function create(
        int $clientId,
        int $deliveryTypeId,
        int $tariffId,
        string $originAddress,
        float $originLat,
        float $originLong,
        string $destAddress,
        float $destLat,
        float $destLong,
        float $distanceKm,
        float $declaredWeightKg,
        float $declaredVolumeM3,
        float $price,
        ?string $notes
    ): int {

        $sql = "
            INSERT INTO orders (
                client_id,
                dtype_id,
                tariff_id,
                origin_address,
                origin_lat,
                origin_long,
                dest_address,
                dest_lat,
                dest_long,
                distance_km,
                declared_weight_kg,
                declared_volume_m3,
                price,
                notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([
            $clientId,
            $deliveryTypeId,
            $tariffId,
            $originAddress,
            $originLat,
            $originLong,
            $destAddress,
            $destLat,
            $destLong,
            $distanceKm,
            $declaredWeightKg,
            $declaredVolumeM3,
            $price,
            $notes
        ]);

        return (int) $this->db->lastInsertId();
    }

    // Associa um produto a uma encomenda
    public function addProduct(int $orderId, int $productId, int $quantity): void
    {
        $sql = "
            INSERT INTO order_line (
                order_id,
                product_id,
                quantity
            )
            VALUES (?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId, $productId, $quantity]);
    }


    /* ========================================================
       CONSULTAR ENCOMENDAS
       ======================================================== */

    // Lista todas as encomendas de um cliente
    public function getByClient(int $clientId): array
    {
        $sql = "
            SELECT
                o.order_id,
                o.origin_address,
                o.dest_address,
                o.status,
                o.price,
                o.created_at,
                o.rto_extra_fee,
                EXISTS (
                    SELECT 1
                    FROM payment p
                    WHERE p.order_id = o.order_id
                      AND p.purpose = 'rto_adjustment'
                      AND p.status = 'succeeded'
                      AND p.amount = o.rto_extra_fee
                ) AS rto_payment_confirmed,
                dt.name AS delivery_type
            FROM orders o
            INNER JOIN delivery_type dt
                ON dt.dtype_id = o.dtype_id
            WHERE o.client_id = ?
            ORDER BY o.created_at DESC, o.order_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$clientId]);

        $orders = $stmt->fetchAll();

        if (empty($orders)) {
            return $orders;
        }

        // Obtém os produtos associados às encomendas do cliente
        $sql = "
            SELECT
                ol.order_id,
                p.name,
                ol.quantity
            FROM order_line ol
            INNER JOIN orders o
                ON o.order_id = ol.order_id
            INNER JOIN product p
                ON p.product_id = ol.product_id
            WHERE o.client_id = ?
            ORDER BY p.name ASC, p.product_id ASC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$clientId]);

        // Agrupa os produtos pelo ID da encomenda
        $productsByOrder = [];

        foreach ($stmt->fetchAll() as $product) {
            $productsByOrder[$product['order_id']][] = [
                'name' => $product['name'],
                'quantity' => $product['quantity']
            ];
        }

        // Associa os produtos à respetiva encomenda
        foreach ($orders as &$order) {
            $order['products'] = $productsByOrder[$order['order_id']] ?? [];
        }

        unset($order);

        return $orders;
    }

    // Obtém os detalhes de uma encomenda pertencente ao cliente
    public function getById(int $orderId, int $clientId): ?array
    {
        $sql = "
            SELECT
                o.*,
                dt.name AS delivery_type,
                dt.estimated_time,
                u.name AS courier_name,
                v.license_plate,
                pod.pod_type,
                pod.submitted_at AS pod_submitted_at
            FROM orders o
            INNER JOIN delivery_type dt
                ON dt.dtype_id = o.dtype_id
            LEFT JOIN route_stop rs
                ON rs.order_id = o.order_id
                AND rs.attempt_no = o.attempt
            LEFT JOIN route r
                ON r.route_id = rs.route_id
                -- An order set aside on hold (WP4) stays with its courier,
                -- even if that route has since ended
                AND (r.status <> 'cancelled' OR o.status IN ('rto_hold', 'rto_expired'))
            LEFT JOIN `user` u
                ON u.user_id = r.courier_id
            LEFT JOIN vehicle v
                ON v.vehicle_id = r.vehicle_id
            LEFT JOIN proof_of_delivery pod
                ON pod.order_id = o.order_id
            WHERE o.order_id = ?
              AND o.client_id = ?
            ORDER BY r.route_id DESC
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId, $clientId]);

        $order = $stmt->fetch();

        return $order ?: null;
    }

    // Lista os produtos associados a uma encomenda
    public function getOrderProducts(int $orderId): array
    {
        $sql = "
            SELECT
                p.product_id,
                p.name,
                p.description,
                c.name AS category_name,
                p.weight_kg,
                p.volume_m3,
                ol.quantity
            FROM order_line ol
            INNER JOIN product p
                ON p.product_id = ol.product_id
            INNER JOIN category c
                ON c.category_id = p.category_id
            WHERE ol.order_id = ?
            ORDER BY p.name ASC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        return $stmt->fetchAll();
    }
}