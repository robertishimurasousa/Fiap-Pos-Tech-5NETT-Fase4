import argparse
import base64
import json
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import UUID


def compose(*arguments):
    return subprocess.check_output(["docker", "compose", *arguments], text=True).strip()


def aguardar_status(servico, rota, esperado):
    endereco = compose("port", servico, "8080")
    limite = time.monotonic() + 30
    while time.monotonic() < limite:
        try:
            with urlopen(f"http://{endereco}{rota}", timeout=2) as resposta:
                status = resposta.status
        except HTTPError as erro:
            status = erro.code
        except URLError:
            status = None
        if status == esperado:
            return
        if status not in (None, 200, 503):
            raise SystemExit(f"{servico} {rota} retornou HTTP {status}; esperado {esperado}.")
        time.sleep(1)
    raise SystemExit(f"{servico} {rota} não retornou HTTP {esperado} no prazo.")


def consultar_painel(rota, endereco, autorizacao):
    requisicao = Request(f"http://{endereco}/api/{rota}", headers={"Authorization": autorizacao})
    with urlopen(requisicao, timeout=5) as resposta:
        return json.load(resposta)


def aguardar_conexoes(painel, autorizacao):
    esperadas = {"fiap-produtor", "fiap-consumidor"}
    limite = time.monotonic() + 15
    while time.monotonic() < limite:
        conexoes = consultar_painel("connections", painel, autorizacao)
        nomes = {conexao["client_properties"].get("connection_name") for conexao in conexoes}
        if esperadas.issubset(nomes):
            return
        time.sleep(1)
    raise SystemExit("O RabbitMQ não reportou as conexões do produtor e do consumidor.")


def configurar_painel():
    configuracao = json.loads(compose("config", "--format", "json"))
    ambiente = configuracao["services"]["rabbitmq"]["environment"]
    credencial = f'{ambiente["RABBITMQ_DEFAULT_USER"]}:{ambiente["RABBITMQ_DEFAULT_PASS"]}'
    autorizacao = "Basic " + base64.b64encode(credencial.encode()).decode()
    painel = compose("port", "rabbitmq", "15672")
    return painel, autorizacao


def verificar_topologia():
    painel, autorizacao = configurar_painel()
    fila = consultar_painel("queues/%2F/processar-resultados", painel, autorizacao)
    if not fila["durable"] or fila["auto_delete"]:
        raise SystemExit("A fila processar-resultados deve ser durável e permanecer após a desconexão.")
    aguardar_conexoes(painel, autorizacao)


def postar_json(url, dados, cabecalhos=None, timeout=12):
    headers = {"Content-Type": "application/json", **(cabecalhos or {})}
    requisicao = Request(url, data=json.dumps(dados).encode(), headers=headers)
    try:
        with urlopen(requisicao, timeout=timeout) as resposta:
            return resposta.status, json.load(resposta)
    except HTTPError as erro:
        with erro:
            corpo = erro.read()
            return erro.code, json.loads(corpo) if corpo else {}


def confirmar_status(acao, atual, esperado):
    if atual != esperado:
        raise SystemExit(f"{acao} retornou HTTP {atual}; esperado {esperado}.")


def ler_mensagens(painel, autorizacao, limite):
    status, mensagens = postar_json(
        f"http://{painel}/api/queues/%2F/processar-resultados/get",
        {"count": limite, "ackmode": "ack_requeue_true", "encoding": "auto"},
        {"Authorization": autorizacao},
    )
    confirmar_status("Leitura da fila RabbitMQ", status, 200)
    return mensagens


