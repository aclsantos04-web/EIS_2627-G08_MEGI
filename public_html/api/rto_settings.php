<?php

/* RTO Settings API
 *
 * GET: consulta a configuração atual do RTO.
 * PUT: atualiza o prazo de pagamento.
 *
 * Acesso exclusivo ao administrador.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/RtoSettingsService.php';

JsonResponse::requireMethod('GET', 'PUT');

header('Cache-Control: no-store');

try {

    $admin = AuthSession::requireUser('admin');
    $service = new RtoSettingsService();

    // ---------- Consultar configuração ----------

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        JsonResponse::success($service->getSettings());
    }

    // ---------- Atualizar configuração ----------

    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error('Content-Type must be application/json.', 415);
    }

    $data = JsonResponse::readBody();

    $paymentDays = filter_var(
        $data['payment_days'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1, 'max_range' => 365]]
    );

    if ($paymentDays === false) {
        JsonResponse::error('Payment deadline must be between 1 and 365 days.', 422);
    }

    JsonResponse::success(
        $service->updateSettings($admin, (int) $paymentDays)
    );

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
