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
    'api_key' => 'test_6gSeGiOYMRsiqmfPTCHfbI0mJo3WwDAZA6z',
    'currency' => 'EUR',
    'redirect_url' => 'http://localhost:8080/cms/my-orders.html'
];
