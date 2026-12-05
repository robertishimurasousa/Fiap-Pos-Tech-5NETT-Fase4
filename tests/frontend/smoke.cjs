const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const { webkit } = require("playwright");

const baseUrl = process.env.FASE4_FRONTEND_URL || "http://127.0.0.1:5080";
const id = "c5ddee1f-c9d0-4bf9-b10b-dfd730eac377";
let navegador;

before(async () => {
    navegador = await webkit.launch();
});

after(async () => {
    await navegador?.close();
});

async function abrirPagina(t, viewport) {
    const contexto = await navegador.newContext({ viewport, locale: "pt-BR" });
    t.after(() => contexto.close());
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(5000);
    return pagina;
}

async function enviar(pagina, nota1 = "6", nota2 = "8") {
    await pagina.getByLabel("Nota 1").fill(nota1);
    await pagina.getByLabel("Nota 2").fill(nota2);
    await pagina.getByRole("button", { name: "Enviar notas" }).click();
}

test("a página carrega o CSS do histórico sem reutilizar o endereço antigo", async (t) => {
    const pagina = await abrirPagina(t, { width: 1280, height: 850 });
    const [folha] = await Promise.all([
        pagina.waitForResponse(resposta => resposta.request().resourceType() === "stylesheet" && resposta.ok()),
        pagina.goto(baseUrl)
    ]);
    assert.notEqual(folha.url(), new URL("/estilos.css", baseUrl).href);
    assert.match(folha.headers()["cache-control"] || "", /\bno-cache\b/);
    const tabela = pagina.getByRole("table", { name: "Histórico de solicitações" });
    const preencheCartao = await tabela.evaluate(elemento => {
        const cartao = elemento.closest("section");
        return elemento.clientWidth > cartao.clientWidth * 0.85;
    });
    assert.equal(preencheCartao, true);
});

test("usa as APIs reais para enviar as notas e exibir a média", async (t) => {
    const pagina = await abrirPagina(t);
    await pagina.goto(baseUrl);
    const [resposta] = await Promise.all([
        pagina.waitForResponse(r => r.url().endsWith("/api/solicitacoes")),
        enviar(pagina)
    ]);
    assert.equal(resposta.status(), 202);
    const { solicitacaoId } = await resposta.json();
    assert.match(solicitacaoId, /^[0-9a-f-]{36}$/i);
    await pagina.getByRole("region", { name: "Acompanhamento" }).getByText(solicitacaoId, { exact: true }).waitFor();
    await pagina.getByText("Aprovado", { exact: true }).waitFor();
    assert.equal(await pagina.locator("output").textContent(), "7");
});

test("valida as notas pelo teclado e mantém o layout legível no celular", async (t) => {
    const pagina = await abrirPagina(t, { width: 375, height: 812 });
    let envios = 0;
    await pagina.route("**/api/solicitacoes", async rota => {
        envios++;
        await rota.abort();
    });
    await pagina.goto(baseUrl);
    const nota1 = pagina.getByLabel("Nota 1");
    const nota2 = pagina.getByLabel("Nota 2");
    await pagina.keyboard.press("Tab");
    assert.equal(await nota1.evaluate(elemento => elemento === document.activeElement), true);
    await nota1.fill("-1");
    await pagina.keyboard.press("Tab");
    assert.equal(await nota2.evaluate(elemento => elemento === document.activeElement), true);
    await pagina.keyboard.press("Enter");
    await pagina.getByText("Revise as notas informadas.", { exact: true }).waitFor();
    assert.equal(await nota1.getAttribute("aria-invalid"), "true");
    assert.equal(await nota2.getAttribute("aria-invalid"), "true");
    assert.equal(await nota1.evaluate(elemento => elemento === document.activeElement), true);
    assert.equal(envios, 0);
    assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
});

