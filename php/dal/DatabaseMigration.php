<?php

/* DatabaseMigration
 *
 * Atualiza automaticamente a estrutura da base de dados,
 * sem eliminar os dados existentes.
 *
 * Cada migração é registada após ser executada com sucesso,
 * evitando que seja executada novamente.
 */

class DatabaseMigration
{
    private const VERSION = 2;

    public static function migrate(PDO $db): void
    {
        // Verifica se a base de dados já está atualizada
        $db->exec("
            CREATE TABLE IF NOT EXISTS schema_migration (
                version INT UNSIGNED PRIMARY KEY,
                applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        ");

        if (self::getVersion($db) >= self::VERSION) {
            return;
        }

        // Impede que dois pedidos executem a mesma migração em simultâneo
        $lockName = 'cms_migration_' . $db->query("SELECT DATABASE()")->fetchColumn();
        $stmt = $db->prepare("SELECT GET_LOCK(?, 10)");
        $stmt->execute([$lockName]);

        if ((int) $stmt->fetchColumn() !== 1) {
            throw new RuntimeException('Could not lock database migration.');
        }

        try {
            // Confirma novamente a versão após obter o bloqueio
            if (self::getVersion($db) < self::VERSION) {
                self::migrateRto($db);

                $stmt = $db->prepare("
                    INSERT INTO schema_migration (version)
                    VALUES (?)
                ");
                $stmt->execute([self::VERSION]);
            }
        } finally {
            $stmt = $db->prepare("SELECT RELEASE_LOCK(?)");
            $stmt->execute([$lockName]);
        }
    }

    // Consulta a última versão aplicada à base de dados
    private static function getVersion(PDO $db): int
    {
        return (int) $db->query("
            SELECT COALESCE(MAX(version), 0)
            FROM schema_migration
        ")->fetchColumn();
    }

    /* ========================================================
       MIGRAÇÃO — RTO PAYMENT DEADLINE (WP4)
       ======================================================== */

    private static function migrateRto(PDO $db): void
    {
        // Cria a configuração do prazo de pagamento do RTO
        $db->exec("
            CREATE TABLE IF NOT EXISTS rto_settings (
                settings_id TINYINT UNSIGNED PRIMARY KEY DEFAULT 1 CHECK (settings_id = 1),
                payment_days SMALLINT UNSIGNED NOT NULL DEFAULT 7 CHECK (payment_days > 0),
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                updated_by INT UNSIGNED,
                CONSTRAINT fk_rto_settings_admin
                    FOREIGN KEY (updated_by) REFERENCES `user`(user_id)
            ) ENGINE=InnoDB
        ");

        // Define sete dias como prazo inicial, sem substituir configurações existentes
        $db->exec("
            INSERT IGNORE INTO rto_settings (settings_id, payment_days)
            VALUES (1, 7)
        ");

        // Acrescenta o estado rto_expired sem remover os estados existentes
        $status = $db->query("
            SHOW COLUMNS FROM orders LIKE 'status'
        ")->fetch();

        if (!$status) {
            throw new RuntimeException('Order status column not found.');
        }

        if (!str_contains($status['Type'], "'rto_expired'")) {
            $newType = substr($status['Type'], 0, -1) . ",'rto_expired')";

            $db->exec("
                ALTER TABLE orders
                MODIFY COLUMN status $newType
                NOT NULL DEFAULT 'pending_payment'
            ");
        }

        // Acrescenta a data limite de pagamento
        if (!self::columnExists($db, 'orders', 'rto_payment_deadline')) {
            $db->exec("
                ALTER TABLE orders
                ADD COLUMN rto_payment_deadline DATETIME AFTER rto_reason
            ");
        }

        // Acrescenta a data de expiração do RTO
        if (!self::columnExists($db, 'orders', 'rto_expired_at')) {
            $db->exec("
                ALTER TABLE orders
                ADD COLUMN rto_expired_at DATETIME AFTER rto_payment_deadline
            ");
        }

        // Cria um índice para facilitar a identificação de prazos expirados
        $index = $db->query("
            SHOW INDEX FROM orders
            WHERE Key_name = 'idx_order_rto_deadline'
        ")->fetch();

        if (!$index) {
            $db->exec("
                ALTER TABLE orders
                ADD INDEX idx_order_rto_deadline (status, rto_payment_deadline)
            ");
        }

        // Atribui um prazo às encomendas RTO já existentes
        $db->exec("
            UPDATE orders
            SET rto_payment_deadline = DATE_ADD(reweighed_at, INTERVAL 7 DAY)
            WHERE rto_extra_fee IS NOT NULL
              AND reweighed_at IS NOT NULL
              AND rto_payment_deadline IS NULL
        ");
    }

    // Verifica se uma coluna já existe numa determinada tabela
    private static function columnExists(PDO $db, string $table, string $column): bool
    {
        $stmt = $db->prepare("
            SELECT COUNT(*)
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = ?
              AND COLUMN_NAME = ?
        ");
        $stmt->execute([$table, $column]);

        return (int) $stmt->fetchColumn() > 0;
    }
}