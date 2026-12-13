<?php

/*
 * ContactMessageDAO
 * Messages sent from the public Contact page (contact_message table).
 */

require_once __DIR__ . '/Database.php';

class ContactMessageDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Saves a new message and returns its id
    public function create(string $name, string $email, string $subject, string $message): int
    {
        $sql = "
            INSERT INTO contact_message (name, email, subject, message)
            VALUES (?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$name, $email, $subject, $message]);

        return (int) $this->db->lastInsertId();
    }

    // How many messages this e-mail address sent in the last hour
    // (a simple limit against someone flooding the form)
    public function countRecentByEmail(string $email): int
    {
        $sql = "
            SELECT COUNT(*)
            FROM contact_message
            WHERE email = ?
              AND created_at >= NOW() - INTERVAL 1 HOUR
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$email]);

        return (int) $stmt->fetchColumn();
    }

    // The newest messages, unread first
    public function getLatest(int $limit): array
    {
        $sql = "
            SELECT message_id, name, email, subject, message, is_read, created_at
            FROM contact_message
            ORDER BY is_read ASC, created_at DESC, message_id DESC
            LIMIT ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->bindValue(1, $limit, PDO::PARAM_INT);
        $stmt->execute();

        return $stmt->fetchAll();
    }

    // Marks one message as read; false if it doesn't exist
    public function markRead(int $messageId): bool
    {
        $sql = "
            UPDATE contact_message
            SET is_read = TRUE
            WHERE message_id = ?
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$messageId]);

        return $stmt->rowCount() === 1 || $this->exists($messageId);
    }

    private function exists(int $messageId): bool
    {
        $stmt = $this->db->prepare("SELECT 1 FROM contact_message WHERE message_id = ?");
        $stmt->execute([$messageId]);

        return $stmt->fetchColumn() !== false;
    }

    public function countUnread(): int
    {
        return (int) $this->db->query("
            SELECT COUNT(*)
            FROM contact_message
            WHERE is_read = FALSE
        ")->fetchColumn();
    }
}
