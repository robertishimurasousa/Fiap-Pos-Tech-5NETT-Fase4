import { iniciarHistorico } from "./historico.js";

const intervaloConsulta = 2000;
const prazoConsulta = 30000;
const formatoMedia = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 20, useGrouping: false });
const formulario = document.getElementById("formulario");
const campos = [...formulario.querySelectorAll("input")];
const erroFormulario = document.getElementById("erro-formulario");
const botaoEnviar = document.getElementById("enviar");
const botaoConsultar = document.getElementById("consultar");
const estado = document.getElementById("estado");
const tituloEstado = document.getElementById("estado-titulo");
const detalheEstado = document.getElementById("estado-detalhe");
const registroId = document.getElementById("registro-id");
const registroResultado = document.getElementById("registro-resultado");
const textoId = document.getElementById("solicitacao-id");
const textoMedia = document.getElementById("media");
const textoSituacao = document.getElementById("situacao");
let solicitacaoId;
let acompanhamento;
const historico = iniciarHistorico({
    buscarResultado,
    idEmAcompanhamento: () => acompanhamento?.id,
    intervaloConsulta,
    aoProcessar: (id, resultado) => {
        if (id === solicitacaoId) exibirResultado(resultado);
    }
});

function exibirEstado(tipo, titulo, detalhe) {
    estado.dataset.estado = tipo;
    tituloEstado.textContent = titulo;
    detalheEstado.textContent = detalhe;
}

function marcarNota(campo, mensagem) {
    const erro = document.getElementById(`erro-${campo.id}`);
    erro.textContent = mensagem;
    erro.hidden = !mensagem;
    if (mensagem) {
        campo.setAttribute("aria-invalid", "true");
    } else {
        campo.removeAttribute("aria-invalid");
    }
}

function lerNota(campo) {
    const partes = /^(\d*)(?:[.,](\d+))?$/.exec(campo.value.trim());
    if (!partes || !(partes[1] || partes[2])) {
        marcarNota(campo, "Informe uma nota de 0 a 10.");
        return null;
    }

    const inteira = (partes[1] || "0").replace(/^0+(?=\d)/, "");
    const fracao = partes[2] || "";
    if (Number(inteira) > 10 || (inteira === "10" && /[1-9]/.test(fracao))) {
        marcarNota(campo, "Informe uma nota de 0 a 10.");
        return null;
    }
    marcarNota(campo, "");
    return fracao ? `${inteira}.${fracao}` : inteira;
}

function formatarMedia(valor, literal) {
    if (!literal || !/^\d+(?:\.\d+)?$/.test(literal)) return formatoMedia.format(valor);
    const [inteira, fracao = ""] = literal.split(".");
    const casas = fracao.replace(/0+$/, "");
    return casas ? `${inteira},${casas}` : inteira;
}

function cancelarConsulta() {
    if (!acompanhamento) return;
    const anterior = acompanhamento;
    acompanhamento = null;
    clearTimeout(anterior.proxima);
    clearTimeout(anterior.limite);
    anterior.controle.abort();
}

function pausarConsulta(consulta, titulo, detalhe) {
    if (consulta !== acompanhamento) return;
    cancelarConsulta();
    exibirEstado("aviso", titulo, detalhe);
    botaoConsultar.hidden = false;
}

function exibirResultado({ media, situacao }) {
    cancelarConsulta();
    botaoConsultar.hidden = true;
    textoMedia.textContent = media;
    textoSituacao.textContent = situacao;
    registroResultado.hidden = false;
    exibirEstado("final", "Resultado disponível", `Média ${media}. ${situacao}.`);
}

async function buscarResultado(id, signal) {
    const resposta = await fetch(`/api/resultados/${encodeURIComponent(id)}`, { cache: "no-store", signal });
    if (resposta.status === 404) return null;
    if (resposta.status !== 200) throw new Error("Consulta indisponível");

    let mediaDecimal;
    const resultado = JSON.parse(await resposta.text(), (chave, valor, origem) => {
        if (chave === "media" && typeof valor === "number") mediaDecimal = origem?.source;
        return valor;
    });
    if (resultado?.solicitacaoId !== id || !Number.isFinite(resultado.media) ||
        !["Aprovado", "Reprovado"].includes(resultado.situacao)) {
        throw new Error("Resultado inválido");
    }
    return { media: formatarMedia(resultado.media, mediaDecimal), situacao: resultado.situacao };
}

async function consultar(consulta) {
    try {
        const resultado = await buscarResultado(consulta.id, consulta.controle.signal);
        if (consulta !== acompanhamento) return;
        if (!resultado) {
            consulta.proxima = setTimeout(() => consultar(consulta), intervaloConsulta);
            return;
        }

        historico.concluir(consulta.id, resultado);
        exibirResultado(resultado);
    } catch {
        pausarConsulta(consulta, "Consulta indisponível", "Tente consultar de novo para acompanhar o mesmo ID.");
    }
}

function iniciarConsulta(id) {
    cancelarConsulta();
    const consulta = { id, controle: new AbortController() };
    acompanhamento = consulta;
    botaoConsultar.hidden = true;
    exibirEstado("progresso", "Aguardando processamento", "A tela consulta o resultado automaticamente.");
    consulta.limite = setTimeout(() => {
        pausarConsulta(consulta, "Consulta automática pausada", "Nenhum resultado ficou disponível em 30 segundos.");
    }, prazoConsulta);
    void consultar(consulta);
}

async function enviar(evento) {
    evento.preventDefault();
    if (botaoEnviar.disabled) return;

    const notas = campos.map(lerNota);
    const invalida = notas.indexOf(null);
    erroFormulario.hidden = invalida === -1;
    if (invalida !== -1) {
        campos[invalida].focus();
        return;
    }

    cancelarConsulta();
    solicitacaoId = undefined;
    registroId.hidden = true;
    registroResultado.hidden = true;
    botaoConsultar.hidden = true;
    botaoEnviar.disabled = true;
    botaoEnviar.textContent = "Enviando…";
    exibirEstado("progresso", "Enviando notas", "Aguardando a confirmação da API.");

    try {
        const resposta = await fetch("/api/solicitacoes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            // Os valores já são literais numéricos validados. Enviá-los assim preserva os decimais.
            body: `{"nota1":${notas[0]},"nota2":${notas[1]}}`
        });
        if (resposta.status === 400) {
            exibirEstado("aviso", "Notas rejeitadas", "Confira as duas notas e envie de novo.");
            return;
        }
        if (resposta.status !== 202) {
            throw new Error("Envio indisponível");
        }
        const aceite = await resposta.json();
        if (typeof aceite.solicitacaoId !== "string" ||
            !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(aceite.solicitacaoId)) {
            throw new Error("Identificador inválido");
        }
        solicitacaoId = aceite.solicitacaoId;
        textoId.textContent = solicitacaoId;
        registroId.hidden = false;
        historico.registrar(solicitacaoId);
        iniciarConsulta(solicitacaoId);
    } catch {
        exibirEstado("aviso", "Envio indisponível", "As notas foram mantidas no formulário. Tente enviar novamente.");
    } finally {
        botaoEnviar.disabled = false;
        botaoEnviar.textContent = "Enviar notas";
    }
}

for (const campo of campos) {
    campo.addEventListener("input", () => {
        marcarNota(campo, "");
        erroFormulario.hidden = true;
    });
}
formulario.addEventListener("submit", enviar);
botaoConsultar.addEventListener("click", () => {
    if (!solicitacaoId) return;
    iniciarConsulta(solicitacaoId);
    tituloEstado.focus();
});
