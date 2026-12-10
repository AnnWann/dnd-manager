# Slots e peso dos compartimentos

Em **Editar item → Armazenamento**, marque **Contar slots por unidade** para multiplicar os slots pela quantidade da pilha. Por exemplo, 5 unidades de 2 slots ocupam 10 slots; 20 unidades de 0,05 slot ocupam 1 slot. Desmarcado, o valor continua sendo o custo da pilha inteira. Itens antigos permanecem no modo por pilha.

A contagem vale para compartimentos configurados em slots e para os 8 slots dos bolsos. O contador, os movimentos e as trocas de equipamento verificam o custo real dos itens. Consumir munição ou outro item com contagem por unidade libera o espaço correspondente.

Quando **Este item é um compartimento** estiver marcado, a opção **Ignorar o peso dos conteúdos** exclui o conteúdo do peso carregado. O peso do próprio recipiente continua contando. O espaço ocupado e o limite de peso interno continuam sendo verificados; use **Peso máximo ilimitado** para remover esse limite separadamente.

Em JSON, use `slotUsageMode: "unit"` ou `"stack"` junto de `slotsUsed`. A isenção de peso fica em `compartment.ignoreContentsWeight: true`.
