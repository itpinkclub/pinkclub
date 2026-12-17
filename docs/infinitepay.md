# Checkout InfinitePay — preparação isolada (17/12/2026)

Referência: https://www.infinitepay.io/checkout-documentacao

## Estado desta branch
- A loja conserva catálogo Firebase, cálculo de frete Melhor Envio sandbox e a estrutura visual existente.
- A simulação substitui o fluxo Asaas no formulário desta branch. Os dois gateways estão desligados no wrangler.jsonc. A API de simulação só funciona com ENABLE_INFINITEPAY_PREVIEW=yes em um ambiente de teste isolado. Não alterar o Worker publicado para testar esta branch.
- A coleção itpinkclub_infinitepay_orders_test armazena apenas hash do pedido, valor e status simulados; as regras existentes negam acesso por clientes. Não é a coleção de produção.
- O modo de simulação não chama a InfinitePay, não tem QR Code nem coleta cartão. Estado de pagamento simulado jamais equivale a pagamento confirmado.
- O transporte futuro implementa os endpoints /links e /payment_check, com centavos, link de uso único e a opção Pix/cartão. O simulador não invoca este transporte, e o webhook real permanece bloqueado.
- O cálculo de frete permanece sandbox, inclusive com dimensões provisórias quando faltam no catálogo. Não cobrar valores reais com essas cotações.
- Repetições idênticas usam o mesmo identificador e criação condicional no Firebase. Pedidos de teste idênticos já concluídos continuam encerrados. Para nova compra legítima de produção será necessário ciclo explícito de pedido com identificador aleatório, reutilizado em tentativas do mesmo pedido e não eternamente associado ao carrinho.
- O webhook da InfinitePay não possui assinatura. A futura implementação só poderá confirmar após consulta autenticada ao provedor, checagem de valor original e referência, gravação transacional do pagamento e prevenção de duas transações para um pedido; jamais confiar no redirecionamento ou no evento sozinho.

## Testar sem cobrança
1. Executar `node --test tests/infinitepay.test.mjs`. Os testes usam armazenamento, frete e transporte falsos; não acessam o ambiente do lojista.
2. Para validar a interface futuramente, provisionar um Worker com nome separado, acesso restrito e Firebase de teste/coleção isolada. Configurar credenciais de sandbox já existentes sem copiá-las para arquivos. A configuração deste repositorio mantém o Worker original como alvo, portanto **não executar wrangler deploy** com ela.
3. Ligar somente ENABLE_INFINITEPAY_PREVIEW=yes no ambiente separado; dados fictícios no formulário, selecionar frete e simular Pix ou cartão. Nenhuma credencial InfinitePay é necessária.

## Antes de liberar qualquer pagamento real (nova aprovação)
- Confirmar InfiniteTag da conta comercial; ativar Checkout Integrado no app InfinitePay; gerar API Key de titularidade da loja e inserir como secret no Worker, nunca no GitHub ou frontend.
- Preparar frete de produção, validar estoque e reservar itens; guardar dados de entrega e preços do pedido de modo protegido no Firebase de produção; ligar pedidos confirmados ao admin e fluxo de expedição.
- Conectar o transporte ao persistidor transacional e criar endpoints reais seguros de retorno/webhook, limitação de requisições, reconciliação, estornos/cancelamentos e alerta para links ambíguos. Persistir URL antes de responder; nunca recriar automaticamente se a tentativa anterior ficar incerta. Validar origem de callback configurada no servidor. Confirmar formato da URL retornada pela conta.
- A InfinitePay não disponibiliza sandbox; qualquer teste contra a API real gera link de cobrança real. Somente com nova autorização, testar compra de baixo valor e revisar o extrato, webhook e estorno, antes de permitir clientes.
- Verificar o nome do titular exibido no checkout, taxas e política de parcelamento; não definir taxas ou repasse sem decisão comercial.
- Revisar histórico Git e credenciais antigas; se alguma chave privada foi publicada, revogar e rotacionar.

Nenhum deploy, alteração no ambiente Cloudflare, merge, alteração de credenciais ou pagamento real faz parte desta preparação.

## Worker isolado desta branch de implantação
A branch test/infinitepay-cloudflare-pinkclub tem wrangler.jsonc apontando explicitamente para o novo Worker pinkclub. As duas flags de checkout continuam desativadas. A publicação desta branch no Worker pinkclub é apenas para validação inicial da interface e do backend; não mesclar essa configuração na branch original. Não adicionar credenciais de produção nem ligar pagamentos reais.
