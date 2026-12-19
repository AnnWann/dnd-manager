# Conectar o ChatGPT à preparação da campanha

1. Configure `PREPARATION_OAUTH_ORIGIN` no deploy com a origem HTTPS do D&D Manager, sem barra final, e faça um novo deploy. O OAuth só fica disponível nessa origem.
2. Na Central do Mestre, em **Integrações de agentes**, copie a URL MCP da campanha.
3. No modo de desenvolvedor do ChatGPT, crie ou configure um plugin MCP com essa URL e OAuth por **Client ID Metadata Document (CIMD)**. O servidor usa o cliente público estável `https://chatgpt.com/oauth/client.json` e o retorno `https://chatgpt.com/connector_platform_oauth_redirect`.
4. Entre no D&D Manager com uma conta que seja proprietária ou mestre ativo da campanha. Confira o nome da campanha e as permissões exibidas antes de autorizar.
5. No ChatGPT, consulte um registro do compêndio ou do diário. Para testar propostas, peça que o ChatGPT envie uma e confira se ela aparece como pendente na Central do Mestre.
6. Para desconectar, revogue a entrada **ChatGPT (OAuth)** nas integrações da campanha. O token perde acesso imediatamente nas chamadas seguintes. O acesso também expira após 30 dias e exige nova autorização.

Os escopos são `preparation:read` e `preparation:propose`. O segundo permite enviar propostas à fila de revisão. A publicação continua dependendo da aprovação do mestre.

## Consultar o estado atual da campanha

A integração oferece cinco consultas somente de leitura, inclusive para conexões com escrita desabilitada. Cada chamada verifica novamente o acesso do proprietário/mestre à campanha e consulta diretamente o Session Server.

| Ferramenta | Parâmetros | Resultado |
| --- | --- | --- |
| `get_character_sheet` | `characterId` opcional; `includeInactive` opcional | Sem ID, lista os personagens da sessão e seus IDs. Com ID, retorna a ficha completa, história/perfil, atributos, habilidades, magias, equipamentos, inventário e recursos, projetando PV, condições e alterações atuais dos domínios da sessão. |
| `get_party_inventory` | Nenhum | Inventários/depósitos compartilhados e exclusivos do mestre, itens, moedas, suprimentos, itens no chão e decisões de loot pendentes. Inclui o consumo de suprimentos calculado sem persistir reconciliações. |
| `get_initiative` | Nenhum | Ordem, participante ativo, rodada, PV, condições, participantes ocultos e pausa da sessão. Os personagens vinculados recebem a projeção dos PV e condições atuais. |
| `get_missions` | Nenhum | Missões, objetivos, progresso, notas e status atuais. |
| `get_companions` | `creatureId` opcional | Familiares, montarias e acompanhantes atribuídos, suas fichas, equipamentos, habilidades, PV, condições, contadores e recursos de magia. Inclui acompanhantes exclusivos do mestre e entradas correspondentes da iniciativa. |

As respostas incluem `source: "session-server"`, `sessionId`, `readAt`, indicadores `initialized` e as revisões dos estados consultados. Uma sessão ainda não inicializada retorna esse fato explicitamente. Acompanhantes sem recursos persistidos retornam `runtime: null`, sem supor PV ou cargas cheios. Magias referenciadas são resolvidas com as definições oficiais ou com o rebalanceamento/homebrew da configuração atual da sessão; referências não resolvidas são listadas em `unresolvedSpellIndexes`.

As leituras não inicializam a sessão, não abrem WebSockets, não avançam combate, não executam temporizadores e não alteram inventário, recursos, condições ou missões. Uma única leitura de armazenamento por consulta obtém os domínios necessários. A credencial entre o site e o Worker dura até 60 segundos e é restrita à finalidade `mcp-read`; ela não pode abrir uma conexão normal nem publicar rolagens.

### Disponibilização

1. Publique primeiro o **Session Server** atualizado. O endpoint `/health` passa a anunciar a capacidade `campaign.mcp.read`.
2. Publique o **site/API Vercel** atualizado. São reutilizados `SESSION_SERVER_URL` (ou `VITE_SESSION_SERVER_URL`) e `SESSION_CONNECTION_SECRET`, já usados pela conexão existente. Não há novas permissões OAuth nem migração de banco.
3. Atualize a lista de ferramentas da integração no ChatGPT, ou reconecte a integração se a lista estiver em cache.

Se o Worker ainda não tiver o endpoint de consulta, a ferramenta retorna `SESSION_READ_UPGRADE_REQUIRED`. Configuração ausente ou falha de conexão também gera erro explícito; nenhuma ficha histórica do banco é usada silenciosamente como se fosse o estado atual da sessão.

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
