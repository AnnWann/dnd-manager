# Rule packages prototype

Entry point: `/user/rule-packages`. Package editing also supports direct links to
`/user/rule-packages/:packageId/:section`. The persistent user menu links to the
library. Authoring does not bootstrap characters, campaigns, spells or a session.

## Implemented

- User-scoped browser persistence with explicit save errors and corrupt-data protection.
- Empty, d20 and classless d6 success-pool templates, plus a composed 5e example
  based on SRD 5.1 under CC BY 4.0 (attribution is included in the JSON).
- Editable metadata, entity label, numeric/text/boolean/calculated fields and sheet groups.
- Configurable dice counts, faces, sum/keep-highest/keep-lowest/success counting and modifiers.
- Resources, action costs and manual/rest/end-of-round recovery in a disposable test bench.
- Physical-dice entry, digital rolls, calculated sheet values and a bounded test history.
- Descriptive content and progression references.
- Schema-checked JSON import/export, duplication and deletion.
- Local immutable release snapshots, increasing versions, authorship and license metadata.
- Package-owned `sheet.version: 1` composition: attribute/save cards, stats, checks,
  vital resources, attack cards and resource indicators, with widths and game tabs.
- Canvas-first authoring: new packages open on a blank sheet. A component palette
  separates structural containers (group, section and carousel) from static text,
  editable values, resources and configurable buttons. Containers/text have no mechanics.
- Nested component trees, parent selection, sibling ordering and subtree duplication.
  Groups use columns; sections add a heading/border; carousels show one child per page.
- Drag handles move blocks before/after siblings or into containers, with visible drop
  indicators. A bottom-right handle resizes width in grid cells and minimum height;
  the preview stays local until release. Escape cancels and keyboard arrows resize.
  Width/height are saved in the JSON and automatic sizing can be restored in the inspector.
- Buttons execute ordered, atomic declarative actions: add/subtract/set a resource
  or numeric field, or roll dice. Expressions may reference other sheet values.
- The 5e example's life panel is assembled from text, a resource, input values,
  a group and buttons; temporary absorption is expressed as generic button actions.
  Legacy domain-specific cards remain readable but are not in the primitive palette.
- Select the real rendered component to edit appearance and mechanics in a local
  inspector. Numeric/text/toggle fields, widths, columns and visual styles are supported.
- Values, formulas, roll setup and resource limits are editable beside the sheet;
  formulas show their result or error inline. Referenced fields can be inserted by name.
- Test mode runs on the same canvas with disposable values. Source bindings and
  the standalone field/roll editors remain available under advanced options.
- Shared `game-ui` presentation components, also used by the current character sheet;
  the package renderer does not branch on system IDs or D&D attribute names.
- Separate play/configuration views for a disposable test entity, immediate roll feedback,
  package-defined roll variants, life damage/healing and optional temporary absorption.
- Resource maximum formulas with explicit preserve-current/preserve-spent resize policies.
- Explicit sheet pages with icons, inline naming, ordering and removal that preserves
  their blocks. Nested tabs provide tool/equipment subpanels without manually typed labels.
- Searchable editable collections with typed columns, compact/divided rows, inventory
  tiles and tables. Multiple components can share one collection, with optional filters.
  Records in the model are separate from the disposable entity's records.
- Collections support quantities/weight totals, boolean markers and package action
  bindings. Inventory/equipment share records; spell lists share preparation markers.
- The complete 5e template has the nine current character tabs. The renderer reuses
  inventory tiles and the ability/spell row presentation shared with the current sheet.
- Palette recipes, a per-page layer tree, collapsible positioning/appearance settings,
  editable header bindings and an expanded interactive preview.
- Generic resource summary tiles and buttons that request a numeric input in a dialog.
  The life example uses these primitives instead of a dedicated life widget.

The formula adapter reuses `CustomFormulaEngine` without a character context or
arbitrary JavaScript evaluation. Cycle checks precede evaluation. Action execution
returns a new test state only after validation and roll resolution succeed.

## Deliberate boundaries

This is an interactive prototype. Data remains in the current browser, partitioned
by authenticated user ID, and must be exported to transfer or back up. License and
dependency fields are descriptive; the app does not establish legal clearance or
resolve dependencies. Content and progression are references, not executable effects.
No campaign installation, marketplace, public publishing, server-side package API,
automatic D&D migration, generic multiplayer engine or cross-entity effects are included.
Existing campaigns keep their current behavior. Layout composition covers the supported
component contracts; it does not provide arbitrary HTML/CSS execution. Old packages
without `sheet` remain importable and their values remain available in Configuration;
add a composition or use the new 5e template to get the play sheet.
The canvas uses a responsive grid with explicit ordering rather than free positioning.
Duplicating a visual deliberately keeps its rule bindings shared; adding a new tool
creates independent mechanics. Inspector changes to shared rules affect all their users.
Trees are limited to eight levels and 200 nodes. Button effects target the current
test entity; roll results are shown but cannot yet be referenced by subsequent actions.
Collections support at most 20 columns and 500 records each (50 definitions per package).
Equipment flags, preparation markers and conditions are data configured by the author;
automatic equipment bonuses, class spell-preparation limits and the current character
engine's other system-specific effects are not implicitly imported. The example data
demonstrates the UI and is not an exhaustive content catalog. Collections' actions use
the entity's existing package fields/resources; row formulas and cross-entity transfers
are not implemented. Existing browser drafts are not overwritten by template changes.

