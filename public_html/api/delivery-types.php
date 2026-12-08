<?php

/* API recebe pedidos do frontend e devolve os tipos de entrega existentes na BD
 * GET -> lista todos os tipos de entrega
 * client_order.js -> GET api/delivery-types.php -> DeliveryTypeDAO.php -> Database.php -> cms
 */

// Buscar as funções de autenticação na pasta api/pasta deste mesmo ficheiro
//  e o DAO responsável pelos tipos de entrega

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/dal/DeliveryTypeDAO.php';

// Esta API apenas aceita pedidos GET
JsonResponse::requireMethod('GET');

// Apenas clientes autenticados podem consultar os tipos de entrega
AuthSession::requireUser('client');

$deliveryTypeDAO = new DeliveryTypeDAO();

$deliveryTypes = $deliveryTypeDAO->getAll();

JsonResponse::success($deliveryTypes);
