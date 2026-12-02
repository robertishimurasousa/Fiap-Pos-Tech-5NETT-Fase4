# FIAP 5NETT — Fase 4

Projeto da **atividade substitutiva da Pós Tech em Arquitetura de Sistemas .NET com Azure — FIAP 5NETT**. A proposta é demonstrar a comunicação assíncrona entre dois microsserviços .NET usando MassTransit e RabbitMQ.

[Arquitetura](#arquitetura) · [Execução local](#execução-local) · [Validação](#validação) · [Demonstração em vídeo](#demonstração-em-vídeo)

**Estado atual.** O repositório está na etapa de preparação. O cenário de negócio e o contrato da mensagem serão definidos antes da implementação.

## Arquitetura

![Fluxo assíncrono da Fase 4. O produtor .NET envia uma mensagem pelo MassTransit ao RabbitMQ, que a encaminha ao consumidor .NET para processamento.](docs/images/fluxo-mensageria.png)

| Componente | Responsabilidade prevista |
| --- | --- |
| Produtor | Enviar uma mensagem pelo MassTransit. |
| RabbitMQ | Receber a mensagem e encaminhá-la ao consumidor. |
| Consumidor | Receber a mensagem pelo MassTransit e processar os dados. |

O enunciado deixa livre a escolha do objeto enviado entre os projetos.

## Execução local

O fluxo vai exigir o SDK .NET, uma instância do RabbitMQ e os dois projetos configurados com MassTransit. As versões, a configuração do ambiente e os comandos para iniciar e executar o cenário serão documentados junto com a implementação.

## Validação

O critério da FIAP é verificar se a comunicação entre os microsserviços é assíncrona e passa pelo RabbitMQ. A validação do cenário seguirá a mesma mensagem ao longo do fluxo.

- [ ] Confirmar o envio dos dados pelo produtor.
- [ ] Confirmar o recebimento da mensagem pelo RabbitMQ.
- [ ] Confirmar o processamento dos mesmos dados pelo consumidor.

## Demonstração em vídeo

O vídeo é o entregável acadêmico. Ele deverá mostrar os três passos do fluxo em execução, do envio dos dados ao processamento pelo consumidor. O link será acrescentado ao README quando o vídeo estiver disponível.
