<?php

/* RtoSettingsDAO
 *
 * Consulta e atualiza a configuração do prazo
 * de pagamento do RTO.
 */

require_once __DIR__ . '/Database.php';

class RtoSettingsDAO
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    // Consulta a configuração atual do RTO
    public function getSettings(): ?array
    {
        $sql = "
            SELECT settings_id, payment_days, updated_at, updated_by
            FROM rto_settings
            WHERE settings_id = 1
        ";

        $stmt = $this->db->query($sql);
        $settings = $stmt->fetch();

        return $settings ?: null;
    }

    // Atualiza o prazo de pagamento definido pelo administrador
    public function updateSettings(int $paymentDays, int $adminId): void
    {
        $sql = "
            UPDATE rto_settings
            SET payment_days = ?,
                updated_by = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE settings_id = 1
        ";

        $stmt = $this->db->prepare($sql);
        $stmt->execute([$paymentDays, $adminId]);
    }
}
