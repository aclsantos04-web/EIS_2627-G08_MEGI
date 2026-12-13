<?php

/*
 * ContactService
 * Business rules for the public Contact page:
 * - validates the message (same rules as the form in contact.html);
 * - saves it, so the Admin can read it on the dashboard;
 * - at most 5 messages per e-mail address per hour.
 */

require_once __DIR__ . '/../dal/ContactMessageDAO.php';

class ContactService
{
    private const SUBJECTS = ['general', 'delivery', 'tracking', 'account', 'careers', 'other'];
    private const MAX_PER_HOUR = 5;

    private ContactMessageDAO $dao;

    public function __construct()
    {
        $this->dao = new ContactMessageDAO();
    }

    public function send(array $input): array
    {
        $name = trim((string) ($input['name'] ?? ''));
        $email = trim((string) ($input['email'] ?? ''));
        $subject = trim((string) ($input['subject'] ?? ''));
        $message = trim((string) ($input['message'] ?? ''));

        if (mb_strlen($name) < 2 || mb_strlen($name) > 100) {
            throw new InvalidArgumentException('Please enter your full name.', 422);
        }

        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false || mb_strlen($email) > 150) {
            throw new InvalidArgumentException('Please enter a valid email address.', 422);
        }

        if (!in_array($subject, self::SUBJECTS, true)) {
            throw new InvalidArgumentException('Please select a subject.', 422);
        }

        if (mb_strlen($message) < 10 || mb_strlen($message) > 2000) {
            throw new InvalidArgumentException('The message must have between 10 and 2000 characters.', 422);
        }

        if ($this->dao->countRecentByEmail($email) >= self::MAX_PER_HOUR) {
            throw new DomainException('Too many messages from this address. Please try again later.', 429);
        }

        return ['message_id' => $this->dao->create($name, $email, $subject, $message)];
    }

    // Admin dashboard: latest messages and how many are unread
    public function getInbox(int $limit = 20): array
    {
        $messages = array_map(function (array $row): array {
            return [
                'message_id' => (int) $row['message_id'],
                'name' => $row['name'],
                'email' => $row['email'],
                'subject' => $row['subject'],
                'message' => $row['message'],
                'is_read' => (bool) $row['is_read'],
                'created_at' => $row['created_at']
            ];
        }, $this->dao->getLatest($limit));

        return ['unread' => $this->dao->countUnread(), 'messages' => $messages];
    }

    public function markRead($messageId): void
    {
        if (!is_numeric($messageId) || (int) $messageId <= 0) {
            throw new InvalidArgumentException('Invalid message.', 422);
        }

        if (!$this->dao->markRead((int) $messageId)) {
            throw new DomainException('Message not found.', 404);
        }
    }
}
