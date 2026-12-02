
<?php

/*
 * AccountDecisionDAO
 * Handles database operations related to account
 * approval and rejection decisions.
 */

require_once __DIR__ . '/Database.php';

class AccountDecisionDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Retrieves the decision history of a user
    public function getByUserId(int $userId): array
    {
        $sql = "
            SELECT
                ad.decision_id,
                ad.user_id,
                ad.decided_by,
                ad.previous_status,
                ad.decision,
                ad.justification,
                ad.decided_at,
                u.name AS decided_by_name
            FROM account_decision ad
            INNER JOIN `user` u
                ON ad.decided_by = u.user_id
            WHERE ad.user_id = ?
            ORDER BY ad.decided_at DESC,
                     ad.decision_id DESC
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$userId]);

        return $stmt->fetchAll();
    }

    // Records a new account approval or rejection
    public function create(
        int $userId,
        int $decidedBy,
        string $previousStatus,
        string $decision,
        string $justification
    ): int {

        $sql = "
            INSERT INTO account_decision (
                user_id,
                decided_by,
                previous_status,
                decision,
                justification
            )
            VALUES (?, ?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $userId,
            $decidedBy,
            $previousStatus,
            $decision,
            $justification
        ]);

        return (int) $this->db->lastInsertId();
    }
}