test("envia uma vez, aguarda um 404 e para de consultar ao exibir 6,995", async (t) => {
    const pagina = await abrirPagina(t);
    await pagina.clock.install();
    let liberarEnvio;
    const envioPendente = new Promise(resolve => { liberarEnvio = resolve; });
    const envios = [];
    const consultas = [];
    await pagina.route("**/api/solicitacoes", async rota => {
        envios.push(rota.request().postDataJSON());
        await envioPendente;
        await rota.fulfill({ status: 202, json: { solicitacaoId: id } });
    });
    await pagina.route("**/api/resultados/*", async rota => {
        consultas.push(new URL(rota.request().url()).pathname);
        if (consultas.length === 1) {
            await rota.fulfill({ status: 404 });
            return;
        }
        await rota.fulfill({ json: { solicitacaoId: id, media: 6.995, situacao: "Reprovado" } });
    });
    await pagina.goto(baseUrl);
    await enviar(pagina, "6,99", "7");
    const resultadoPendente = pagina.waitForResponse(r => r.url().includes("/resultados/") && r.status() === 404);
    try {
        await pagina.getByRole("status").getByText("Enviando notas").waitFor();
        assert.equal(await pagina.getByRole("button", { name: "Enviando…" }).isDisabled(), true);
    } finally {
        liberarEnvio();
    }
    await pagina.getByText("Aguardando processamento", { exact: true }).waitFor();
    await pagina.getByRole("region", { name: "Acompanhamento" }).getByText(id, { exact: true }).waitFor();
    await resultadoPendente;
    await pagina.clock.runFor(2200);
    await pagina.getByText("Reprovado", { exact: true }).waitFor();
    assert.equal(await pagina.locator("output").textContent(), "6,995");
    await pagina.clock.runFor(2500);
    assert.deepEqual(envios, [{ nota1: 6.99, nota2: 7 }]);
    assert.deepEqual(consultas, [`/api/resultados/${id}`, `/api/resultados/${id}`]);
});

test("preserva as notas quando o envio falha", async (t) => {
    const pagina = await abrirPagina(t);
    await pagina.route("**/api/solicitacoes", rota => rota.fulfill({ status: 503 }));
    await pagina.goto(baseUrl);
    await enviar(pagina, "2", "9");
    await pagina.getByText("Envio indisponível", { exact: true }).waitFor();
    assert.equal(await pagina.getByLabel("Nota 1").inputValue(), "2");
    assert.equal(await pagina.getByLabel("Nota 2").inputValue(), "9");
    assert.equal(await pagina.getByRole("button", { name: "Enviar notas" }).isEnabled(), true);
});

test("preserva a precisão decimal no envio e na média exibida", async (t) => {
    const pagina = await abrirPagina(t);
    let enviado;
    await pagina.route("**/api/solicitacoes", async rota => {
        enviado = rota.request().postData();
        await rota.fulfill({ status: 202, json: { solicitacaoId: id } });
    });
    await pagina.route("**/api/resultados/*", rota => rota.fulfill({
        contentType: "application/json",
        body: `{"solicitacaoId":"${id}","media":6.99999999999999995,"situacao":"Reprovado"}`
    }));
    await pagina.goto(baseUrl);
    await enviar(pagina, "6,9999999999999999", "7");
    await pagina.getByText("Reprovado", { exact: true }).waitFor();
    assert.equal(enviado, '{"nota1":6.9999999999999999,"nota2":7}');
    assert.equal(await pagina.locator("output").textContent(), "6,99999999999999995");
});

test("permite retomar pelo mesmo ID após falha de consulta ou fim do prazo", async (t) => {
    const pagina = await abrirPagina(t);
    await pagina.clock.install();
    let resposta = 503;
    const idsConsultados = [];
    await pagina.route("**/api/solicitacoes", rota => rota.fulfill({ status: 202, json: { solicitacaoId: id } }));
    await pagina.route("**/api/resultados/*", async rota => {
        idsConsultados.push(new URL(rota.request().url()).pathname.split("/").at(-1));
        if (resposta !== 200) {
            await rota.fulfill({ status: resposta });
            return;
        }
        await rota.fulfill({ json: { solicitacaoId: id, media: 7, situacao: "Aprovado" } });
    });
    await pagina.goto(baseUrl);
    await enviar(pagina);
    await pagina.getByText("Consulta indisponível", { exact: true }).waitFor();

    resposta = 404;
    const resultadoPendente = pagina.waitForResponse(r => r.url().includes("/resultados/") && r.status() === 404);
    await pagina.getByRole("button", { name: "Consultar novamente" }).click();
    await resultadoPendente;
    await pagina.clock.fastForward(30000);
    await pagina.getByText("Consulta automática pausada", { exact: true }).waitFor();
    await pagina.getByRole("region", { name: "Acompanhamento" }).getByText(id, { exact: true }).waitFor();

    resposta = 200;
    await pagina.getByRole("button", { name: "Consultar novamente" }).click();
    await pagina.getByText("Aprovado", { exact: true }).waitFor();
    assert.ok(idsConsultados.length >= 3);
    assert.ok(idsConsultados.every(consultado => consultado === id));
});

