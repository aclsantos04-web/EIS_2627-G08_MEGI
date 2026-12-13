<?php

/* Responsável pelas validações e regras dos produtos antes de aceder à base de dados.
 *
 * Exemplo:
 * - verifica se o nome e a descrição foram preenchidos;
 * - verifica se a categoria existe;
 * - verifica se o peso e o volume são válidos;
 * - impede eliminar produtos já usados em encomendas;
 * - só depois chama o ProductDAO para guardar, obter ou eliminar dados.
 *
 * Em resumo:
 * ProductService = verifica se os dados e as operações fazem sentido.
 * ProductDAO     = executa as operações na base de dados.
 */

require_once __DIR__ . '/../dal/ProductDAO.php';

class ProductService
{
    // Objeto usado para aceder aos dados dos produtos
    private ProductDAO $productDAO;

    // Cria o ProductDAO quando o serviço é iniciado
    public function __construct()
    {
        $this->productDAO = new ProductDAO();
    }


    /* ========================================================
       CONSULTAR PRODUTOS
       ======================================================== */

    // Lista todos os produtos de um cliente
    public function getProductsByClient(int $clientId): array
    {
        return $this->productDAO->getByClient($clientId);
    }

    /*Quando ocorre um erro, a mensagem explica o problema ao user e o código HTTP 
    identifica o tipo de erro para a API e para o frontend.
    Exemplo: 422 = o pedido foi recebido, mas os dados enviados são inválidos.
    O products.php recebe ambos e devolve-os na resposta da API.
    */
    
    // Procura um produto específico de um cliente
    public function getProductById(
        int $productId,
        int $clientId
    ): ?array {

        // O ID do produto tem de ser válido
        if ($productId <= 0) {
            throw new InvalidArgumentException(
                'Invalid product ID.',
                422
            );
        }

        return $this->productDAO->getById(
            $productId,
            $clientId
        );
    }

    /* ========================================================
       CRIAR PRODUTO
       ======================================================== */

    // Valida os dados e cria um novo produto
    public function createProduct(
        int $clientId,
        int $categoryId,
        string $name,
        string $description,
        float $weightKg,
        float $volumeM3
    ): array {

        // Remove espaços desnecessários no início e no fim
        $name = trim($name);
        $description = trim($description);

        // ---------- Nome ----------

        // O nome do produto é obrigatório
        if ($name === '') {
            throw new InvalidArgumentException(
                'Product name is required.',
                422
            );
        }

        // O nome não pode exceder o tamanho definido na base de dados
        if (mb_strlen($name) > 100) {
            throw new InvalidArgumentException(
                'Product name cannot exceed 100 characters.',
                422
            );
        }


        // ---------- Descrição ----------

        // A descrição é obrigatória
        if ($description === '') {
            throw new InvalidArgumentException(
                'Product description is required.',
                422
            );
        }

        // A descrição não pode exceder o tamanho definido na base de dados
        if (mb_strlen($description) > 500) {
            throw new InvalidArgumentException(
                'Product description cannot exceed 500 characters.',
                422
            );
        }


        // ---------- Categoria ----------

        // A categoria é obrigatória
        if ($categoryId <= 0) {
            throw new InvalidArgumentException(
                'Product category is required.',
                422
            );
        }

        // A categoria tem de existir na base de dados
        if (!$this->productDAO->categoryExists($categoryId)) {
            throw new InvalidArgumentException(
                'Invalid product category.',
                422
            );
        }


        // ---------- Peso ----------

        $weightKg = round($weightKg, 3);

        // Valida o peso de acordo com os limites da base de dados
        if (!is_finite($weightKg) || $weightKg <= 0 || $weightKg > 9999999.999) {
            throw new InvalidArgumentException(
                'Weight must be between 0.001 and 9999999.999 kg.',
                422
            );
        }


        // ---------- Volume ----------

        $volumeM3 = round($volumeM3, 4);

        // Valida o volume de acordo com os limites da base de dados
        if (!is_finite($volumeM3) || $volumeM3 <= 0 || $volumeM3 > 999999.9999) {
            throw new InvalidArgumentException(
                'Volume must be between 0.0001 and 999999.9999 m³.',
                422
            );
        }
        
        // ---------- Guardar produto ----------

        // Depois das validações, envia os dados para o DAO
        $productId = $this->productDAO->create(
            $clientId,
            $categoryId,
            $name,
            $description,
            $weightKg,
            $volumeM3
        );

        // Obtém o produto que acabou de ser criado
        $product = $this->productDAO->getById(
            $productId,
            $clientId
        );

        // Segurança adicional caso o produto não seja encontrado
        if ($product === null) {
            throw new RuntimeException(
                'Unable to retrieve the created product.'
            );
        }

        return $product;
    }


    /* ========================================================
       ELIMINAR PRODUTO
       ======================================================== */

    // Elimina um produto se pertencer ao cliente
    public function deleteProduct(
        int $productId,
        int $clientId
    ): void {

        // ---------- Validar produto ----------

        // O ID do produto tem de ser válido
        if ($productId <= 0) {
            throw new InvalidArgumentException(
                'Invalid product ID.',
                422
            );
        }

        // Confirma que o produto existe e pertence ao cliente
        $product = $this->productDAO->getById(
            $productId,
            $clientId
        );

        if ($product === null) {
            throw new DomainException(
                'Product not found.',
                404
            );
        }


        // ---------- Verificar encomendas ----------

        // Não permite eliminar produtos já usados numa encomenda
        if ($this->productDAO->isUsedInOrder($productId)) {
            throw new DomainException(
                'This product cannot be deleted because it is already used in an order.',
                409
            );
        }


        // ---------- Eliminar ----------

        // Elimina o produto
        if (!$this->productDAO->delete(
            $productId,
            $clientId
        )) {
            throw new RuntimeException(
                'Unable to delete the product.'
            );
        }
    }
}