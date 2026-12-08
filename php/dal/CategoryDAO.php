<?php
/* CategoryDAO */
/* Página responsável pelo acesso às categorias na base de dados. CategoryDAO.php -> tabela category*/

require_once __DIR__ . '/Database.php';

class CategoryDAO
{
    // Ligação à base de dados
    private PDO $db;

    // Obtém a ligação à base de dados quando a classe é criada
    public function __construct()
    {
        $this->db = Database::getConnection();
    }


    // Lista todas as categorias existentes
    public function getAll(): array
    {
        $sql = "
            SELECT
                category_id,
                name
            FROM category
            ORDER BY category_id
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute();

        return $stmt->fetchAll();
    }
}
