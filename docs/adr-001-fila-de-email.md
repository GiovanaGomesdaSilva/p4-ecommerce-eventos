# ADR 001 - Fila de e-mail com Redis

**Status:** Aceito
**Data:** 28/11/2026

## Contexto

Antes, quando alguém fazia um pedido, a API só respondia depois de mandar o e-mail de confirmação. Isso deixava o pedido lento: medimos uns 4 segundos por pedido, e quase tudo era esperando o servidor de e-mail.

Outro problema: se o e-mail desse erro, a API respondia erro 500, mesmo o pedido já estando salvo no banco e pago.

O e-mail não precisa sair na mesma hora do pedido, então dá pra mandar ele depois.

## Decisão

A API agora salva o pedido, coloca ele numa fila do Redis com `LPUSH` e já responde. Um **worker**, que roda em outro container, fica lendo essa fila com `BRPOP` e manda os e-mails.

O `OrderService` não sabe que existe Redis. Ele só conhece a interface `IOrderQueue`, e quem liga essa interface à `RedisOrderQueue` é o `container.ts`.

### Por que lista e não publish/subscribe?

O Redis também tem o pub/sub, mas ele não serve pra esse caso por dois motivos:

1. **No pub/sub a mensagem some se ninguém estiver ouvindo.** Se o worker estiver parado, os pedidos publicados nesse tempo se perdem. Na lista, o pedido fica guardado até um worker pegar. Testamos isso: paramos o worker, fizemos 3 pedidos, eles ficaram na fila, e quando o worker voltou os 3 e-mails foram enviados.
2. **No pub/sub todo mundo recebe tudo.** Com dois workers, cada um receberia todos os pedidos, e o cliente ia receber o e-mail duas vezes. Com `BRPOP`, quando um worker pega o pedido ele sai da fila, então só um worker manda cada e-mail. Testamos com `--scale worker=2` e cada pedido foi enviado uma vez só.

Resumindo: a lista funciona como uma fila de senha (cada senha é chamada uma vez e espera até ser chamada), e o pub/sub funciona como uma rádio (quem não estava ouvindo perdeu).

## Consequências

**O que melhorou:**
- O pedido caiu de uns 4 segundos pra uns 0,1 segundo.
- Se o e-mail falhar, o pedido não dá mais erro.
- Se o worker cair, os pedidos esperam na fila e não se perdem.
- Dá pra colocar mais workers se tiver muito pedido.
- Se um dia quiser trocar o Redis por outra fila, é só criar outra classe que implementa `IOrderQueue`.

**O que piorou ou ficou de risco:**
- A resposta da API não traz mais o link do e-mail, porque ele é enviado depois.
- Agora tem mais coisa pra subir e cuidar: o Redis e o worker.
- O `BRPOP` tira o pedido da fila antes de mandar o e-mail. Se o envio der erro, ou se o worker cair bem nessa hora, aquele e-mail se perde e só fica o erro no log. Dá pra melhorar isso depois usando `BLMOVE` pra uma lista de "em processamento".
- O Redis está sem volume, então se o container dele for recriado os pedidos que estavam na fila se perdem.
