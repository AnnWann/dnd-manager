# Conectar o ChatGPT à preparação da campanha

1. Configure `PREPARATION_OAUTH_ORIGIN` no deploy com a origem HTTPS do D&D Manager, sem barra final, e faça um novo deploy. O OAuth só fica disponível nessa origem.
2. Na Central do Mestre, em **Integrações de agentes**, copie a URL MCP da campanha.
3. No modo de desenvolvedor do ChatGPT, crie ou configure um plugin MCP com essa URL e OAuth por **Client ID Metadata Document (CIMD)**. O servidor usa o cliente público estável `https://chatgpt.com/oauth/client.json` e o retorno `https://chatgpt.com/connector_platform_oauth_redirect`.
4. Entre no D&D Manager com uma conta que seja proprietária ou mestre ativo da campanha. Confira o nome da campanha e as permissões exibidas antes de autorizar.
5. No ChatGPT, consulte um registro do compêndio ou do diário. Para testar propostas, peça que o ChatGPT envie uma e confira se ela aparece como pendente na Central do Mestre.
6. Para desconectar, revogue a entrada **ChatGPT (OAuth)** nas integrações da campanha. O token perde acesso imediatamente nas chamadas seguintes. O acesso também expira após 30 dias e exige nova autorização.

Os escopos são `preparation:read` e `preparation:propose`. O segundo permite enviar propostas à fila de revisão. A publicação continua dependendo da aprovação do mestre.

## Criar e editar magias pela IA

A integração com escrita habilitada oferece `submit_spell_proposal`. A ferramenta cria magias novas ou propõe edições às magias publicadas no compêndio da campanha, usando o mesmo importador JSON do editor de magias. Não é necessário criar a magia manualmente antes.

1. Consulte `search_campaign_catalogue` com `kind: "spell"` para obter a revisão atual.
2. Envie `submit_spell_proposal` com `title`, `description`, `baseRevision` e `changes`. Cada alteração tem um `id` único na proposta e `fields` com os dados da magia. `name`, `slotLevel` (0–9) e `school` são obrigatórios. O schema da ferramenta descreve conjuração, alcance e área em metros, duração, componentes, classes e mecânicas opcionais de ataque, resistência, dano/cura e escalonamento. O servidor gera `index` e `homebrew`; campos recebidos não podem sobrescrever outra magia.
3. Na Central do Mestre, abra **Propostas de agentes · revisão e publicação**, confira as magias e publique as selecionadas. A proposta pendente ainda não adiciona magias ao compêndio ou às fichas.
4. Consulte `list_my_proposals` para obter os índices publicados em `publishedEntries[].entryId`. Use esses índices para consultar o compêndio ou atribuir as magias às fichas pelos fluxos existentes.

Para **editar**, consulte primeiro `get_campaign_catalogue_entry` com `kind: "spell"` e o índice existente. Em cada alteração, informe `spellIndex` com esse índice e `fields` somente com os campos alterados, por exemplo `{ "id": "ajustar-dano", "spellIndex": "indice-existente", "fields": { "description": "Novo texto" } }`. Objetos aninhados preservam campos omitidos; arrays são substituídos integralmente. Sem `spellIndex`, a alteração continua sendo uma criação e exige `name`, `slotLevel` e `school`.

A revisão mostra **Antes** e **Proposto**. Aprovar uma edição atualiza a mesma magia, preservando o índice e as referências das fichas; magias oficiais já publicadas passam a ser rebalanceamentos da campanha. Magias fora do compêndio publicado, índices de outra campanha e duas edições à mesma magia na mesma proposta são rejeitados. Criações e edições podem ser combinadas na mesma proposta e aprovadas individualmente.

Se a revisão do compêndio mudar antes da aprovação, envie uma proposta com a revisão atual. Rejeitar uma proposta não cria nenhuma magia. A publicação preserva as magias já existentes, inclusive campanhas que ainda usam as aprovações homebrew antigas.

Depois de implantar a versão com essa ferramenta, atualize a lista de ferramentas da integração no ChatGPT (ou reconecte o plugin se a lista estiver em cache). Integrações somente de leitura não recebem a ferramenta de criação.

O fluxo usa código de autorização de uso único, PKCE S256 e tokens vinculados à URL MCP da campanha. O servidor aceita o cliente e o destino de retorno fixos acima. O armazenamento reutiliza as integrações de campanha e dispensa nova migração. As credenciais Bearer criadas manualmente continuam disponíveis para outros clientes MCP.
