<?php

/*
 * Contact API
 * POST (public)   { name, email, subject, message }  -> saves a message
 * GET  (admin)                                         -> latest messages
 * PUT  (admin)    { message_id }                       -> marks one as read
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/ContactService.php';

JsonResponse::requireMethod('GET', 'POST', 'PUT');

header('Cache-Control: no-store');

try {
    $service = new ContactService();

    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        // Public endpoint: visitors don't need an account to write to us
        JsonResponse::success($service->send(JsonResponse::readBody()), 201);
    }

    AuthSession::requireUser('admin');

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        JsonResponse::success($service->getInbox());
    }

    $data = JsonResponse::readBody();
    $service->markRead($data['message_id'] ?? null);
    JsonResponse::success(['message_id' => (int) $data['message_id']]);

} catch (InvalidArgumentException | DomainException $e) {
    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
