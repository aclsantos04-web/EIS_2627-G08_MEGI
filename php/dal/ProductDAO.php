<?php

/* Página responsável pelo acesso aos produtos na base de dados. */

/*
 * ProductDAO
 *
 * Esta classe contém as operações SQL relacionadas com produtos:
 * - listar os produtos de um cliente;
 * - procurar um produto específico;
 * - verificar se uma categoria existe;
 * - criar produtos;
 * - verificar se um produto já está associado a uma encomenda;
 * - eliminar produtos.
 */

require_once __DIR__ . '/Database.php';

class ProductDAO
{
    // Ligação à base de dados
    private PDO $db;

    // Obtém a ligação à base de dados quando a classe é criada
    public function __construct()
    {
        $this->db = Database::getConnection();
    }


    // Lista todos os produtos de um cliente
    public function getByClient(int $clientId): array
    {
        $sql = "
            SELECT
                p.product_id,
                p.client_id,
                p.category_id,
                c.name AS category_name,
                p.name,
                p.description,
                p.weight_kg,
                p.volume_m3,
                p.created_at
            FROM product p
            INNER JOIN category c
                ON c.category_id = p.category_id
            WHERE p.client_id = ?
            ORDER BY p.created_at DESC,
                     p.product_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$clientId]);

        return $stmt->fetchAll();
    }


    // Procura um produto específico de um cliente
    public function getById(
        int $productId,
        int $clientId
    ): ?array {

        $sql = "
            SELECT
                p.product_id,
                p.client_id,
                p.category_id,
                c.name AS category_name,
                p.name,
                p.description,
                p.weight_kg,
                p.volume_m3,
                p.created_at
            FROM product p
            INNER JOIN category c
                ON c.category_id = p.category_id
            WHERE p.product_id = ?
              AND p.client_id = ?
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $productId,
            $clientId
        ]);

        $product = $stmt->fetch();

        return $product ?: null;
    }


    // Verifica se uma categoria existe
    public function categoryExists(int $categoryId): bool
    {
        $sql = "
            SELECT 1
            FROM category
            WHERE category_id = ?
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$categoryId]);

        return $stmt->fetchColumn() !== false;
    }


    // Cria um novo produto e devolve o ID criado
    public function create(
        int $clientId,
        int $categoryId,
        string $name,
        string $description,
        float $weightKg,
        float $volumeM3
    ): int {

        $sql = "
            INSERT INTO product (
                client_id,
                category_id,
                name,
                description,
                weight_kg,
                volume_m3
            )
            VALUES (?, ?, ?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $clientId,
            $categoryId,
            $name,
            $description,
            $weightKg,
            $volumeM3
        ]);

        return (int) $this->db->lastInsertId();
    }


    // Verifica se um produto já está associado a uma encomenda
    public function isUsedInOrder(int $productId): bool
    {
        $sql = "
            SELECT 1
            FROM order_line
            WHERE product_id = ?
            LIMIT 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$productId]);

        return $stmt->fetchColumn() !== false;
    }


    // Elimina um produto se pertencer ao cliente
    public function delete(
        int $productId,
        int $clientId
    ): bool {

        $sql = "
            DELETE FROM product
            WHERE product_id = ?
              AND client_id = ?
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $productId,
            $clientId
        ]);

        return $stmt->rowCount() === 1;
    }
}