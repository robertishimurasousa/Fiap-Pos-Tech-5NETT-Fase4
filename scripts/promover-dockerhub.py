from pathlib import Path
import re
import subprocess
import sys


OVERLAY = Path("k8s-dockerhub/kustomization.yaml")
INSUMOS = (".github/workflows/dockerhub.yml", ".dockerignore", "Dockerfile", "global.json", "src/")
COMPONENTES = {"produtor", "consumidor", "frontend"}
TAG = re.compile(
    r"^([ \t]+newTag:[ \t]+)(produtor|consumidor|frontend)-([0-9a-f]{40})([ \t]*(?:#[^\n]*)?)$",
    re.MULTILINE,
)


def verifica_git(*argumentos):
    resultado = subprocess.run(["git", *argumentos]).returncode
    if resultado not in (0, 1):
        raise SystemExit(f"Git falhou com código {resultado}.")
    return resultado == 0


def promover(publicada):
    if not re.fullmatch(r"[0-9a-f]{40}", publicada):
        raise SystemExit("Informe o SHA completo da publicação.")

    original = OVERLAY.read_text(encoding="utf-8")
    tags = list(TAG.finditer(original))
    if len(tags) != len(COMPONENTES) or {tag[2] for tag in tags} != COMPONENTES:
        raise SystemExit("O overlay deve conter uma tag por componente.")

    revisoes = {tag[3] for tag in tags}
    if len(revisoes) != 1:
        raise SystemExit("As três tags do overlay devem usar a mesma revisão.")
    atual = revisoes.pop()

    if atual == publicada:
        print("A publicação já está no overlay.")
        return

    if not verifica_git("merge-base", "--is-ancestor", publicada, "HEAD"):
        print("A publicação saiu do histórico da main.")
        return

    if not verifica_git("merge-base", "--is-ancestor", atual, publicada):
        print("O overlay já aponta para uma publicação mais recente ou divergente.")
        return

    if not verifica_git("diff", "--quiet", publicada, "HEAD", "--", *INSUMOS):
        print("Os insumos do build mudaram depois dessa publicação.")
        return

    atualizado = TAG.sub(lambda tag: f"{tag[1]}{tag[2]}-{publicada}{tag[4]}", original)
    OVERLAY.write_text(atualizado, encoding="utf-8")
    print(f"Overlay atualizado para {publicada}.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Uso: python3 scripts/promover-dockerhub.py <sha-publicado>")
    promover(sys.argv[1])
