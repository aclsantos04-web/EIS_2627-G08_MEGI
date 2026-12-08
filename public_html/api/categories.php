<?php

/* API recebe pedidos do frontend e devolve as categorias existentes na BD
 * GET -> lista todas as categorias
 * new-product.js -> GET api/categories.php -> CategoryDAO.php -> Database.php -> cms
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/dal/CategoryDAO.php';

// Esta API apenas aceita pedidos GET
JsonResponse::requireMethod('GET');

// Apenas clientes autenticados podem consultar as categorias
AuthSession::requireUser('client');

$categoryDAO = new CategoryDAO();

$categories = $categoryDAO->getAll();

JsonResponse::success($categories);
