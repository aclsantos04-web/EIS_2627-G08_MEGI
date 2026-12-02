
<?php

/*
 * MockGatewayService
 *
 * Communicates with the external MockGateway API.
 * Supports payment creation and payment verification.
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

        if (
            empty($this->config['api_key']) ||
            $this->config['api_key'] === 'INSERT_YOUR_API_KEY_HERE'
        ) {
            throw new RuntimeException(
                'Payment gateway API key is missing.'
            );
        }
    }

    /*
     * Create a new payment transaction.
     */

    public function createPayment(
        string $amount,
        string $description,
        ?string $redirectUrl = null
    ): array {

        if (!preg_match('/^\d+\.\d{2}$/', $amount)
            || (float) $amount <= 0) {

            throw new InvalidArgumentException(
                'Invalid payment amount.'
            );
        }

        $payload = [
            'amount' => [
                'value' => $amount,
                'currency' => $this->config['currency']
            ],
            'description' => $description,
            'redirectUrl' => $redirectUrl
                ?? $this->config['redirect_url']
        ];

        return $this->request(
            'POST',
            '/v2/payments',
            $payload
        );
    }

    /*
     * Retrieve the current payment status.
     */

    public function getPayment(
        string $gatewayReference
    ): array {

        return $this->request(
            'GET',
            '/v2/payments/' . rawurlencode($gatewayReference)
        );
    }

    /*
     * Execute an authenticated HTTP request.
     */

   
    private function request(
        string $method,
        string $endpoint,
        ?array $payload = null
    ): array {

        $url = rtrim($this->config['base_url'], '/')
            . $endpoint;

        // Check whether native HTTPS requests are available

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

        // Configure the authenticated HTTP request

        $options = [
            'http' => [
                'method' => $method,

                'header' => [
                    'Authorization: Bearer '
                        . $this->config['api_key'],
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

        // Execute the request without cURL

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
                'MockGateway HTTPS error: '
                . $e->getMessage()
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

        // Retrieve the HTTP response status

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
                'Payment gateway returned HTTP '
                . $httpCode . '.'
            );
        }

        // Validate the gateway response

        $data = json_decode($response, true);

        if (
            !is_array($data) ||
            !isset($data['id'], $data['status'])
        ) {

            throw new RuntimeException(
                'Invalid payment gateway response.'
            );
        }

        return $data;
    }
}
