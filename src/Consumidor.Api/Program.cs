using Consumidor.Api;
using Contratos;
using MassTransit;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;

var builder = WebApplication.CreateBuilder(args);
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
app.MapHealthChecks("/health", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/ready", new HealthCheckOptions
{
    ResultStatusCodes = { [HealthStatus.Degraded] = StatusCodes.Status503ServiceUnavailable }
});
app.MapGet("/resultados/{solicitacaoId:guid}", (Guid solicitacaoId, RepositorioResultados repositorio) =>
    repositorio.Consultar(solicitacaoId) is { } resultado ? Results.Ok(resultado) : Results.NotFound());
app.Run();
