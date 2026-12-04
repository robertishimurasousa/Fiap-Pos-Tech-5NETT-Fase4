using Consumidor.Api;
using Contratos;
using MassTransit;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.OpenApi;
using Scalar.AspNetCore;

const string tituloApi = "FIAP Fase 4 — API Consumidora";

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
            if (contexto.JsonTypeInfo.Type == typeof(decimal))
            {
                esquema.Type = JsonSchemaType.Number;
                esquema.Pattern = null;
            }
            return Task.CompletedTask;
        });
    });
}
var provisionarTopologia = builder.Configuration.GetValue<bool>("RabbitMq:SomenteTopologia");
builder.Services.AddHealthChecks();
builder.Services.AddSingleton<RepositorioResultados>();
builder.Services.AddOptions<RabbitMqTransportOptions>().BindConfiguration("RabbitMq");
builder.Services.AddMassTransit(mensageria =>
{
    mensageria.AddConsumer<ConsumidorResultadoAcademico>();
    mensageria.UsingRabbitMq((contexto, rabbitMq) =>
    {
        rabbitMq.DeployTopologyOnly = provisionarTopologia;
        rabbitMq.ReceiveEndpoint(SolicitacaoResultadoAcademico.Fila, fila =>
        {
            fila.Durable = true;
            fila.AutoDelete = false;
            fila.ConfigureConsumeTopology = false;
            if (!provisionarTopologia)
            {
                fila.ConfigureConsumer<ConsumidorResultadoAcademico>(contexto);
            }
        });
    });
});

var app = builder.Build();

if (provisionarTopologia)
{
    await using var host = app;
    using var limite = new CancellationTokenSource(TimeSpan.FromSeconds(30));
    await host.Services.GetRequiredService<IBusControl>().DeployAsync(limite.Token);
    return;
}

app.Services.GetRequiredService<RepositorioResultados>().Preparar();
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
app.MapGet("/resultados/{solicitacaoId:guid}", (Guid solicitacaoId, RepositorioResultados repositorio) =>
    repositorio.Consultar(solicitacaoId) is { } resultado ? Results.Ok(resultado) : Results.NotFound())
    .WithName("ConsultarResultado")
    .WithTags("Resultados")
    .WithSummary("Consulta um resultado acadêmico")
    .WithDescription("Use o solicitacaoId retornado pela API produtora. Enquanto o resultado ainda não estiver disponível, a API retorna 404.")
    .Produces<ResultadoAcademico>()
    .Produces(StatusCodes.Status404NotFound);
app.Run();
