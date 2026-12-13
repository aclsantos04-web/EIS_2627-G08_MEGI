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
    private const VERSION = 6;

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
            $version = self::getVersion($db);

            if ($version < 2) {
                self::migrateRto($db);
                self::registerVersion($db, 2);
            }

            if ($version < 3) {
                self::migratePayments($db);
                self::migrateRoutes($db);
                self::migrateDispatch($db);
                self::registerVersion($db, 3);
            }

            if ($version < 4) {
                if (!self::columnExists($db, 'orders', 'pickup_required')) {
                    $db->exec("
                        ALTER TABLE orders
                        ADD COLUMN pickup_required TINYINT(1)
                        NOT NULL DEFAULT 0 AFTER reweighed_at
                    ");
                }

                self::registerVersion($db, 4);
            }

            if ($version < 5) {
                // Messages from the public Contact page
                $db->exec("
                    CREATE TABLE IF NOT EXISTS contact_message (
                      message_id  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                      name        VARCHAR(100) NOT NULL,
                      email       VARCHAR(150) NOT NULL,
                      subject     VARCHAR(50) NOT NULL,
                      message     VARCHAR(2000) NOT NULL,
                      is_read     BOOLEAN NOT NULL DEFAULT FALSE,
                      created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                      KEY idx_contact_created (created_at)
                    ) ENGINE=InnoDB
                ");

                self::registerVersion($db, 5);
            }

            if ($version < 6) {
                // Payments completed after their order was cancelled
                $db->exec("
                    ALTER TABLE payment
                    MODIFY status ENUM('pending','succeeded','failed','refund_due')
                        NOT NULL DEFAULT 'pending'
                ");

                self::registerVersion($db, 6);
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

    // Regista uma migração após a sua execução com sucesso
    private static function registerVersion(PDO $db, int $version): void
    {
        $stmt = $db->prepare("
            INSERT INTO schema_migration (version)
            VALUES (?)
        ");

        $stmt->execute([$version]);
    }


    /* ========================================================
       MIGRAÇÃO 2 — RTO PAYMENT DEADLINE (WP4)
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
        if (!self::indexExists($db, 'orders', 'idx_order_rto_deadline')) {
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


    /* ========================================================
       MIGRAÇÃO 3 — PAGAMENTOS, ROTAS E DISPATCH
       ======================================================== */

    // Atualiza a estrutura dos pagamentos (WP1)
    private static function migratePayments(PDO $db): void
    {
        // Guarda o endereço da página de pagamento do MockGateway
        if (!self::columnExists($db, 'payment', 'checkout_url')) {
            $db->exec("
                ALTER TABLE payment
                ADD COLUMN checkout_url VARCHAR(500)
                AFTER gateway_reference
            ");
        }
    }

    // Atualiza as restrições e os índices das rotas (WP2)
    private static function migrateRoutes(PDO $db): void
    {
        // Identifica o courier apenas enquanto a rota está ativa
        if (!self::columnExists($db, 'route', 'active_courier_id')) {
            $db->exec("
                ALTER TABLE route
                ADD COLUMN active_courier_id INT UNSIGNED AS
                    (IF(status IN ('initiated', 'in_progress'), courier_id, NULL))
                    STORED
            ");
        }

        // Garante que cada courier só pode ter uma rota ativa
        if (!self::indexExists($db, 'route', 'uq_route_one_active')) {
            $db->exec("
                ALTER TABLE route
                ADD UNIQUE KEY uq_route_one_active (active_courier_id)
            ");
        }

        // Facilita a consulta das rotas por courier e estado
        if (!self::indexExists($db, 'route', 'idx_route_courier_status')) {
            $db->exec("
                ALTER TABLE route
                ADD INDEX idx_route_courier_status (courier_id, status)
            ");
        }

        // Impede que a mesma tentativa de entrega esteja em várias rotas
        if (!self::indexExists($db, 'route_stop', 'uq_stop_order_attempt')) {
            $db->exec("
                ALTER TABLE route_stop
                ADD UNIQUE KEY uq_stop_order_attempt (order_id, attempt_no)
            ");
        }
    }

    // Atualiza os índices das propostas de entrega (WP3)
    private static function migrateDispatch(PDO $db): void
    {
        // Facilita a consulta das propostas por encomenda e resposta
        if (!self::indexExists($db, 'dispatch_proposal', 'idx_proposal_order_response')) {
            $db->exec("
                ALTER TABLE dispatch_proposal
                ADD INDEX idx_proposal_order_response (order_id, response)
            ");
        }
    }


    /* ========================================================
       MÉTODOS AUXILIARES
       ======================================================== */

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

    // Verifica se um índice já existe numa determinada tabela
    private static function indexExists(PDO $db, string $table, string $index): bool
    {
        $stmt = $db->prepare("
            SELECT COUNT(*)
            FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = ?
              AND INDEX_NAME = ?
        ");

        $stmt->execute([$table, $index]);

        return (int) $stmt->fetchColumn() > 0;
    }
}