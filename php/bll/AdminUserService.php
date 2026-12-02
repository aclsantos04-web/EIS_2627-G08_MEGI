
<?php

/*
 * AdminUserService
 * Handles administrative user management.
 */

require_once __DIR__ . '/../dal/UserDAO.php';

class AdminUserService
{
    private UserDAO $userDAO;

    public function __construct()
    {
        $this->userDAO = new UserDAO();
    }

    // Verifies administrator permissions
    private function requireAdmin(array $reviewer): void
    {
        if ($reviewer['role'] !== 'admin' ||
            $reviewer['account_status'] !== 'active') {

            throw new DomainException(
                'Access denied.', 403
            );
        }
    }

    // Retrieves registered users
    public function getUsers(array $reviewer): array
    {
        $this->requireAdmin($reviewer);

        return $this->userDAO->getAllUsers();
    }
    
// Validates and updates a user's personal details
public function updateUser(
    array $reviewer,
    int $userId,
    string $name,
    string $email
): array {

    $this->requireAdmin($reviewer);

    $name = trim($name);
    $email = trim($email);

    $user = $this->userDAO->getById($userId);

    if ($user === null) {
        throw new DomainException(
            'User not found.', 404
        );
    }

    // Validate name
    if (mb_strlen($name) < 2 ||
        mb_strlen($name) > 120) {

        throw new InvalidArgumentException(
            'Please enter a valid full name.', 422
        );
    }

    // Validate email
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) ||
        mb_strlen($email) > 120) {

        throw new InvalidArgumentException(
            'Please enter a valid email address.', 422
        );
    }

    // Prevent duplicate emails
    $existingUser = $this->userDAO->getByEmail($email);

    if ($existingUser !== null &&
        (int) $existingUser['user_id'] !== $userId) {

        throw new DomainException(
            'This email is already used by another account.',
            409
        );
    }

    try {

        $this->userDAO->updateUserDetails(
            $userId,
            $name,
            $email
        );

    } catch (PDOException $e) {

        if (($e->errorInfo[1] ?? null) === 1062) {
            throw new DomainException(
                'This email is already used by another account.',
                409
            );
        }

        throw $e;
    }

    return [
        'user_id' => $userId,
        'name' => $name,
        'email' => $email
    ];
}

}

