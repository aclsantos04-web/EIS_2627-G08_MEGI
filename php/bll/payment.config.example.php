<?php

/*
 * Payment gateway settings (WP1) — EXAMPLE
 * Copy this file to payment.config.local.php (same folder) and fill in the
 * MockGateway sandbox credentials. payment.config.local.php is listed in
 * .gitignore, so each computer keeps its own and it never goes to GitHub.
 */

return [
    'base_url' => 'https://mockgateway.com/api/base/mollie-dr6cxy',
    'api_key' => 'YOUR_MOLLIE_API_KEY',
    'currency' => 'EUR',

    // Where the gateway sends the client back after paying (XAMPP + symlink "cms")
    'redirect_url' => 'http://localhost/cms/public_html/my-orders.html',

    'paypal' => [
        'base_url' => 'https://mockgateway.com/api/base/paypal-rnedbj',
        'client_id' => 'YOUR_PAYPAL_CLIENT_ID',
        'client_secret' => 'YOUR_PAYPAL_CLIENT_SECRET'
    ]
];
