
<?php

/*
 * AccountApprovalService
 * Handles account approvals, rejections,
 * authorization and decision history.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/UserDAO.php';
require_once __DIR__ . '/../dal/AccountDecisionDAO.php';

class AccountApprovalService
{
    private PDO $db;
    private UserDAO $userDAO;
    private AccountDecisionDAO $decisionDAO;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->userDAO = new UserDAO();
        $this->decisionDAO = new AccountDecisionDAO();
    }

    // Determines which accounts the reviewer can manage
    private function getTargetRole(array $reviewer): string
    {
        if ($reviewer['account_status'] !== 'active') {
            throw new DomainException(
                'Your account is not active.', 403
            );
        }

        return match ($reviewer['role']) {
            'staff' => 'courier',
            'admin' => 'staff',
            default => throw new DomainException(
                'You do not have permission to manage approvals.', 403
            )
        };
    }

    // Retrieves accounts that the reviewer can manage
    public function getAccounts(array $reviewer): array
    {
        $targetRole = $this->getTargetRole($reviewer);

        return $this->userDAO->getAllUsers($targetRole);
    }

    // Retrieves the decision history of an authorized account
    public function getHistory(
        array $reviewer,
        int $userId
    ): array {

        $targetRole = $this->getTargetRole($reviewer);
        $user = $this->userDAO->getById($userId);

        if ($user === null) {
            throw new DomainException(
                'User not found.', 404
            );
        }

        if ($user['role'] !== $targetRole) {
            throw new DomainException(
                'You cannot review this account.', 403
            );
        }

        return $this->decisionDAO->getByUserId($userId);
    }

    // Approves or rejects an account and records the decision
    public function decide(
        array $reviewer,
        int $userId,
        string $decision,
        string $justification,
        string $expectedStatus
    ): array {

        $targetRole = $this->getTargetRole($reviewer);
        $justification = trim($justification);

        // Validate the decision
        if (!in_array(
            $decision,
            ['approved', 'rejected'],
            true
        )) {
            throw new InvalidArgumentException(
                'Invalid account decision.', 422
            );
        }

        // A justification is mandatory
        if ($justification === '' ||
            mb_strlen($justification) > 500) {

            throw new InvalidArgumentException(
                'A justification between 1 and 500 characters is required.',
                422
            );
        }

        if (!in_array(
            $expectedStatus,
            ['pending', 'active', 'rejected'],
            true
        )) {
            throw new InvalidArgumentException(
                'Invalid account status.', 422
            );
        }

        // Map the decision to the database account status
        $newStatus = $decision === 'approved'
            ? 'active'
            : 'rejected';

        $this->db->beginTransaction();

        try {

            // Revalidate the reviewer inside the transaction
            $currentReviewer = $this->userDAO
                ->getByIdForUpdate(
                    (int) $reviewer['user_id']
                );

            if ($currentReviewer === null ||
                $this->getTargetRole($currentReviewer)
                    !== $targetRole) {

                throw new DomainException(
                    'You no longer have permission to review accounts.',
                    403
                );
            }

            // Lock the account during the decision
            $user = $this->userDAO
                ->getByIdForUpdate($userId);

            if ($user === null) {
                throw new DomainException(
                    'User not found.', 404
                );
            }

            // Verify role permissions
            if ($user['role'] !== $targetRole) {
                throw new DomainException(
                    'You cannot manage this type of account.',
                    403
                );
            }

            $previousStatus = $user['account_status'];

            // Prevent decisions based on outdated information
            if ($previousStatus !== $expectedStatus) {
                throw new DomainException(
                    'The account status has changed. Please refresh and try again.',
                    409
                );
            }

            // Prevent duplicate decisions
            if ($previousStatus === $newStatus) {
                throw new DomainException(
                    'This account already has the selected status.',
                    409
                );
            }

            // Update the account status
            $updated = $this->userDAO->updateAccountStatus(
                $userId,
                $previousStatus,
                $newStatus
            );

            if (!$updated) {
                throw new DomainException(
                    'Unable to update the account status.',
                    409
                );
            }

            // Record the decision history
            $decisionId = $this->decisionDAO->create(
                $userId,
                (int) $reviewer['user_id'],
                $previousStatus,
                $decision,
                $justification
            );

            $this->db->commit();

            return [
                'user_id' => $userId,
                'decision_id' => $decisionId,
                'previous_status' => $previousStatus,
                'account_status' => $newStatus,
                'decision' => $decision
            ];

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $error;
        }
    }
}

