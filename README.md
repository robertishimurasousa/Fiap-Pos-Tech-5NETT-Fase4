# FIAP 5NETT — Fase 4

Projeto da **atividade substitutiva da Pós Tech em Arquitetura de Sistemas .NET com Azure — FIAP 5NETT**. A proposta é demonstrar a comunicação assíncrona entre dois microsserviços .NET usando MassTransit e RabbitMQ.

[Arquitetura](#arquitetura) · [Execução local](#execução-local) · [Validação](#validação) · [Demonstração em vídeo](#demonstração-em-vídeo)

**Estado atual.** A tela envia as notas e acompanha o resultado pelo identificador da solicitação. A API produtora envia a mensagem pelo MassTransit, e a consumidora lê a fila `processar-resultados`, calcula a média e grava o resultado em SQLite.

## Arquitetura

![O frontend envia as notas ao produtor e consulta o resultado no consumidor. O produtor envia a mensagem pelo MassTransit para a fila no RabbitMQ. O consumidor processa a mensagem e grava o resultado no SQLite.](docs/images/fluxo-mensageria.png)

| Componente | Responsabilidade |
| --- | --- |
| `src/Produtor.Api` | Receber uma solicitação e enviar uma mensagem pelo MassTransit. |
| RabbitMQ | Receber a mensagem e encaminhá-la ao consumidor. |
| `src/Consumidor.Api` | Processar a mensagem pelo MassTransit e expor o resultado para consulta. |
| SQLite | Armazenar a média e a situação pelo ID da solicitação. |
| `src/Frontend` | Enviar a solicitação e acompanhar o resultado pelo identificador. |
| `src/Contratos` | Definir o contrato compartilhado entre produtor e consumidor. |

O enunciado deixa livre a escolha do objeto enviado entre os projetos.

## Execução local

Na raiz do repositório, configure as credenciais do RabbitMQ no arquivo `.env` (já ignorado pelo Git) e inicie o ambiente:

```sh
if [ ! -f .env ]; then
  (umask 077; printf 'RABBITMQ_DEFAULT_USER=fiap\nRABBITMQ_DEFAULT_PASS=%s\n' "$(openssl rand -hex 24)" > .env)
fi
docker compose up --build --wait
```

O Compose usa `RABBITMQ_DEFAULT_USER` e `RABBITMQ_DEFAULT_PASS` do `.env` para configurar o RabbitMQ e as conexões das APIs. O arquivo fica fora do Git. As portas publicadas ficam no endereço local.

| Serviço | Endereço padrão | Variável de porta |
| --- | --- | --- |
| Frontend | <http://127.0.0.1:5080> | `FASE4_FRONTEND_PORTA` |
| API produtora | <http://127.0.0.1:5081/health> | `FASE4_PRODUTOR_PORTA` |
| API consumidora | <http://127.0.0.1:5082/health> | `FASE4_CONSUMIDOR_PORTA` |
| Painel RabbitMQ | <http://127.0.0.1:15672> | `FASE4_RABBITMQ_PAINEL_PORTA` |
| RabbitMQ (AMQP) | `127.0.0.1:5672` | `FASE4_RABBITMQ_AMQP_PORTA` |

Para usar outras portas, defina as variáveis correspondentes no `.env`. Para encerrar o ambiente, execute `docker compose down`.

O endpoint `/health` de cada API indica que o processo HTTP está respondendo. O endpoint `/ready` retorna HTTP `200` quando o MassTransit está pronto e HTTP `503` quando a conexão com o broker está indisponível. No painel do RabbitMQ, consulte as conexões `fiap-produtor` e `fiap-consumidor` e a fila durável `processar-resultados`.

### Usar a tela

Abra <http://127.0.0.1:5080>, informe as duas notas e selecione **Enviar notas**. A tela mostra o ID aceito e consulta o resultado até exibir a média e a situação. Se a consulta falhar ou atingir 30 segundos, use **Consultar novamente** para retomar pelo mesmo ID.

O navegador fala com o próprio frontend. O servidor ASP.NET Core do frontend encaminha as requisições às duas APIs na rede do Compose. Configure `Apis__Produtor` e `Apis__Consumidor` se executar o frontend em outro ambiente. No host, os endereços padrão são as portas 5081 e 5082.

### Enviar uma solicitação

Envie duas notas numéricas entre 0 e 10, inclusive, para a API produtora.

```sh
curl -i http://127.0.0.1:5081/solicitacoes \
  -H 'Content-Type: application/json' \
  -d '{"nota1":6,"nota2":8}'
```

A resposta `202 Accepted` inclui `solicitacaoId` após a confirmação do envio pelo RabbitMQ. O mesmo ID identifica a mensagem na fila e aparece no log do produtor. Notas ausentes ou inválidas retornam `400`. Quando o broker está indisponível ou o envio fica sem confirmação, a API retorna `503`. O prazo padrão é de 5 segundos e pode ser ajustado com `FASE4_PRAZO_ENVIO_SEGUNDOS` no `.env`, entre 1 e 30.

### Consultar o resultado

Substitua o UUID abaixo pelo `solicitacaoId` recebido da API produtora.

```sh
curl -i http://127.0.0.1:5082/resultados/c5ddee1f-c9d0-4bf9-b10b-dfd730eac377
```

A resposta é `404` enquanto o ID está sem resultado. Após o processamento, retorna `200` com `solicitacaoId`, `media` e `situacao`. A média de 6 e 8 é 7 e resulta em `Aprovado`. A classificação usa a média decimal sem arredondar. Novas entregas com o mesmo ID preservam o resultado já gravado.

O SQLite fica no volume `dados-resultados`, que permanece disponível ao recriar o container do consumidor.

Com o SDK .NET 10 instalado, compile a solução localmente.

```sh
dotnet build Fiap.Fase4.slnx --configuration Release
```

## Validação

Com o Compose em execução, o teste de fumaça verifica as sondas HTTP das três aplicações, a página do frontend e a disponibilidade do RabbitMQ e de seu painel.

```sh
sh tests/smoke-compose.sh
```

Para conferir também a prontidão das APIs, as duas conexões e a fila pelo painel, execute com Python 3:

```sh
python3 tests/smoke-mensageria.py
```

Para validar o produtor, use um Compose de teste com a fila vazia e o serviço `consumidor` parado. O teste envia notas válidas e inválidas e confere os IDs e os dados que chegaram à fila.

```sh
python3 tests/smoke-mensageria.py --produtor
```

Com o Compose de teste em execução, a suíte de navegador verifica o envio real, a validação por teclado, a consulta e as tentativas de recuperação. Instale as dependências de teste e o WebKit uma vez com Node.js e npm.

```sh
npm --prefix tests/frontend ci
npm --prefix tests/frontend exec -- playwright install webkit
FASE4_FRONTEND_URL="http://$(docker compose port frontend 8080)" npm --prefix tests/frontend test
```

O teste do consumidor usa um Compose descartável. Verifica a consulta, as médias, a reentrega e a persistência após recriar o container. Com o `.env` configurado, execute em um projeto isolado com portas temporárias.

```sh
(
  set -e
  export COMPOSE_PROJECT_NAME="fiap-fase4-teste-$$"
  export FASE4_FRONTEND_PORTA=0 FASE4_PRODUTOR_PORTA=0 FASE4_CONSUMIDOR_PORTA=0
  export FASE4_RABBITMQ_AMQP_PORTA=0 FASE4_RABBITMQ_PAINEL_PORTA=0
  trap 'docker compose down --volumes' EXIT
  docker compose up -d --build --wait
  python3 tests/smoke-mensageria.py --consumidor
)
```

Para simular uma queda do broker em um ambiente de teste, pare apenas o RabbitMQ e use o modo de indisponibilidade do teste.

```sh
docker compose stop rabbitmq
python3 tests/smoke-mensageria.py --broker-indisponivel
python3 tests/smoke-mensageria.py --produtor --broker-indisponivel
docker compose up --wait rabbitmq
python3 tests/smoke-mensageria.py
```

### Ensaio de ponta a ponta

Use um Compose de teste com os serviços prontos e a fila `processar-resultados` vazia. Entre no painel do RabbitMQ com as credenciais do `.env` e abra a fila na aba **Queues and Streams**.

1. Execute `docker compose stop consumidor`. Mantenha o frontend, o produtor e o RabbitMQ em execução.
2. Na tela, envie as notas **6** e **8**. Na aba de rede do navegador, confira que `POST /api/solicitacoes` retornou `202 Accepted`. Guarde o ID exibido. Enquanto o consumidor estiver parado, a tela informa **Consulta indisponível**.
3. No painel, confira `Ready = 1` na fila `processar-resultados`. A mensagem fica disponível na fila enquanto o consumidor estiver parado.
4. Execute `docker compose start consumidor`. Aguarde a API consumidora ficar pronta e selecione **Consultar novamente**. Confira o mesmo ID, a média **7** e a situação **Aprovado**. No painel do RabbitMQ, aguarde `Ready = 0` e `Unacked = 0`.
5. Execute `docker compose logs produtor consumidor` e procure pelo mesmo ID na confirmação do produtor e na gravação do consumidor.

Para conferir casos adicionais, informe **11** e **8** e confirme que a tela impede o envio. Depois, envie **6,99** e **7** e confira a média **6,995** e a situação **Reprovado**.

## Demonstração em vídeo

O vídeo é o entregável acadêmico. Ele deverá mostrar os três passos do fluxo em execução, do envio dos dados ao processamento pelo consumidor. O link será acrescentado ao README quando o vídeo estiver disponível.
