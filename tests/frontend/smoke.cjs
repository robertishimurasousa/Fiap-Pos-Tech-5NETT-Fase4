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
    await pagina.getByText(solicitacaoId, { exact: true }).waitFor();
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
    await pagina.getByText(id, { exact: true }).waitFor();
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
    await pagina.getByText(id, { exact: true }).waitFor();

    resposta = 200;
    await pagina.getByRole("button", { name: "Consultar novamente" }).click();
    await pagina.getByText("Aprovado", { exact: true }).waitFor();
    assert.ok(idsConsultados.length >= 3);
    assert.ok(idsConsultados.every(consultado => consultado === id));
});
