<?php

/* API recebe pedidos do frontend e devolve respostas relacionadas com produtos
 *
 * GET    -> lista produtos do cliente
 * POST   -> cria um produto
 * DELETE -> elimina um produto
 * 
 * A API recebe o pedido, verifica a autenticação e os dados recebidos,
 * chama o ProductService e devolve a resposta ao frontend.
 */

require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/../../php/bll/ProductService.php';

// Esta API apenas aceita pedidos GET, POST e DELETE
JsonResponse::requireMethod('GET', 'POST', 'DELETE');

header('Cache-Control: no-store');

try {

    /*
     * Apenas clientes autenticados podem gerir produtos.
     * O clientId é obtido através da sessão e nunca enviado pelo frontend.
     */
    $user = AuthSession::requireUser('client');
    $clientId = (int) $user['user_id'];

    $productService = new ProductService();


    /* ========================================================
       GET - CONSULTAR PRODUTOS
       ======================================================== */

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {

        // Se for recebido um product_id, consulta apenas esse produto
        if (isset($_GET['product_id'])) {

            $productId = filter_var(
                $_GET['product_id'],
                FILTER_VALIDATE_INT,
                ['options' => ['min_range' => 1]]
            );

            if ($productId === false) {
                JsonResponse::error(
                    'Invalid product ID.',
                    400
                );
            }

            $product = $productService->getProductById(
                $productId,
                $clientId
            );

            if ($product === null) {
                JsonResponse::error(
                    'Product not found.',
                    404
                );
            }

            JsonResponse::success($product);
        }

        // Sem product_id, lista todos os produtos do cliente
        $products = $productService->getProductsByClient(
            $clientId
        );

        JsonResponse::success($products);
    }


    /* ========================================================
       POST E DELETE - LER DADOS
       ======================================================== */

    // POST e DELETE recebem os dados em formato JSON
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';

    if (!str_contains($contentType, 'application/json')) {
        JsonResponse::error(
            'Content-Type must be application/json.',
            415
        );
    }

    $input = JsonResponse::readBody();


    /* ========================================================
       POST - CRIAR PRODUTO
       ======================================================== */

    if ($_SERVER['REQUEST_METHOD'] === 'POST') {

        // Verifica se a categoria recebida é um ID válido
        $categoryId = filter_var(
            $input['category_id'] ?? null,
            FILTER_VALIDATE_INT,
            ['options' => ['min_range' => 1]]
        );

        if ($categoryId === false) {
            JsonResponse::error(
                'Invalid or missing product category.',
                422
            );
        }

        // Verifica se o peso recebido é numérico
        if (
            !isset($input['weight_kg']) ||
            !is_numeric($input['weight_kg'])
        ) {
            JsonResponse::error(
                'Invalid or missing product weight.',
                422
            );
        }

        // Verifica se o volume recebido é numérico
        if (
            !isset($input['volume_m3']) ||
            !is_numeric($input['volume_m3'])
        ) {
            JsonResponse::error(
                'Invalid or missing product volume.',
                422
            );
        }

        /*
         * Se nome ou descrição não forem strings,
         * é enviado um valor vazio para o ProductService,
         * que fará a respetiva validação.
         */
        $name = isset($input['name']) && is_string($input['name'])
            ? $input['name']
            : '';

        $description = isset($input['description']) && is_string($input['description'])
            ? $input['description']
            : '';

        $product = $productService->createProduct(
            $clientId,
            (int) $categoryId,
            $name,
            $description,
            (float) $input['weight_kg'],
            (float) $input['volume_m3']
        );

        // 201 significa que um novo recurso foi criado com sucesso
        JsonResponse::success(
            $product,
            201
        );
    }


    /* ========================================================
       DELETE - ELIMINAR PRODUTO
       ======================================================== */

    $productId = filter_var(
        $input['product_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($productId === false) {
        JsonResponse::error(
            'Invalid or missing product ID.',
            422
        );
    }

    $productService->deleteProduct(
        (int) $productId,
        $clientId
    );

    JsonResponse::success([
        'product_id' => (int) $productId,
        'message' => 'Product deleted successfully.'
    ]);


    /* ========================================================
       TRATAMENTO DE ERROS
       ======================================================== */

} catch (InvalidArgumentException | DomainException $e) {

    /*
     * O ProductService envia a mensagem e o código HTTP.
     * A mensagem explica o problema e o código identifica
     * o tipo de erro para a API e para o frontend.
     */
    JsonResponse::error(
        $e->getMessage(),
        $e->getCode() ?: 400
    );
}