const tamanhoPagina = 10;
const prefixoRegistro = "fiap-fase4:solicitacao:";
const formatoData = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

function lerRegistro(chave, valor) {
    if (!chave?.startsWith(prefixoRegistro) || valor === null) return null;
    try {
        const registro = JSON.parse(valor);
        if (!Number.isFinite(registro?.enviadoEm) || !Number.isFinite(new Date(registro.enviadoEm).getTime())) return null;
        return { ...registro, id: chave.slice(prefixoRegistro.length) };
    } catch {
        return null;
    }
}

function montarLinha(registro) {
    const linha = document.createElement("tr");
    const envio = document.createElement("th");
    envio.scope = "row";

    const data = document.createElement("time");
    data.dateTime = new Date(registro.enviadoEm).toISOString();
    data.textContent = formatoData.format(registro.enviadoEm);
    const id = document.createElement("code");
    id.textContent = registro.id;
    envio.append(data, id);
    linha.append(envio);

    const status = document.createElement("span");
    status.className = "historico-status";
    status.dataset.processado = Boolean(registro.resultado);
    status.textContent = registro.resultado ? "Processado" : "Pendente";
    linha.insertCell().append(status);
    linha.insertCell().textContent = registro.resultado
        ? `Média ${registro.resultado.media} · ${registro.resultado.situacao}`
        : "—";
    return linha;
}

export function iniciarHistorico({ buscarResultado, idEmAcompanhamento, intervaloConsulta, aoProcessar }) {
    const corpo = document.getElementById("historico-linhas");
    const linhaVazia = corpo.firstElementChild;
    const paginacao = document.getElementById("historico-paginacao");
    const indicadorPagina = document.getElementById("historico-pagina");
    const anterior = document.getElementById("historico-anterior");
    const proxima = document.getElementById("historico-proxima");
    const registros = new Map();
    let pagina = 1;
    let visiveis = [];

    function salvar(registro) {
        registros.set(registro.id, registro);
        try {
            localStorage.setItem(prefixoRegistro + registro.id, JSON.stringify(registro));
        } catch {
            // O acompanhamento nesta aba continua quando o armazenamento está indisponível.
        }
    }

    function renderizar() {
        const totalPaginas = Math.max(1, Math.ceil(registros.size / tamanhoPagina));
        pagina = Math.min(pagina, totalPaginas);
        const inicio = (pagina - 1) * tamanhoPagina;
        visiveis = [...registros.values()].reverse()
            .sort((a, b) => b.enviadoEm - a.enviadoEm)
            .slice(inicio, inicio + tamanhoPagina);
        corpo.replaceChildren(...(visiveis.length ? visiveis.map(montarLinha) : [linhaVazia]));
        paginacao.hidden = totalPaginas === 1;
        anterior.disabled = pagina === 1;
        proxima.disabled = pagina === totalPaginas;
        const textoPagina = `Página ${pagina} de ${totalPaginas}`;
        if (indicadorPagina.textContent !== textoPagina) indicadorPagina.textContent = textoPagina;
    }

    function salvarResultado(id, resultado) {
        const registro = registros.get(id);
        if (!registro || registro.resultado || !resultado) return false;
        salvar({ ...registro, resultado });
        return true;
    }

    async function atualizarPendentes() {
        const idAtivo = idEmAcompanhamento();
        const pendentes = visiveis.filter(registro => !registro.resultado && registro.id !== idAtivo);
        const atualizacoes = await Promise.allSettled(pendentes.map(async ({ id }) => {
            const resultado = await buscarResultado(id, AbortSignal.timeout(5000));
            if (!salvarResultado(id, resultado)) return false;
            aoProcessar(id, resultado);
            return true;
        }));
        if (atualizacoes.some(item => item.status === "fulfilled" && item.value)) renderizar();
        setTimeout(atualizarPendentes, intervaloConsulta);
    }

    try {
        for (const chave of Object.keys(localStorage)) {
            if (!chave.startsWith(prefixoRegistro)) continue;
            const registro = lerRegistro(chave, localStorage.getItem(chave));
            if (registro) registros.set(registro.id, registro);
        }
    } catch {
        // A página também funciona em contextos sem armazenamento local.
    }

    window.addEventListener("storage", evento => {
        const registro = lerRegistro(evento.key, evento.newValue);
        if (!registro || registros.get(registro.id)?.resultado) return;
        registros.set(registro.id, registro);
        if (registro.resultado) aoProcessar(registro.id, registro.resultado);
        renderizar();
    });
    anterior.addEventListener("click", () => {
        pagina--;
        renderizar();
    });
    proxima.addEventListener("click", () => {
        pagina++;
        renderizar();
    });
    renderizar();
    setTimeout(atualizarPendentes, intervaloConsulta);

    return {
        registrar(id) {
            if (registros.has(id)) return;
            salvar({ id, enviadoEm: Date.now() });
            pagina = 1;
            renderizar();
        },
        concluir(id, resultado) {
            if (salvarResultado(id, resultado)) renderizar();
        }
    };
}
