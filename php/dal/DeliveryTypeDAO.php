<?php

/* Página responsável pelo acesso aos tipos de entrega na base de dados. */
/* DeliveryTypeDAO.php -> tabela delivery_type */

require_once __DIR__ . '/Database.php';

class DeliveryTypeDAO
{
    // Ligação à base de dados
    private PDO $db;

    // Obtém a ligação à base de dados quando a classe é criada
    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Lista todos os tipos de entrega existentes
    public function getAll(): array
    {
        $sql = "
            SELECT
                dtype_id,
                name,
                price_multiplier,
                estimated_time
            FROM delivery_type
            ORDER BY dtype_id
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute();

        return $stmt->fetchAll();
    }
}
