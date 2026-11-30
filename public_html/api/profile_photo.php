
<?php

/*
 * Profile Photo API
 * Allows users to view, upload and remove
 * their own profile photo.
 */

require_once __DIR__ . '/_auth.php';

require_once __DIR__
    . '/../../php/bll/ProfilePhotoService.php';

// Supported HTTP methods
JsonResponse::requireMethod(
    'GET',
    'POST',
    'DELETE'
);

// Require an authenticated and active user
$user = AuthSession::requireUser();

$service = new ProfilePhotoService();

try {

    switch ($_SERVER['REQUEST_METHOD']) {

        case 'GET':

            $photo = $service->getPhoto($user);

            session_write_close();

            header('Content-Type: ' . $photo['mime']);
            header('X-Content-Type-Options: nosniff');
            header('Cache-Control: private, no-store');

            readfile($photo['file']);

            exit;

        case 'POST':

            if (!isset($_FILES['photo'])) {

                JsonResponse::error(
                    'Please select an image.', 422
                );
            }

            $result = $service->upload(
                $user,
                $_FILES['photo']
            );

            JsonResponse::success($result);

            break;

        case 'DELETE':

            $result = $service->remove($user);

            JsonResponse::success($result);

            break;
    }

} catch (InvalidArgumentException | DomainException $e) {

    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}

