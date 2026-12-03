using Contratos;
using MassTransit;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;

var builder = WebApplication.CreateBuilder(args);
var provisionarTopologia = builder.Configuration.GetValue<bool>("RabbitMq:SomenteTopologia");
builder.Services.AddHealthChecks();
builder.Services.AddOptions<RabbitMqTransportOptions>().BindConfiguration("RabbitMq");
builder.Services.AddMassTransit(mensageria =>
{
    mensageria.UsingRabbitMq((_, rabbitMq) =>
    {
        if (!provisionarTopologia)
        {
            rabbitMq.AutoStart = true;
            return;
        }

        // Provisiona a fila sem consumir enquanto o manipulador de negócio não estiver disponível.
        rabbitMq.DeployTopologyOnly = true;
        rabbitMq.ReceiveEndpoint(SolicitacaoResultadoAcademico.Fila, fila =>
        {
            fila.Durable = true;
            fila.AutoDelete = false;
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

app.MapHealthChecks("/health", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/ready", new HealthCheckOptions
{
    ResultStatusCodes = { [HealthStatus.Degraded] = StatusCodes.Status503ServiceUnavailable }
});
app.Run();