def testar_produtor(broker_indisponivel):
    endereco = compose("port", "produtor", "8080")
    url = f"http://{endereco}/solicitacoes"
    aguardar_status("produtor", "/health", 200)
    if broker_indisponivel:
        aguardar_status("produtor", "/ready", 503)
        configuracao = json.loads(compose("config", "--format", "json"))
        ambiente = configuracao["services"]["produtor"]["environment"]
        prazo = int(ambiente["Mensageria__PrazoEnvioSegundos"])
        inicio = time.monotonic()
        status, corpo = postar_json(url, {"nota1": 6, "nota2": 8}, timeout=prazo + 3)
        tempo = time.monotonic() - inicio
        confirmar_status("Solicitação válida com broker parado", status, 503)
        if "solicitacaoId" in corpo:
            raise SystemExit("A API informou um ID de aceite com o broker parado.")
        status, _ = postar_json(url, {"nota1": 11, "nota2": 8})
        confirmar_status("Solicitação inválida com broker parado", status, 400)
        print(f"Sem broker, POST /solicitacoes respondeu 503 em {tempo:.2f}s e rejeitou notas inválidas com 400.")
        return

    aguardar_status("produtor", "/ready", 200)
    painel, autorizacao = configurar_painel()
    if ler_mensagens(painel, autorizacao, 1):
        raise SystemExit("Use um Compose de teste com a fila vazia e o consumidor desligado.")

    aceitas = {}
    for nota1, nota2 in ((6, 8), (0, 10), (6.99, 7)):
        status, corpo = postar_json(url, {"nota1": nota1, "nota2": nota2})
        confirmar_status("Solicitação válida", status, 202)
        identificador = str(UUID(corpo["solicitacaoId"]))
        if identificador in aceitas:
            raise SystemExit("A API reutilizou o ID de outra solicitação.")
        aceitas[identificador] = (nota1, nota2)

    for dados in (
        {},
        {"nota1": 6},
        {"nota2": 8},
        {"nota1": None, "nota2": 8},
        {"nota1": -0.01, "nota2": 8},
        {"nota1": 6, "nota2": 10.01},
        {"nota1": "6", "nota2": 8},
        {"nota1": 6, "nota2": True},
    ):
        status, _ = postar_json(url, dados)
        confirmar_status(f"Solicitação inválida {dados}", status, 400)

    mensagens = ler_mensagens(painel, autorizacao, len(aceitas) + 1)
    if len(mensagens) != len(aceitas):
        raise SystemExit("A fila deve conter uma mensagem por solicitação aceita.")
    recebidas = {}
    for entrega in mensagens:
        envelope = json.loads(entrega["payload"])
        mensagem = envelope["message"]
        identificador = mensagem["solicitacaoId"]
        if entrega["properties"]["correlation_id"] != identificador:
            raise SystemExit("O ID de correlação do RabbitMQ diverge do ID da mensagem.")
        recebidas[identificador] = (mensagem["nota1"], mensagem["nota2"])
    if recebidas != aceitas:
        raise SystemExit("IDs ou notas na fila divergem das solicitações aceitas.")

    logs = compose("logs", "--no-color", "produtor")
    if any(identificador not in logs for identificador in aceitas):
        raise SystemExit("O produtor não registrou os IDs das solicitações aceitas.")
    print("POST /solicitacoes: 3 aceites, 8 rejeições e 3 mensagens correlacionadas na fila.")


def main():
    parser = argparse.ArgumentParser(description="Verifica as APIs e a mensageria local no Compose.")
    parser.add_argument("--broker-indisponivel", action="store_true")
    parser.add_argument("--produtor", action="store_true")
    argumentos = parser.parse_args()
    if argumentos.produtor:
        testar_produtor(argumentos.broker_indisponivel)
        return

    prontidao_esperada = 503 if argumentos.broker_indisponivel else 200
    for aplicacao in ("produtor", "consumidor"):
        aguardar_status(aplicacao, "/health", 200)
        aguardar_status(aplicacao, "/ready", prontidao_esperada)

    if argumentos.broker_indisponivel:
        print("Produtor e consumidor retornaram HTTP 200 em /health e 503 em /ready.")
        return

    verificar_topologia()
    print("Produtor e consumidor prontos, com conexões ativas e fila durável no RabbitMQ.")


if __name__ == "__main__":
    main()
