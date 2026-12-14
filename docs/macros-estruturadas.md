# Macros estruturadas

Uma macro executa etapas de cima para baixo e publica um único cartão. Cada etapa tem um nome para seu resultado, uma expressão, uma condição opcional e a opção de publicar ou guardar somente o resultado. Não há gasto de recursos ou aplicação de dano/cura à ficha.

## Criar sem escrever expressões

O editor abre no modo **Visual**. Em **Criar macro**, escolha Ataque e dano, Rolagem simples, Mostrar CD ou Mensagem.

1. Ajuste os dados e escolha os bônus pelo nome, como Inteligência e proficiência.
2. Para uma regra, selecione **Só quando…** e monte uma frase: **Ataque — dado natural (sem bônus)** → **é igual a** → **20**. O total com bônus é uma opção separada.
3. Para dados diferentes, abra **Mudar conforme o resultado** e configure **Se acontecer** e **Caso contrário**. O editor desativa o crítico automático ao criar essa variação, evitando dobrar os dados novamente.
4. Nas mensagens, escreva normalmente e use **Inserir resultado no texto**. Os resultados aparecem como blocos identificados, que podem ser removidos sem editar códigos.
5. Confira a **Prévia do cartão**, que não lança dados, e salve.

As partes ficam recolhidas; abra apenas a que quiser ajustar. Nomes internos, capturas e expressões completas continuam disponíveis no modo **Avançado**. Fórmulas que o modo visual não representa são preservadas e oferecem um atalho para edição avançada.

## Exemplo

| Nome do resultado | Tipo | Expressão | Executar se | Publicar |
| --- | --- | --- | --- | --- |
| `ataque` | Ataque | `1d20 + @int.mod + @proficiency` | vazio | Sim |
| `critico` | Calcular valor | `ataque.natural >= 19` | vazio | Não |
| `dano` | Dano | `if(critico, 6d6, 3d6)` | `ataque.total >= input.ca` | Sim |
| `cura` | Calcular valor | `floor(dano.total / 2)` | `dano.executed` | Não |
| `resumo` | Texto | `**Dano:** {{if(dano.executed, dano.total, 0)}} · **Cura:** {{if(cura.executed, cura, 0)}}` | vazio | Sim |

`input.ca` cria um campo na própria macro para informar a CA antes de clicar em Rolar. `cura` é apenas um valor calculado; não altera os pontos de vida. O botão mantém os atalhos Shift para vantagem e Alt para desvantagem.

## Resultados de uma rolagem

Para uma etapa chamada `ataque`:

| Referência | Valor |
| --- | --- |
| `ataque.total` | Resultado final da expressão. |
| `ataque.natural` | D20 mantido, quando a expressão lançou um único d20. Com vantagem/desvantagem, usa o dado escolhido. |
| `ataque.diceTotal` | Soma dos dados mantidos, antes do restante da expressão. |
| `ataque.modifier` | `total - diceTotal`. Em `1d20 + 4`, vale 4. Em expressões com multiplicação ou outras operações, é a diferença calculada após essas operações. |
| `ataque.die1`, `ataque.die2` | Dados individuais em ordem de lançamento, incluindo os descartados. |
| `ataque.rawTotal` | Soma de todos os dados, incluindo os descartados. |
| `ataque.count`, `ataque.keptCount` | Quantidade de dados lançados e mantidos, respectivamente. |
| `ataque.min`, `ataque.max` | Menor e maior dado lançado, incluindo descartados. |
| `ataque.group1.kept` | Valor mantido do primeiro grupo; em um grupo sem descarte, sua soma. |
| `ataque.group1.sum` | Soma bruta do grupo. |
| `ataque.group1.die1` | Primeiro dado individual desse grupo. |
| `ataque.group1.count`, `ataque.group1.sides` | Quantidade de dados e lados do grupo. |
| `ataque.executed` | Se a etapa foi executada. |

`16 + 4` tem natural 16, modificador 4 e total 20. Portanto, `ataque.natural == 20` é falso e `ataque.total == 20` é verdadeiro.

Em **Capturar valores em outras variáveis**, é possível guardar, por exemplo, `d20 = ataque.natural`. A partir da próxima captura ou etapa, use `d20` diretamente. O seletor visual oferece os resultados anteriores e, dentro de uma captura, os resultados da própria etapa.

Uma etapa de cálculo salva diretamente um número, texto ou booleano em seu nome, como `critico`. Também aceita `critico.value`. As capturas seguem a mesma convenção.

## Expressões

- Aritmética: `+`, `-`, `*`, `/`, `%`, parênteses e sinais unários.
- Comparações: `==`, `!=`, `<`, `<=`, `>`, `>=`.
- Lógica booleana: `&&`, `||`, `!`, `true`, `false`.
- Condicionais: `if(condicao, sim, nao)` ou `condicao ? sim : nao`.
- Funções: `min`, `max`, `sum`, `round`, `floor`, `ceil`, `abs`, `clamp`, `number`, `string`.
- Dados: `1d20`, `3d6`, `a-1d20`, `d-1d20` e `dice(quantidade, lados)`. Exemplo: `dice(input.nivel, 6)`.
- Ficha: referências do seletor, como `character.attributeModifier.int`, e os atalhos `@int.mod`, `@proficiency` e `@{character.level}`.
- Parâmetros: `input.nome`. A forma anterior `?{nivel|3|4|5}` continua oferecendo uma lista de opções.
- Texto: `{{expressao}}`, com formatação como `**negrito**`. Exemplo: `{{if(critico, 'Crítico!', 'Acerto normal')}}`.

`if`, `?:`, `&&` e `||` avaliam somente o ramo necessário. `if(critico, 6d6, 3d6)` não rola os dois conjuntos de dados. As condições devem retornar um booleano, não um número.

Uma etapa ignorada não lança dados nem cria seus valores e capturas. Ela disponibiliza `nome.executed == false`. Use `if(nome.executed, nome.total, 0)` ou outra condição para tratar essa ausência. Referências futuras, nomes repetidos e ciclos são rejeitados. Os nomes diferenciam maiúsculas de minúsculas.

## Dano crítico e modo de dados físicos

A regra de crítico da campanha é uma opção explícita de cada etapa de dano, com uma condição por expressão. Seu resultado final fica disponível para as etapas seguintes depois da aplicação da regra. Para controlar a quantidade de dados na própria expressão, como `if(critico, 6d6, 3d6)`, deixe essa opção vazia.

No modo de dados físicos, macros com rolagens publicam suas expressões e condições sem inventar resultados para etapas dependentes. Macros que apenas calculam e mostram informações continuam calculando normalmente.

Macros anteriores mantêm seu interpretador até serem editadas. O editor converte as opções anteriores em expressões editáveis; cancelar não altera a macro salva. Cada etapa estruturada passa a controlar seus próprios dados e a aplicação opcional da regra de crítico.

## Limites

Até 40 etapas, 8 capturas por etapa e 20 parâmetros. Expressões têm até 1000 caracteres; textos de etapa, até 2000. Os dados ficam limitados a 1000 lançamentos por execução, incluindo extras de crítico. Expressões, aninhamento e tamanho do cartão são limitados; não executam JavaScript ou código arbitrário.
