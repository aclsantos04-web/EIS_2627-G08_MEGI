<?php

/*
 * Notifications API (every role)
 *
 * GET -> the logged-in user's notifications for the bell:
 *        [ { icon, text, link }, ... ]
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/NotificationService.php';

JsonResponse::requireMethod('GET');

header('Cache-Control: no-store');

try {

    $user = AuthSession::requireUser('client', 'courier', 'staff', 'admin');

    JsonResponse::success((new NotificationService())->forUser($user));

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}
