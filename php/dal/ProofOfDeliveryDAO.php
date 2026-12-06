<?php

/*
 * ProofOfDeliveryDAO
 * Handles database operations related to the electronic proof of
 * delivery (e-POD): a signature or photo saved for each delivered order.
 */

require_once __DIR__ . '/Database.php';

class ProofOfDeliveryDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Saves the proof for one order and returns its ID
    public function create(
        int $orderId,
        int $routeId,
        string $podType,
        string $filePath
    ): int {

        $sql = "
            INSERT INTO proof_of_delivery (order_id, route_id, pod_type, file_path)
            VALUES (?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId, $routeId, $podType, $filePath]);

        return (int) $this->db->lastInsertId();
    }

    // The proof of one order, or null
    public function getByOrderId(int $orderId): ?array
    {
        $sql = "
            SELECT pod_id, order_id, route_id, pod_type, file_path, submitted_at
            FROM proof_of_delivery
            WHERE order_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$orderId]);

        $proof = $stmt->fetch();

        return $proof ?: null;
    }
}
