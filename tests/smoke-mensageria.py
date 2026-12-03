import argparse
import base64
import json
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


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


def verificar_topologia():
    configuracao = json.loads(compose("config", "--format", "json"))
    ambiente = configuracao["services"]["rabbitmq"]["environment"]
    credencial = f'{ambiente["RABBITMQ_DEFAULT_USER"]}:{ambiente["RABBITMQ_DEFAULT_PASS"]}'
    autorizacao = "Basic " + base64.b64encode(credencial.encode()).decode()
    painel = compose("port", "rabbitmq", "15672")
    fila = consultar_painel("queues/%2F/processar-resultados", painel, autorizacao)
    if not fila["durable"] or fila["auto_delete"]:
        raise SystemExit("A fila processar-resultados deve ser durável e permanecer após a desconexão.")
    aguardar_conexoes(painel, autorizacao)


def main():
    parser = argparse.ArgumentParser(description="Verifica as APIs e a mensageria local no Compose.")
    parser.add_argument("--broker-indisponivel", action="store_true")
    argumentos = parser.parse_args()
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