## Montar somente o bloco de vida, a partir de uma página em branco

1. Adicione um **Grupo** e dê o nome `Vida`. Ele só organiza os filhos.
2. Dentro dele, adicione três **Textos**, nomeando-os `Vida atual`, `Vida máxima`
   e `Vida temporária`. Em cada texto, clique em **Criar número para este texto**.
   Defina os valores iniciais no mesmo painel (por exemplo 20, 30 e 0). **Antes do
   valor** e **Depois do valor** permitem acrescentar rótulos e unidades.
   Para os três ocuparem a mesma linha, selecione o grupo `Vida`, abra
   **Organizar componentes em uma linha**, marque apenas esses textos e clique em
   **Colocar selecionados em linha**. A linha divide a largura igualmente, sem
   quebrar em telas pequenas; a barra e os botões continuam fora dela. Também é
   possível adicionar uma **Linha** vazia pela paleta e arrastar os textos para dentro.
3. Adicione um **Recurso**. Em **Origem do recurso**, escolha **Dois valores da
   ficha**. Vincule o atual a `Vida atual` e o máximo a `Vida máxima`. Escolha
   **Barra** em **Mostrar recurso como**. Essa visualização lê os mesmos valores
   dos textos; não mantém outro saldo de vida.
4. Adicione dois **Botões**, nomeando-os `Curar` e `Dar dano` antes de configurar
   seus menus. Marque **Abrir menu antes de executar**. **Adicionar quantidade**
   cria uma entrada numérica; **Adicionar lista de opções** cria uma seleção
   editável. Em cura, use opções `Normal` (0) e `Temporária` (1); no dano, cadastre
   os tipos que seu sistema usa. Os códigos só identificam opções nas regras.
5. Em **Adicionar ação**, escolha o destino numérico, a operação e a quantidade.
   **Quando executar** permite condicionar uma ação à opção escolhida.
   **Usar entrada do menu** liga a quantidade sem precisar digitar sua referência.
   Limites mínimo e máximo aceitam valores fixos ou fórmulas com outros campos.
6. Use **Testar no quadro**. O menu só aplica entradas e regras ao confirmar.
   Cancelar não altera a entidade. O teste é descartável; sair dele restaura os
   valores iniciais do modelo.

**Largura (%)** e **Altura mínima (px)** ficam visíveis ao selecionar um componente.
A largura individual encaixa em 12 partes da área do pai (33,33% = 4 partes) e pode
ser digitada ou ajustada na horizontal pela alça. Uma linha igualitária controla a
largura dos filhos automaticamente: ajuste a largura da linha inteira ou mude seu
tipo para **Grupo: grade com larguras individuais** para redimensionar cada filho.

As referências abaixo resultam dos nomes sugeridos, em um pacote novo. Consulte
**Referência para fórmulas** se seus valores tiverem outros identificadores.

| Botão / condição | Destino | Operação | Quantidade | Limites |
| --- | --- | --- | --- | --- |
| Curar / Tipo = Normal | Vida atual | Adicionar | `field.curar_quantidade` | mínimo `0`, máximo `field.vida_maxima` |
| Curar / Tipo = Temporária | Vida temporária | Manter o maior (sem somar) | `field.curar_quantidade` | mínimo `0` |
| Dar dano / Sempre, ação 1 | Vida atual | Subtrair | `max(0, field.dar_dano_quantidade - field.vida_temporaria)` | mínimo `0` |
| Dar dano / Sempre, ação 2 | Vida temporária | Subtrair | `field.dar_dano_quantidade` | mínimo `0` |

A ordem importa: o desconto na vida lê os temporários antes que a segunda ação os
reduza. Para uma resistência específica, acrescente antes dessas ações uma regra
condicionada ao tipo de dano, alterando a quantidade para
`floor(field.dar_dano_quantidade / 2)`. Imunidade pode definir a quantidade como
`0`; vulnerabilidade pode multiplicá-la por `2`. Essas são regras editáveis do
pacote, sem comportamento implícito pelos nomes dos campos ou opções.

## Verification

Run `npm run test:rule-packages` for expression evaluation, success pools, physical
dice validation, action atomicity, resource limits, cyclic references, releases,
file validation and persistence isolation. Run `npm run build` for the normal web
checks and production bundle. Browser QA can use the existing development-only
local authentication mode; it is never enabled in production builds.
