<?php

/*
 * UserDAO
 * Handles all database operations related to users.
 */

require_once __DIR__ . '/Database.php';

class UserDAO
{
    private PDO $db;

    // Obtains the shared database connection
    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Finds a user by ID
    public function getById(int $userId): ?array
    {
        $sql = "SELECT * FROM `user` WHERE user_id = ?";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$userId]);

        $user = $stmt->fetch();

        return $user ?: null;
    }

    // Finds a user by username
    public function getByUsername(string $username): ?array
    {
        $sql = "SELECT * FROM `user` WHERE username = ?";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$username]);

        $user = $stmt->fetch();

        return $user ?: null;
    }

    // Finds a user by email
    public function getByEmail(string $email): ?array
    {
        $sql = "SELECT * FROM `user` WHERE email = ?";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$email]);

        $user = $stmt->fetch();

        return $user ?: null;
    }

    // Finds a user by NIF
    public function getByNif(string $nif): ?array
    {
        $sql = "SELECT * FROM `user` WHERE nif = ?";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$nif]);

        $user = $stmt->fetch();

        return $user ?: null;
    }

    // Finds a user by username or email
    public function getByLogin(string $identifier): ?array
    {
        if (str_contains($identifier, '@')) {
            return $this->getByEmail($identifier);
        }

        return $this->getByUsername($identifier);
    }

    // Creates a new user and returns its ID
    public function create(
        string $username,
        string $passwordHash,
        string $email,
        string $name,
        ?string $phone,
        ?string $nif,
        string $role,
        string $accountStatus
    ): int {
        $sql = "
            INSERT INTO `user` (
                username,
                password_hash,
                email,
                name,
                phone,
                nif,
                role,
                account_status
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $username,
            $passwordHash,
            $email,
            $name,
            $phone,
            $nif,
            $role,
            $accountStatus
        ]);

        return (int) $this->db->lastInsertId();
    }
    
    
    // Updates the authenticated user's personal information
    public function updateProfile(
        int $userId,
        string $name,
        string $email,
        string $phone,
        string $nif,
        ?string $passwordHash = null
    ): void {

        $sql = "
            UPDATE `user`
            SET name = ?,
                email = ?,
                phone = ?,
                nif = ?,
                password_hash = COALESCE(?, password_hash)
            WHERE user_id = ?
              AND account_status = 'active'
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $name,
            $email,
            $phone,
            $nif,
            $passwordHash,
            $userId
        ]);
    }


    // Updates or removes the user's profile photo
    public function updateProfilePhoto(
        int $userId,
        ?string $photoPath
    ): void {

        $sql = "
            UPDATE `user`
            SET profile_photo = ?
            WHERE user_id = ?
              AND account_status = 'active'
        ";

        $stmt = $this->db->prepare($sql);

        $stmt->execute([
            $photoPath,
            $userId
        ]);
    }


// Retrieves users without exposing password hashes
public function getAllUsers(?string $role = null): array
{
    $sql = "
        SELECT
            user_id,
            username,
            name,
            email,
            phone,
            nif,
            role,
            account_status,
            created_at
        FROM `user`
    ";

    $params = [];

    if ($role !== null) {
        $sql .= " WHERE role = ?";
        $params[] = $role;
    }

    $sql .= " ORDER BY created_at DESC, user_id DESC";

    $stmt = $this->db->prepare($sql);
    $stmt->execute($params);

    return $stmt->fetchAll();
}


// Retrieves and locks an account during a decision
public function getByIdForUpdate(int $userId): ?array
{
    $sql = "
        SELECT
            user_id,
            username,
            name,
            email,
            phone,
            nif,
            role,
            account_status,
            created_at
        FROM `user`
        WHERE user_id = ?
        FOR UPDATE
    ";

    $stmt = $this->db->prepare($sql);
    $stmt->execute([$userId]);

    $user = $stmt->fetch();

    return $user ?: null;
}


// Updates the approval status of a user
public function updateAccountStatus(
    int $userId,
    string $previousStatus,
    string $newStatus
): bool {

    $sql = "
        UPDATE `user`
        SET account_status = ?
        WHERE user_id = ?
          AND account_status = ?
    ";

    $stmt = $this->db->prepare($sql);

    $stmt->execute([
        $newStatus,
        $userId,
        $previousStatus
    ]);

    return $stmt->rowCount() === 1;
}

// Updates user details through the admin panel
public function updateUserDetails(
    int $userId,
    string $name,
    string $email
): void {

    $sql = "
        UPDATE `user`
        SET name = ?,
            email = ?
        WHERE user_id = ?
    ";

    $stmt = $this->db->prepare($sql);

    $stmt->execute([
        $name,
        $email,
        $userId
    ]);
}

}

