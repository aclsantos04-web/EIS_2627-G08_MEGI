<?php

/*
 * Vehicle documents API
 *
 * GET  ?view=attention (staff/admin)    -> expired / expiring documents and
 *                                          renewals waiting for review
 * POST multipart/form-data (courier)    -> upload a renewed document
 *      fields: vehicle_id, doc_type (insurance | inspection), expiry_date
 *      file:   document
 * POST application/json (staff)         -> validate or reject a renewal
 *      { document_id, decision: validated | rejected }
 *
 * A renewed document waits for Staff; until then the old one stays in force.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/VehicleDocumentService.php';

JsonResponse::requireMethod('GET', 'POST');

header('Cache-Control: no-store');

try {

    $user = AuthSession::requireUser('courier', 'staff', 'admin');
    $service = new VehicleDocumentService();


    /* ---------- Staff: what needs attention ---------- */

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {

        if ($user['role'] === 'courier') {
            JsonResponse::error('Access denied.', 403);
        }

        if (($_GET['view'] ?? '') !== 'attention') {
            JsonResponse::error('Invalid view.', 400);
        }

        JsonResponse::success($service->getAttentionList());
    }


    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';


    /* ---------- Courier: upload a renewed document ---------- */

    if ($user['role'] === 'courier') {

        if (!str_contains($contentType, 'multipart/form-data')) {
            JsonResponse::error(
                'Content-Type must be multipart/form-data.', 415
            );
        }

        $vehicleId = filter_var(
            $_POST['vehicle_id'] ?? null,
            FILTER_VALIDATE_INT,
            ['options' => ['min_range' => 1]]
        );

        if ($vehicleId === false) {
            JsonResponse::error('Invalid vehicle ID.', 400);
        }

        $document = $service->uploadRenewal(
            $user,
            $vehicleId,
            (string) ($_POST['doc_type'] ?? ''),
            (string) ($_POST['expiry_date'] ?? ''),
            $_FILES['document'] ?? null
        );

        JsonResponse::success($document, 201);
    }


    /* ---------- Staff: validate or reject a renewal ---------- */

    if ($user['role'] !== 'staff') {
        JsonResponse::error('Only Staff can review documents.', 403);
    }

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error(
            'Content-Type must be application/json.', 415
        );
    }

    $data = JsonResponse::readBody();

    $documentId = filter_var(
        $data['document_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($documentId === false) {
        JsonResponse::error('Invalid document ID.', 400);
    }

    if (!isset($data['decision']) || !is_string($data['decision'])) {
        JsonResponse::error('Invalid or missing field: decision', 422);
    }

    JsonResponse::success(
        $service->reviewRenewal($user, $documentId, $data['decision'])
    );

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
