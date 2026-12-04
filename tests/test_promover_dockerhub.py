from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


RAIZ = Path(__file__).resolve().parents[1]
SCRIPT = RAIZ / "scripts/promover-dockerhub.py"
OVERLAY = "k8s-dockerhub/kustomization.yaml"
MODELO = (RAIZ / OVERLAY).read_text(encoding="utf-8")
SHA_MODELO = re.search(r"newTag: produtor-([0-9a-f]{40})", MODELO).group(1)


class PromocaoDockerHub(unittest.TestCase):
    def setUp(self):
        pasta = TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.raiz = Path(pasta.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Validação")
        self.git("config", "user.email", "validacao@example.test")
        self.git("config", "commit.gpgsign", "false")
        self.dockerfile = self.raiz / "Dockerfile"
        self.dockerfile.write_text("FROM scratch\n", encoding="utf-8")
        self.git("add", "Dockerfile")
        self.git("commit", "-qm", "Versão anterior")
        self.anterior = self.git("rev-parse", "HEAD")
        self.overlay = self.raiz / OVERLAY
        self.overlay.parent.mkdir()
        self.overlay.write_text(MODELO.replace(SHA_MODELO, self.anterior), encoding="utf-8")
        self.git("add", OVERLAY)
        self.git("commit", "-qm", "Configura overlay")
        self.publicada = self.git("rev-parse", "HEAD")

    def git(self, *argumentos):
        return subprocess.check_output(["git", *argumentos], cwd=self.raiz, text=True).strip()

    def promover(self, revisao):
        return subprocess.run(
            [sys.executable, SCRIPT, revisao], cwd=self.raiz, capture_output=True, text=True
        )

    def test_atualiza_as_tres_tags_e_preserva_o_resto_do_overlay(self):
        resultado = self.promover(self.publicada)
        self.assertEqual(resultado.returncode, 0, resultado.stderr)
        self.assertEqual(
            self.overlay.read_text(encoding="utf-8"), MODELO.replace(SHA_MODELO, self.publicada)
        )

    def test_recusa_overlay_com_revisoes_diferentes(self):
        original = self.overlay.read_text(encoding="utf-8").replace(
            f"consumidor-{self.anterior}", f"consumidor-{self.publicada}"
        )
        self.overlay.write_text(original, encoding="utf-8")
        resultado = self.promover(self.publicada)
        self.assertNotEqual(resultado.returncode, 0)
        self.assertIn("mesma revisão", resultado.stderr)
        self.assertEqual(self.overlay.read_text(encoding="utf-8"), original)

    def test_ignora_publicacao_quando_os_insumos_da_imagem_ja_mudaram(self):
        self.dockerfile.write_text("FROM alpine\n", encoding="utf-8")
        self.git("commit", "-qam", "Altera imagem depois do build")
        resultado = self.promover(self.publicada)
        self.assertEqual(resultado.returncode, 0, resultado.stderr)
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_ignora_publicacao_anterior_a_revisao_ja_promovida(self):
        self.git("commit", "--allow-empty", "-qm", "Publicação mais nova")
        nova = self.git("rev-parse", "HEAD")
        self.overlay.write_text(MODELO.replace(SHA_MODELO, nova), encoding="utf-8")
        self.git("commit", "-qam", "Promove revisão mais nova")
        resultado = self.promover(self.publicada)
        self.assertEqual(resultado.returncode, 0, resultado.stderr)
        self.assertEqual(self.git("status", "--porcelain"), "")
