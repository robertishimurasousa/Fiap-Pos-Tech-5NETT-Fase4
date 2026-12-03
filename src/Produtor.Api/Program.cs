using MassTransit;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Produtor.Api;

var builder = WebApplication.CreateBuilder(args);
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

app.MapHealthChecks("/health", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/ready", new HealthCheckOptions
{
    ResultStatusCodes = { [HealthStatus.Degraded] = StatusCodes.Status503ServiceUnavailable }
});
app.MapPost("/solicitacoes", Solicitacoes.CriarAsync);
app.Run();