test("pagina os envios mais recentes e atualiza um pendente após recarregar", async (t) => {
    const pagina = await abrirPagina(t, { width: 320, height: 780 });
    await pagina.clock.install();
    const ids = Array.from({ length: 11 }, (_, indice) => `c5ddee1f-c9d0-4bf9-b10b-${String(indice).padStart(12, "0")}`);
    let aceitos = 0;
    let resultadoDisponivel = false;
    await pagina.route("**/api/solicitacoes", rota =>
        rota.fulfill({ status: 202, json: { solicitacaoId: ids[aceitos++] } }));
    await pagina.route("**/api/resultados/*", rota => {
        const solicitacaoId = rota.request().url().split("/").at(-1);
        if (resultadoDisponivel && solicitacaoId === ids[0]) {
            return rota.fulfill({ json: { solicitacaoId, media: 6.995, situacao: "Reprovado" } });
        }
        return rota.fulfill({ status: 404 });
    });
    await pagina.goto(baseUrl);
    const tabela = pagina.getByRole("table", { name: "Histórico de solicitações" });
    await tabela.getByText("Nenhuma solicitação enviada.").waitFor();
    for (const solicitacaoId of ids) {
        await enviar(pagina);
        await tabela.getByRole("row", { name: new RegExp(solicitacaoId) }).getByText("Pendente", { exact: true }).waitFor();
        await pagina.clock.runFor(50);
    }

    const anterior = pagina.getByRole("button", { name: "Anterior", exact: true });
    const proxima = pagina.getByRole("button", { name: "Próxima", exact: true });
    assert.deepEqual(await tabela.locator("tbody code").allTextContents(), ids.slice(1).reverse());
    assert.equal(await anterior.isDisabled(), true);
    await proxima.click();
    assert.deepEqual(await tabela.locator("tbody code").allTextContents(), [ids[0]]);
    assert.equal(await proxima.isDisabled(), true);
    await anterior.click();
    assert.equal(await tabela.locator("tbody code").count(), 10);

    await pagina.reload();
    await proxima.click();
    const maisAntiga = tabela.getByRole("row", { name: new RegExp(ids[0]) });
    await maisAntiga.getByText("Pendente", { exact: true }).waitFor();
    resultadoDisponivel = true;
    await pagina.clock.runFor(2200);
    await maisAntiga.getByText("Processado", { exact: true }).waitFor();
    await maisAntiga.getByText("Média 6,995 · Reprovado", { exact: true }).waitFor();
    resultadoDisponivel = false;
    await pagina.reload();
    await proxima.click();
    await maisAntiga.getByText("Processado", { exact: true }).waitFor();
    assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
});

test("atualiza o acompanhamento quando a consulta volta a responder", async (t) => {
    const pagina = await abrirPagina(t);
    await pagina.clock.install();
    let indisponivel = true;
    await pagina.route("**/api/solicitacoes", rota => rota.fulfill({ status: 202, json: { solicitacaoId: id } }));
    await pagina.route("**/api/resultados/*", rota => indisponivel
        ? rota.fulfill({ status: 503 })
        : rota.fulfill({ json: { solicitacaoId: id, media: 7, situacao: "Aprovado" } }));
    await pagina.goto(baseUrl);
    await enviar(pagina);
    const acompanhamento = pagina.getByRole("region", { name: "Acompanhamento" });
    await acompanhamento.getByText("Consulta indisponível", { exact: true }).waitFor();
    indisponivel = false;
    await pagina.clock.runFor(2200);
    await pagina.getByRole("table", { name: "Histórico de solicitações" }).getByText("Processado").waitFor();
    await acompanhamento.getByText("Resultado disponível", { exact: true }).waitFor();
    assert.equal(await acompanhamento.locator("output").textContent(), "7");
});
