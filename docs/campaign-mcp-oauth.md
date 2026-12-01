# Conectar o ChatGPT à preparação da campanha

1. Configure `PREPARATION_OAUTH_ORIGIN` no deploy com a origem HTTPS do D&D Manager, sem barra final, e faça um novo deploy. O OAuth só fica disponível nessa origem.
2. Na Central do Mestre, em **Integrações de agentes**, copie a URL MCP da campanha.
3. No modo de desenvolvedor do ChatGPT, crie ou configure um plugin MCP com essa URL e OAuth por **Client ID Metadata Document (CIMD)**. O servidor usa o cliente público estável `https://chatgpt.com/oauth/client.json` e o retorno `https://chatgpt.com/connector_platform_oauth_redirect`.
4. Entre no D&D Manager com uma conta que seja proprietária ou mestre ativo da campanha. Confira o nome da campanha e as permissões exibidas antes de autorizar.
5. No ChatGPT, consulte um registro do compêndio ou do diário. Para testar propostas, peça que o ChatGPT envie uma e confira se ela aparece como pendente na Central do Mestre.
6. Para desconectar, revogue a entrada **ChatGPT (OAuth)** nas integrações da campanha. O token perde acesso imediatamente nas chamadas seguintes. O acesso também expira após 30 dias e exige nova autorização.

Os escopos são `preparation:read` e `preparation:propose`. O segundo permite enviar propostas à fila de revisão. A publicação continua dependendo da aprovação do mestre.

O fluxo usa código de autorização de uso único, PKCE S256 e tokens vinculados à URL MCP da campanha. O servidor aceita o cliente e o destino de retorno fixos acima. O armazenamento reutiliza as integrações de campanha e dispensa nova migração. As credenciais Bearer criadas manualmente continuam disponíveis para outros clientes MCP.
