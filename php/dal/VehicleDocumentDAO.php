<?php

/*
 * VehicleDocumentDAO
 * Handles database operations related to vehicle insurance
 * and inspection documents.
 */

require_once __DIR__ . '/Database.php';

class VehicleDocumentDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Retrieves every document of the given vehicles, newest first
    public function getByVehicleIds(array $vehicleIds): array
    {
        if (empty($vehicleIds)) {
            return [];
        }

        // One "?" per vehicle ID, so the IDs are still sent as parameters
        $placeholders = implode(',', array_fill(0, count($vehicleIds), '?'));

        $sql = "
            SELECT
                d.document_id,
                d.vehicle_id,
                d.doc_type,
                d.file_path,
                d.expiry_date,
                d.uploaded_at,
                d.review_status,
                d.reviewed_by,
                r.name AS reviewed_by_name,
                d.reviewed_at
            FROM vehicle_document d
            LEFT JOIN `user` r
                ON d.reviewed_by = r.user_id
            WHERE d.vehicle_id IN ($placeholders)
            ORDER BY d.uploaded_at DESC,
                     d.document_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute(array_values($vehicleIds));

        return $stmt->fetchAll();
    }


    // Adds a document as pending and returns its ID
    public function create(
        int $vehicleId,
        string $docType,
        string $filePath,
        string $expiryDate
    ): int {

        $sql = "
            INSERT INTO vehicle_document (
                vehicle_id,
                doc_type,
                file_path,
                expiry_date,
                review_status
            )
            VALUES (?, ?, ?, ?, 'pending')
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $vehicleId,
            $docType,
            $filePath,
            $expiryDate
        ]);

        return (int) $this->db->lastInsertId();
    }


    // Validates or rejects every pending document of a vehicle
    public function reviewPendingByVehicle(
        int $vehicleId,
        string $reviewStatus,
        int $staffId
    ): int {

        $sql = "
            UPDATE vehicle_document
            SET review_status = ?,
                reviewed_by = ?,
                reviewed_at = CURRENT_TIMESTAMP
            WHERE vehicle_id = ?
              AND review_status = 'pending'
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $reviewStatus,
            $staffId,
            $vehicleId
        ]);

        return $stmt->rowCount();
    }
}
