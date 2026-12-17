# Checkout real — candidato bloqueado
Não publicar esta branch nem mudar a trava LIVE_RELEASE_REVIEWED. O Worker candidato tem nome distinto, workers.dev desativado, sem rota configurada. A main e o Worker de testes não são alterados.
## Fluxo
O servidor consulta produtos e estoque, recalcula o frete com Melhor Envio produção, exige embalagens cadastradas e rejeita preço divergente. Cria um pedido com identificador de intenção UUID antes de solicitar link de uso único. Falhas ambíguas exigem conciliação manual, sem novo link automático. O retorno/webhook consulta payment_check na InfinitePay e valida o valor original e método, antes de gravar aprovação e marcador exclusivo da transação em commit atômico do Firestore. O navegador nunca recebe credenciais.
## Pré-requisitos e bloqueadores
- Validar credenciais e contrato da API InfinitePay com documentação vigente, sem gerar cobrança até autorização explícita; conferir expiração, formato de retorno e comportamento de payment_check com Pix e cartão.
- Definir origem HTTPS e CEP de expedição reais, token de produção Melhor Envio (cotação), peso e dimensões embaladas de cada SKU; verificar prazo de confecção.
- Revisar regras Firestore para negar acesso direto aos pedidos/transações e identidade servidor com privilégios mínimos; credenciais de produção não podem ser usadas em teste.
- Integrar reserva/baixa de estoque atômica, pedidos do painel administrativo, cancelamento/estorno, reconciliação de links expirados e pagamentos pendentes, política de taxas e confirmação de pagamento tardio. A consulta de estoque atual não é reserva.
- Implementar autenticação/limites de requisição, proteção de dados e retenção; revisar identificador no cliente, nova compra legítima após pagamento, carrinhos alterados e duplicatas entre dispositivos.
- Fazer auditoria de integração, testes de concorrência com Firestore de teste, ambiente isolado sem dados de clientes reais, e revisão das alterações antes de migrar cuidadosamente para main; o candidato não é pronto para venda.
- Só após revisão e autorização explícita definir flags e liberar código; variáveis por si só não liberam pagamentos.
## Testes
node --test tests/infinitepay.test.mjs tests/infinitepay-live.test.mjs
Usam provedor e armazenamento simulados, sem chamada ou cobrança real. Não comprovam integração ao vivo.
