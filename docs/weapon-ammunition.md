# Munição de armas

No cartão de uma arma com a propriedade **Munição**, abra o seletor de munições ou a engrenagem.

1. Marque os tipos compatíveis com a arma.
2. Em cada componente necessário, marque **Consumir em cada disparo (1 unidade)**. Por exemplo, selecione bala e pólvora para gastar as duas juntas. Tipos apenas compatíveis não são gastos.
3. Para cada tipo, configure **Após usar nesta arma**:
   - **Sempre manter para recuperar**: sai do inventário e vai para o chão, disponível para recuperação.
   - **Destruir ao usar**: sai do inventário e não vai para o chão.
   - **Chance de quebrar**: defina uma porcentagem de 0 a 100. O servidor testa cada unidade; apenas as que não quebrarem vão para o chão.
4. Salve a configuração. Ela pertence à instância equipada da arma.

**Rolar ataque** gasta automaticamente uma unidade de cada componente selecionado, inclusive ao errar e com vantagem/desvantagem. Rolar somente o dano ou ajustar uma rolagem já feita não gasta munição novamente. Repetir uma requisição recente com o mesmo identificador reutiliza o resultado, sem repetir o gasto ou a chance de quebra.

O contador principal mostra quantos disparos completos ainda são possíveis: 10 balas e 5 porções de pólvora permitem 5 disparos. Se faltar qualquer componente, o ataque é bloqueado sem descontar os demais. A seleção não muda automaticamente quando um tipo acaba.

A seleção e o contador somam a munição dos bolsos com a do inventário. O gasto usa primeiro os bolsos e completa com os demais estoques, preservando a localização das pilhas restantes. Ao acabar uma pilha de bolso, seu espaço é liberado. Destruição, recuperação e histórico usam as mesmas regras para ambas as origens.

O botão **−** permite gastar um disparo sem rolar dados. Na engrenagem é possível gastar de 1 a 100 disparos da configuração salva. Gasto manual e automático usam as mesmas regras, registram o resultado e permitem desfazer pelo histórico. Seleções antigas de uma única munição continuam válidas.

Esta mudança requer a publicação do servidor de sessão e das interfaces do site/Owlbear.
