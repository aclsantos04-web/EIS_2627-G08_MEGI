<?php

/*
 * CSV Import API (Admin Only)
 * POST multipart/form-data: entity=users|staff|vehicles|orders, csv_file=<file>
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/CsvService.php';

JsonResponse::requireMethod('POST');

header('Cache-Control: no-store');

try {
    $admin = AuthSession::requireUser('admin');

    $entity = (string) ($_POST['entity'] ?? '');

    if (!isset($_FILES['csv_file']) || $_FILES['csv_file']['error'] !== UPLOAD_ERR_OK) {
        throw new InvalidArgumentException("Please select a valid CSV file to upload.");
    }

    $tmpPath = $_FILES['csv_file']['tmp_name'];

    $service = new CsvService();
    $result = $service->importCsv($entity, $tmpPath, (int) $admin['user_id']);

    JsonResponse::success($result);

} catch (InvalidArgumentException | DomainException $e) {
    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}