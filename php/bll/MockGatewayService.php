<?php

/*
 * MockGatewayService
 *
 * PayPal is used for new payments.
 * Mollie remains available for legacy payments.
 */

class MockGatewayService
{
    private array $config;

    public function __construct()
    {
        $configFile = __DIR__ . '/payment.config.local.php';

        if (!is_file($configFile)) {
            throw new RuntimeException(
                'Payment gateway configuration is missing.'
            );
        }

        $this->config = require $configFile;
    }


    /* ---------- Create a new PayPal payment ---------- */

    public function createPayment(
        string $amount,
        string $description,
        ?string $redirectUrl = null
    ): array {

        if (
            !preg_match('/^\d+\.\d{2}$/', $amount) ||
            (float) $amount <= 0
        ) {
            throw new InvalidArgumentException(
                'Invalid payment amount.'
            );
        }

        $payload = [
            'intent' => 'CAPTURE',

            'purchase_units' => [
                [
                    'amount' => [
                        'currency_code' => $this->config['currency'],
                        'value' => $amount
                    ],

                    'description' => $description
                ]
            ],

            'return_url' => $redirectUrl
                ?? $this->getReturnUrl()
        ];

        $response = $this->request(
            'POST',
            '/v2/checkout/orders',
            $payload,
            true
        );

        return $this->normalizePayPalResponse($response);
    }


    /* ---------- Verify an existing payment ---------- */
    
        // Builds the return URL according to the current Apache installation
    private function getReturnUrl(): string
    {
        $host = $_SERVER['HTTP_HOST'] ?? '';
        $scriptName = $_SERVER['SCRIPT_NAME'] ?? '';

        // Local installations may use different project paths and ports
        if (
            !preg_match('/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/i', $host) ||
            $scriptName === ''
        ) {
            return $this->config['redirect_url'];
        }

        $scheme = !empty($_SERVER['HTTPS']) &&
            $_SERVER['HTTPS'] !== 'off'
            ? 'https'
            : 'http';

        $basePath = rtrim(dirname(dirname($scriptName)), '/');

        return $scheme . '://' . $host .
            $basePath . '/my-orders.html';
    }

    public function getPayment(
        string $gatewayReference
    ): array {

        // New PayPal payments

        if (str_starts_with($gatewayReference, 'paypal:')) {

            $reference = substr($gatewayReference, 7);

            $response = $this->request(
                'GET',
                '/v2/checkout/orders/' . rawurlencode($reference),
                null,
                true
            );

            return $this->normalizePayPalResponse($response);
        }

        // Legacy Mollie payments

        return $this->request(
            'GET',
            '/v2/payments/' . rawurlencode($gatewayReference)
        );
    }


    /* ---------- Normalize PayPal responses ---------- */

    private function normalizePayPalResponse(
        array $response
    ): array {

        $unit = $response['purchase_units'][0] ?? [];

        $status = strtoupper(
            (string) $response['status']
        );

        // Only COMPLETED is considered a successful payment

        $normalizedStatus = match ($status) {

            'COMPLETED' => 'paid',

            'VOIDED', 'FAILED', 'CANCELLED',
            'CANCELED', 'EXPIRED' => 'failed',

            default => 'pending'
        };

        $checkoutUrl = null;

        foreach ($response['links'] ?? [] as $link) {

            if (
                ($link['rel'] ?? '') === 'approve' &&
                !empty($link['href'])
            ) {
                $checkoutUrl = $link['href'];
                break;
            }
        }

        return [
            'id' => 'paypal:' . $response['id'],

            'status' => $normalizedStatus,

            'amount' => [
                'value' => $unit['amount']['value'] ?? null,
                'currency' =>
                    $unit['amount']['currency_code'] ?? null
            ],

            '_links' => [
                'checkout' => [
                    'href' => $checkoutUrl
                ]
            ]
        ];
    }


    /* ---------- Execute authenticated HTTP request ---------- */

    private function request(
        string $method,
        string $endpoint,
        ?array $payload = null,
        bool $paypal = false
    ): array {

        if ($paypal) {

            $config = $this->config['paypal'] ?? [];

            if (
                empty($config['base_url']) ||
                empty($config['client_id']) ||
                empty($config['client_secret'])
            ) {
                throw new RuntimeException(
                    'PayPal configuration is missing.'
                );
            }

            $authorization = 'Basic ' . base64_encode(
                $config['client_id'] . ':' .
                $config['client_secret']
            );

        } else {

            $config = $this->config;

            if (
                empty($config['base_url']) ||
                empty($config['api_key'])
            ) {
                throw new RuntimeException(
                    'Mollie configuration is missing.'
                );
            }

            $authorization = 'Bearer ' . $config['api_key'];
        }

        $url = rtrim($config['base_url'], '/') . $endpoint;

        // Native HTTPS requests without cURL

        if (
            !in_array('https', stream_get_wrappers(), true) ||
            !filter_var(
                ini_get('allow_url_fopen'),
                FILTER_VALIDATE_BOOLEAN
            )
        ) {
            throw new RuntimeException(
                'PHP HTTPS streams are not enabled.'
            );
        }

        $options = [
            'http' => [
                'method' => $method,

                'header' => [
                    'Authorization: ' . $authorization,
                    'Content-Type: application/json',
                    'Accept: application/json',
                    'Connection: close'
                ],

                'timeout' => 30,
                'ignore_errors' => true,
                'follow_location' => 0
            ],

            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
                'allow_self_signed' => false
            ]
        ];

        if ($payload !== null) {

            $options['http']['content'] = json_encode(
                $payload,
                JSON_THROW_ON_ERROR
            );
        }

        $context = stream_context_create($options);

        try {

            $stream = fopen(
                $url,
                'rb',
                false,
                $context
            );

            if ($stream === false) {
                throw new RuntimeException(
                    'Unable to open gateway connection.'
                );
            }

            try {

                $response = stream_get_contents($stream);
                $meta = stream_get_meta_data($stream);

            } finally {

                fclose($stream);
            }

        } catch (Throwable $e) {

            error_log(
                'MockGateway HTTPS error: ' . $e->getMessage()
            );

            throw new RuntimeException(
                'Could not connect to the payment gateway.'
            );
        }

        if (
            $response === false ||
            !empty($meta['timed_out'])
        ) {
            throw new RuntimeException(
                'Payment gateway response timed out or failed.'
            );
        }

        $httpCode = 0;

        foreach ($meta['wrapper_data'] ?? [] as $header) {

            if (preg_match(
                '/^HTTP\/\S+\s+(\d{3})/',
                $header,
                $matches
            )) {
                $httpCode = (int) $matches[1];
            }
        }

        if ($httpCode < 200 || $httpCode >= 300) {

            throw new RuntimeException(
                'Payment gateway returned HTTP ' .
                $httpCode . '.'
            );
        }

        $data = json_decode($response, true);

        if (
            !is_array($data) ||
            empty($data['id']) ||
            !isset($data['status'])
        ) {
            throw new RuntimeException(
                'Invalid payment gateway response.'
            );
        }

        return $data;
    }
}
