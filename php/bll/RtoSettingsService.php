<?php

/* RtoSettingsService
 *
 * Regras de negócio da configuração do RTO:
 * - consultar o prazo de pagamento em vigor;
 * - validar o novo prazo;
 * - permitir a alteração apenas pelo administrador.
 */

require_once __DIR__ . '/../dal/RtoSettingsDAO.php';

class RtoSettingsService
{
    private RtoSettingsDAO $rtoSettingsDAO;

    public function __construct()
    {
        $this->rtoSettingsDAO = new RtoSettingsDAO();
    }

    // Verifica as permissões do administrador
    private function requireAdmin(array $admin): void
    {
        if ($admin['role'] !== 'admin' || $admin['account_status'] !== 'active') {
            throw new DomainException('Only administrators can manage RTO settings.', 403);
        }
    }

    // Consulta a configuração atual
    public function getSettings(): array
    {
        $settings = $this->rtoSettingsDAO->getSettings();

        if ($settings === null) {
            throw new RuntimeException('RTO settings are not available.');
        }

        return [
            'settings_id' => (int) $settings['settings_id'],
            'payment_days' => (int) $settings['payment_days'],
            'updated_at' => $settings['updated_at'],
            'updated_by' => $settings['updated_by'] === null
                ? null
                : (int) $settings['updated_by']
        ];
    }

    // Consulta o prazo utilizado no momento da pesagem
    public function getPaymentDays(): int
    {
        return $this->getSettings()['payment_days'];
    }

    // Atualiza o prazo de pagamento do RTO
    public function updateSettings(array $admin, int $paymentDays): array
    {
        $this->requireAdmin($admin);

        // O prazo deve corresponder a um número inteiro positivo de dias
        if ($paymentDays < 1 || $paymentDays > 365) {
            throw new InvalidArgumentException('Payment deadline must be between 1 and 365 days.', 422);
        }

        $this->getSettings();

        $this->rtoSettingsDAO->updateSettings(
            $paymentDays, (int) $admin['user_id']
        );

        return $this->getSettings();
    }
}
