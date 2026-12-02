
<?php

/*
 * MockGateway configuration template.
 *
 * Copy this file to payment.config.local.php
 * and insert your own gateway credentials.
 *
 * Never commit payment.config.local.php.
 */

return [
    'base_url' => 'https://mockgateway.com/api/base/YOUR_GATEWAY_ID',
    'api_key' => 'INSERT_YOUR_API_KEY_HERE',
    'currency' => 'EUR',
    'redirect_url' => 'http://localhost:8080/cms/my-orders.html'
];
