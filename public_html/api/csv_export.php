<?php

/*
 * CSV Export API (Admin Only)
 * GET ?entity=users|staff|vehicles|orders[&template=1]
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/CsvService.php';

JsonResponse::requireMethod('GET');

try {
    AuthSession::requireUser('admin');

    $entity = (string) ($_GET['entity'] ?? '');
    $templateOnly = isset($_GET['template']) && $_GET['template'] === '1';

    $service = new CsvService();
    $file = $service->generateCsv($entity, $templateOnly);

    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $file['filename'] . '"');
    header('Cache-Control: no-store');

    echo $file['content'];
    exit;

} catch (InvalidArgumentException | DomainException $e) {
    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
