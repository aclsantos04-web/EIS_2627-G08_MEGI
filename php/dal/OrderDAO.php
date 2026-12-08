<?php

/* Página responsável pelo acesso às encomendas na base de dados. */

/* OrderDAO
 * Esta classe contém as operações SQL relacionadas com encomendas:
 * - criar uma nova encomenda;
 * - associar os produtos da encomenda através de order_line.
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
    // (conjunto de operações na base de dados que devem ser executadas como se fossem uma única operação)
    public function beginTransaction(): void
    {
        $this->db->beginTransaction();
    }


    // Confirma as operações realizadas na transação, confirma e guarda as alterações.
    public function commit(): void
    {
        $this->db->commit();
    }


    // 	Desfaz as alterações caso ocorra um erro.
    public function rollback(): void
    {
        if ($this->db->inTransaction()) {
            $this->db->rollBack();
        }
    }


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
    public function addProduct(
        int $orderId,
        int $productId,
        int $quantity
    ): void {

        $sql = "
            INSERT INTO order_line (
                order_id,
                product_id,
                quantity
            )
            VALUES (?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $orderId,
            $productId,
            $quantity
        ]);
    }
}
