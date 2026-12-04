using MassTransit;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.OpenApi;
using Scalar.AspNetCore;
using Produtor.Api;

const string tituloApi = "FIAP Fase 4 — API Produtora";

var builder = WebApplication.CreateBuilder(args);
var documentacaoHabilitada = builder.Configuration.GetValue("Documentacao:Habilitada", builder.Environment.IsDevelopment());
if (documentacaoHabilitada)
{
    builder.Services.AddOpenApi(opcoes =>
    {
        opcoes.AddDocumentTransformer((documento, _, _) =>
        {
            documento.Info.Title = tituloApi;
            return Task.CompletedTask;
        });
        opcoes.AddSchemaTransformer((esquema, contexto, _) =>
        {
            if (contexto.JsonTypeInfo.Type == typeof(decimal?))
            {
                esquema.Type = JsonSchemaType.Number;
                esquema.Pattern = null;
            }
            return Task.CompletedTask;
        });
    });
}
builder.Services.AddHealthChecks();
builder.Services.AddOptions<RabbitMqTransportOptions>().BindConfiguration("RabbitMq");
builder.Services.AddOptions<OpcoesEnvio>()
    .BindConfiguration("Mensageria")
    .Validate(opcoes => opcoes.PrazoEnvioSegundos is >= 1 and <= 30,
        "Mensageria:PrazoEnvioSegundos deve estar entre 1 e 30.")
    .ValidateOnStart();
builder.Services.AddMassTransit(mensageria =>
{
    mensageria.UsingRabbitMq((_, rabbitMq) => rabbitMq.AutoStart = true);
});

var app = builder.Build();

if (documentacaoHabilitada)
{
    app.MapOpenApi();
    app.MapScalarApiReference(opcoes => opcoes.WithTitle(tituloApi).DisableAgent());
}

app.MapHealthChecks("/health", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/ready", new HealthCheckOptions
{
    ResultStatusCodes = { [HealthStatus.Degraded] = StatusCodes.Status503ServiceUnavailable }
});
app.MapPost("/solicitacoes", Solicitacoes.CriarAsync)
    .WithName("CriarSolicitacao")
    .WithTags("Solicitações")
    .WithSummary("Solicita o cálculo do resultado acadêmico")
    .WithDescription("Aceita duas notas entre 0 e 10. Quando o RabbitMQ confirma o envio, retorna o ID para consulta na API consumidora.")
    .Produces<SolicitacaoAceita>(StatusCodes.Status202Accepted)
    .ProducesValidationProblem()
    .ProducesProblem(StatusCodes.Status503ServiceUnavailable);
app.Run();
