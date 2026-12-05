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


    // Deletes the pending (not yet reviewed) document of one type and
    // returns the file paths that were removed from the database
    public function deletePendingByVehicleAndType(
        int $vehicleId,
        string $docType
    ): array {

        $sql = "
            SELECT file_path
            FROM vehicle_document
            WHERE vehicle_id = ?
              AND doc_type = ?
              AND review_status = 'pending'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$vehicleId, $docType]);

        $paths = $stmt->fetchAll(PDO::FETCH_COLUMN);

        $sql = "
            DELETE FROM vehicle_document
            WHERE vehicle_id = ?
              AND doc_type = ?
              AND review_status = 'pending'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$vehicleId, $docType]);

        return array_filter($paths);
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


    /* ---------- Document alerts ---------- */

    // Columns describing a document together with its vehicle and courier
    private const SELECT_WITH_VEHICLE = "
        SELECT
            d.document_id,
            d.vehicle_id,
            d.doc_type,
            d.file_path,
            d.expiry_date,
            d.uploaded_at,
            d.review_status,
            DATEDIFF(d.expiry_date, CURDATE()) AS days_left,
            v.license_plate,
            v.model,
            v.approval_status,
            v.courier_id,
            u.name AS courier_name
        FROM vehicle_document d
        INNER JOIN vehicle v
            ON d.vehicle_id = v.vehicle_id
        INNER JOIN `user` u
            ON v.courier_id = u.user_id
    ";

    // The document in force (latest validated) of each type, for
    // approved vehicles, that expires within $days days or has expired.
    // has_renewal = 1 when the courier already uploaded a newer one.
    public function getExpiringInForce(int $days): array
    {
        $sql = self::SELECT_WITH_VEHICLE . "
            WHERE v.approval_status = 'approved'
              AND d.review_status = 'validated'
              AND d.expiry_date <= CURDATE() + INTERVAL ? DAY
              AND d.document_id = (
                  SELECT d2.document_id
                  FROM vehicle_document d2
                  WHERE d2.vehicle_id = d.vehicle_id
                    AND d2.doc_type = d.doc_type
                    AND d2.review_status = 'validated'
                  ORDER BY d2.uploaded_at DESC, d2.document_id DESC
                  LIMIT 1
              )
            ORDER BY d.expiry_date ASC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$days]);
        $documents = $stmt->fetchAll();

        // Mark the ones that already have a renewal waiting for Staff
        $renewalKeys = [];
        foreach ($this->getPendingRenewals() as $renewal) {
            $renewalKeys[$renewal['vehicle_id'] . '-' . $renewal['doc_type']] = true;
        }

        foreach ($documents as &$document) {
            $key = $document['vehicle_id'] . '-' . $document['doc_type'];
            $document['has_renewal'] = isset($renewalKeys[$key]) ? 1 : 0;
        }
        unset($document);

        return $documents;
    }


    // Renewed documents waiting for Staff: pending uploads of approved
    // vehicles (a first upload is reviewed in Vehicle Approvals instead).
    // current_expiry_date = the date of the document still in force.
    public function getPendingRenewals(): array
    {
        $sql = "
            SELECT
                p.document_id,
                p.vehicle_id,
                p.doc_type,
                p.file_path,
                p.expiry_date,
                p.uploaded_at,
                v.license_plate,
                v.model,
                v.courier_id,
                u.name AS courier_name,
                (
                    SELECT c.expiry_date
                    FROM vehicle_document c
                    WHERE c.vehicle_id = p.vehicle_id
                      AND c.doc_type = p.doc_type
                      AND c.review_status = 'validated'
                    ORDER BY c.uploaded_at DESC, c.document_id DESC
                    LIMIT 1
                ) AS current_expiry_date
            FROM vehicle_document p
            INNER JOIN vehicle v
                ON p.vehicle_id = v.vehicle_id
            INNER JOIN `user` u
                ON v.courier_id = u.user_id
            WHERE p.review_status = 'pending'
              AND v.approval_status = 'approved'
            ORDER BY p.uploaded_at ASC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute();

        return $stmt->fetchAll();
    }


    // Locks one document (and reads its vehicle) while Staff review it
    public function getByIdForUpdate(int $documentId): ?array
    {
        $sql = self::SELECT_WITH_VEHICLE . "
            WHERE d.document_id = ?
            FOR UPDATE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$documentId]);

        $document = $stmt->fetch();

        return $document ?: null;
    }


    // Reads one document with its vehicle and courier
    public function getByIdWithVehicle(int $documentId): ?array
    {
        $sql = self::SELECT_WITH_VEHICLE . "
            WHERE d.document_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$documentId]);

        $document = $stmt->fetch();

        return $document ?: null;
    }


    // Validates or rejects one pending document
    public function setReviewStatus(
        int $documentId,
        string $reviewStatus,
        int $staffId
    ): bool {

        $sql = "
            UPDATE vehicle_document
            SET review_status = ?,
                reviewed_by = ?,
                reviewed_at = CURRENT_TIMESTAMP
            WHERE document_id = ?
              AND review_status = 'pending'
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$reviewStatus, $staffId, $documentId]);

        return $stmt->rowCount() === 1;
    }
}
