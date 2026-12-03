# FIAP 5NETT — Fase 4

Projeto da **atividade substitutiva da Pós Tech em Arquitetura de Sistemas .NET com Azure — FIAP 5NETT**. A proposta é demonstrar a comunicação assíncrona entre dois microsserviços .NET usando MassTransit e RabbitMQ.

[Arquitetura](#arquitetura) · [Execução local](#execução-local) · [Validação](#validação) · [Demonstração em vídeo](#demonstração-em-vídeo)

**Estado atual.** A API produtora aceita solicitações e as envia ao RabbitMQ pelo MassTransit. Na inicialização do Compose, o serviço `topologia` prepara a fila durável `processar-resultados` e encerra. O cálculo e a consulta do resultado entram no próximo incremento.

## Arquitetura

![Fluxo assíncrono da Fase 4. O produtor .NET envia uma mensagem pelo MassTransit ao RabbitMQ, que a encaminha ao consumidor .NET para processamento.](docs/images/fluxo-mensageria.png)

| Componente | Responsabilidade prevista |
| --- | --- |
| `src/Produtor.Api` | Receber uma solicitação e enviar uma mensagem pelo MassTransit. |
| RabbitMQ | Receber a mensagem e encaminhá-la ao consumidor. |
| `src/Consumidor.Api` | Processar a mensagem pelo MassTransit e expor o resultado para consulta. |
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

### Enviar uma solicitação

Envie duas notas numéricas entre 0 e 10, inclusive, para a API produtora.

```sh
curl -i http://127.0.0.1:5081/solicitacoes \
  -H 'Content-Type: application/json' \
  -d '{"nota1":6,"nota2":8}'
```

A resposta `202 Accepted` inclui `solicitacaoId` após a confirmação do envio pelo RabbitMQ. O mesmo ID identifica a mensagem na fila e aparece no log do produtor. Notas ausentes ou inválidas retornam `400`. Quando o broker está indisponível ou o envio fica sem confirmação, a API retorna `503`. O prazo padrão é de 5 segundos e pode ser ajustado com `FASE4_PRAZO_ENVIO_SEGUNDOS` no `.env`, entre 1 e 30.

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

Para simular uma queda do broker em um ambiente de teste, pare apenas o RabbitMQ e use o modo de indisponibilidade do teste.

```sh
docker compose stop rabbitmq
python3 tests/smoke-mensageria.py --broker-indisponivel
python3 tests/smoke-mensageria.py --produtor --broker-indisponivel
docker compose up --wait rabbitmq
python3 tests/smoke-mensageria.py
```

O critério da FIAP é verificar a comunicação assíncrona pelo RabbitMQ. O cenário de negócio será validado acompanhando a mesma mensagem ao longo do fluxo.

- [ ] Confirmar o envio dos dados pelo produtor.
- [ ] Confirmar o recebimento da mensagem pelo RabbitMQ.
- [ ] Confirmar o processamento dos mesmos dados pelo consumidor.

## Demonstração em vídeo

O vídeo é o entregável acadêmico. Ele deverá mostrar os três passos do fluxo em execução, do envio dos dados ao processamento pelo consumidor. O link será acrescentado ao README quando o vídeo estiver disponível.
