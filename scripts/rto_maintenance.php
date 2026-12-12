<?php

/* RTO Maintenance Script (WP4)
 *
 * Permite verificar os prazos de pagamento e expirar
 * encomendas em RTO mesmo quando nenhum utilizador
 * está a utilizar o website.
 *
 * Pode ser executado periodicamente através do Task Scheduler
 * no Windows ou do cron no macOS/Linux.
 */

// Impede a execução do script através do browser
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}

require_once __DIR__ . '/../php/bll/RtoMaintenanceService.php';

try {

    $maintenance = new RtoMaintenanceService();
    $maintenance->run();

    echo '[' . date('Y-m-d H:i:s') . '] RTO maintenance finished.' . PHP_EOL;

    exit(0);

} catch (Throwable $e) {

    fwrite(
        STDERR,
        '[' . date('Y-m-d H:i:s') . '] RTO maintenance failed: ' .
        $e->getMessage() . PHP_EOL
    );

    exit(1);
}
