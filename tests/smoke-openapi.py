import argparse
import json
import subprocess
from urllib.error import HTTPError
from urllib.request import urlopen


def requisitar(base, rota, status_esperado):
    try:
        with urlopen(f"{base}{rota}", timeout=5) as resposta:
            status, corpo = resposta.status, resposta.read()
    except HTTPError as erro:
        with erro:
            status, corpo = erro.code, erro.read()
    if status != status_esperado:
        raise AssertionError(f"{base}{rota} retornou HTTP {status}; esperado {status_esperado}.")
    return corpo


def esquema(documento, referencia):
    if "$ref" not in referencia:
        return referencia
    return documento["components"]["schemas"][referencia["$ref"].rsplit("/", 1)[-1]]


def verificar_produtor(documento):
    operacao = documento["paths"]["/solicitacoes"]["post"]
    assert {"202", "400", "503"}.issubset(operacao["responses"])
    entrada = esquema(documento, operacao["requestBody"]["content"]["application/json"]["schema"])
    assert set(entrada["required"]) == {"nota1", "nota2"}
    for nome in ("nota1", "nota2"):
        nota = entrada["properties"][nome]
        assert nota["type"] == "number" and nota["minimum"] == 0 and nota["maximum"] == 10
    aceite = esquema(documento, operacao["responses"]["202"]["content"]["application/json"]["schema"])
    assert aceite["properties"]["solicitacaoId"]["format"] == "uuid"


def verificar_consumidor(documento):
    operacao = documento["paths"]["/resultados/{solicitacaoId}"]["get"]
    assert {"200", "404"}.issubset(operacao["responses"])
    parametro, = operacao["parameters"]
    assert parametro["name"] == "solicitacaoId" and parametro["in"] == "path" and parametro["required"]
    assert parametro["schema"]["format"] == "uuid"
    resultado = esquema(documento, operacao["responses"]["200"]["content"]["application/json"]["schema"])
    assert set(resultado["properties"]) == {"solicitacaoId", "media", "situacao"}
    assert resultado["properties"]["media"]["type"] == "number"


def endereco_compose(servico):
    porta = subprocess.check_output(["docker", "compose", "port", servico, "8080"], text=True).strip()
    return f"http://{porta}"


def main():
    parser = argparse.ArgumentParser(description="Verifica o OpenAPI e a referência Scalar da Fase 4.")
    parser.add_argument("--produtor")
    parser.add_argument("--consumidor")
    parser.add_argument("--desabilitado", action="store_true")
    opcoes = parser.parse_args()

    falhas = []
    for nome, base, verificar in (
        ("produtor", opcoes.produtor, verificar_produtor),
        ("consumidor", opcoes.consumidor, verificar_consumidor),
    ):
        base = base or endereco_compose(nome)
        status = 404 if opcoes.desabilitado else 200
        try:
            documento = requisitar(base, "/openapi/v1.json", status)
            pagina = requisitar(base, "/scalar/v1", status)
            if not opcoes.desabilitado:
                assert b"openapi/v1.json" in pagina, f"{nome}: Scalar não aponta para o OpenAPI local."
                verificar(json.loads(documento))
            print(f"{nome}: Scalar e OpenAPI verificados (HTTP {status}).")
        except (AssertionError, KeyError) as erro:
            falhas.append(f"{nome}: {erro}")
    if falhas:
        raise SystemExit("\n".join(falhas))


if __name__ == "__main__":
    main()
