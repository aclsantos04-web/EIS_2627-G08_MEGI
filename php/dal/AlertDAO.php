<?php

/*
 * AlertDAO
 * Handles database operations related to notifications
 * sent to couriers and Staff about vehicle documents.
 */

require_once __DIR__ . '/Database.php';

class AlertDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Retrieves a user's alerts: unread first, then the newest
    public function getByUser(int $userId, int $limit = 50): array
    {
        $sql = "
            SELECT
                a.alert_id,
                a.document_id,
                a.alert_type,
                a.message,
                a.is_read,
                a.created_at,
                d.vehicle_id
            FROM alert a
            LEFT JOIN vehicle_document d
                ON a.document_id = d.document_id
            WHERE a.user_id = ?
            ORDER BY a.is_read ASC,
                     a.created_at DESC,
                     a.alert_id DESC
            LIMIT " . max(1, $limit) . "
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$userId]);

        return $stmt->fetchAll();
    }


    // Sends one alert to one user
    public function create(
        int $userId,
        ?int $documentId,
        string $alertType,
        string $message
    ): int {

        $sql = "
            INSERT INTO alert (user_id, document_id, alert_type, message)
            VALUES (?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$userId, $documentId, $alertType, $message]);

        return (int) $this->db->lastInsertId();
    }


    // Sends an alert to one user, unless they already have the same
    // alert for the same document (so refreshing never duplicates it)
    public function createIfMissing(
        int $userId,
        int $documentId,
        string $alertType,
        string $message
    ): bool {

        $sql = "
            INSERT INTO alert (user_id, document_id, alert_type, message)
            SELECT ?, ?, ?, ?
            FROM DUAL
            WHERE NOT EXISTS (
                SELECT 1
                FROM alert
                WHERE user_id = ?
                  AND document_id = ?
                  AND alert_type = ?
            )
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $userId, $documentId, $alertType, $message,
            $userId, $documentId, $alertType
        ]);

        return $stmt->rowCount() === 1;
    }


    // Sends the same alert to every active Staff member who does not
    // have it yet. Returns how many alerts were created.
    public function createForStaffIfMissing(
        int $documentId,
        string $alertType,
        string $message
    ): int {

        $sql = "
            INSERT INTO alert (user_id, document_id, alert_type, message)
            SELECT u.user_id, ?, ?, ?
            FROM `user` u
            WHERE u.role = 'staff'
              AND u.account_status = 'active'
              AND NOT EXISTS (
                  SELECT 1
                  FROM alert a
                  WHERE a.user_id = u.user_id
                    AND a.document_id = ?
                    AND a.alert_type = ?
              )
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $documentId, $alertType, $message,
            $documentId, $alertType
        ]);

        return $stmt->rowCount();
    }


    // Marks one of the user's alerts as read
    public function markRead(int $alertId, int $userId): bool
    {
        $sql = "
            UPDATE alert
            SET is_read = TRUE
            WHERE alert_id = ?
              AND user_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$alertId, $userId]);

        return $stmt->rowCount() === 1;
    }


    // Marks all of the user's alerts as read
    public function markAllRead(int $userId): int
    {
        $sql = "
            UPDATE alert
            SET is_read = TRUE
            WHERE user_id = ?
              AND is_read = FALSE
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$userId]);

        return $stmt->rowCount();
    }
}
