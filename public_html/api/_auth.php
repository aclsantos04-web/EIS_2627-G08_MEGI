<?php

/*
 * AuthSession
 * Shared authentication and authorization helper
 * for protected API endpoints.
 */

require_once __DIR__ . '/_json.php';
require_once __DIR__ . '/../../php/bll/AuthService.php';
require_once __DIR__ . '/../../php/bll/RtoMaintenanceService.php';
require_once __DIR__ . '/../../php/bll/DispatchService.php';

class AuthSession
{
    // Starts a session using consistent security settings
    public static function start(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }

        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');

        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'httponly' => true,
            'secure' => !empty($_SERVER['HTTPS'])
                && $_SERVER['HTTPS'] !== 'off',
            'samesite' => 'Lax'
        ]);

        session_start();
    }

    // Requires an authenticated user with an allowed role
    public static function requireUser(
        string ...$allowedRoles
    ): array {

        self::start();

        header('Cache-Control: no-store');

        if (!isset($_SESSION['user_id'])) {
            JsonResponse::error('Not authenticated.', 401);
        }

        try {

            $authService = new AuthService();

            $user = $authService->getAuthenticatedUser(
                (int) $_SESSION['user_id'],
                $allowedRoles
            );

            // Keep session information synchronized
            $_SESSION['username'] = $user['username'];
            $_SESSION['role'] = $user['role'];

            // Keep the dispatch queue moving (WP3): expire unanswered offers
            // and offer waiting orders to the nearest courier. At most once
            // every few seconds per session, as XAMPP has no scheduled jobs.
            if (time() - ($_SESSION['last_dispatch'] ?? 0) >= 5) {

                $_SESSION['last_dispatch'] = time();

                try {
                    (new DispatchService())->run();
                } catch (Throwable $e) {
                    error_log('Dispatch failed: ' . $e->getMessage());
                }
            }

            // Periodically check expired RTO orders (WP4)
            if (time() - ($_SESSION['last_rto_maintenance'] ?? 0) >= 60) {

                $_SESSION['last_rto_maintenance'] = time();

                try {

                    $rtoMaintenance = new RtoMaintenanceService();
                    $rtoMaintenance->run();

                } catch (Throwable $e) {

                    error_log('RTO maintenance failed: ' . $e->getMessage());
                }
            }

            return $user;

        } catch (DomainException $e) {

            if ($e->getCode() === 401) {
                self::destroy();
            }

            JsonResponse::error(
                $e->getMessage(),
                $e->getCode() ?: 403
            );
        }
    }

    // Terminates the current session
    public static function destroy(): void
    {
        self::start();

        $_SESSION = [];

        if (ini_get('session.use_cookies')) {

            $params = session_get_cookie_params();

            setcookie(session_name(), '', [
                'expires' => time() - 3600,
                'path' => $params['path'],
                'domain' => $params['domain'],
                'secure' => $params['secure'],
                'httponly' => true,
                'samesite' => 'Lax'
            ]);
        }

        session_destroy();
    }
}

