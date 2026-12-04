using System.ComponentModel;
using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Contratos;
using MassTransit;
using Microsoft.Extensions.Options;
using RabbitMQ.Client.Exceptions;

namespace Produtor.Api;

internal static class Solicitacoes
{
    private static readonly Uri Destino = new($"queue:{SolicitacaoResultadoAcademico.Fila}");

    internal static async Task<IResult> CriarAsync(
        RequisicaoSolicitacao entrada,
        ISendEndpointProvider mensageria,
        IOptions<OpcoesEnvio> opcoes,
        ILoggerFactory loggerFactory,
        CancellationToken cancelamento)
    {
        if (entrada is not { Nota1: >= 0 and <= 10, Nota2: >= 0 and <= 10 })
        {
            return ValidarNotas(entrada);
        }

        var mensagem = new SolicitacaoResultadoAcademico(Guid.NewGuid(), entrada.Nota1.Value, entrada.Nota2.Value);
        var logger = loggerFactory.CreateLogger(typeof(Solicitacoes));
        using var prazo = CancellationTokenSource.CreateLinkedTokenSource(cancelamento);
        prazo.CancelAfter(TimeSpan.FromSeconds(opcoes.Value.PrazoEnvioSegundos));

        try
        {
            var fila = await mensageria.GetSendEndpoint(Destino).WaitAsync(prazo.Token);
            await fila.Send(mensagem, contexto =>
            {
                contexto.CorrelationId = mensagem.SolicitacaoId;
                contexto.GetPayload<RabbitMqSendContext>().Mandatory = true;
            }, prazo.Token);
        }
        catch (Exception erro) when (!cancelamento.IsCancellationRequested &&
            (erro is MassTransitException or RabbitMQClientException or TimeoutException ||
             erro is OperationCanceledException && prazo.IsCancellationRequested))
        {
            logger.LogWarning("Envio da solicitação {SolicitacaoId} sem confirmação do RabbitMQ ({TipoErro}).",
                mensagem.SolicitacaoId, erro.GetType().Name);
            return Results.Problem(
                title: "Envio da solicitação sem confirmação",
                detail: "O RabbitMQ está indisponível ou não confirmou o envio dentro do prazo.",
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }

        logger.LogInformation("Solicitação {SolicitacaoId} confirmada pelo RabbitMQ.", mensagem.SolicitacaoId);
        return Results.Accepted(value: new SolicitacaoAceita(mensagem.SolicitacaoId));
    }

    private static IResult ValidarNotas(RequisicaoSolicitacao entrada)
    {
        var erros = new Dictionary<string, string[]>();
        if (entrada.Nota1 is not (>= 0 and <= 10))
        {
            erros["nota1"] = ["Informe uma nota numérica entre 0 e 10."];
        }
        if (entrada.Nota2 is not (>= 0 and <= 10))
        {
            erros["nota2"] = ["Informe uma nota numérica entre 0 e 10."];
        }
        return Results.ValidationProblem(erros);
    }
}

[JsonNumberHandling(JsonNumberHandling.Strict)]
internal sealed record RequisicaoSolicitacao(
    [property: Required, Range(0, 10), Description("Primeira nota do aluno.")] decimal? Nota1,
    [property: Required, Range(0, 10), Description("Segunda nota do aluno.")] decimal? Nota2);

internal sealed record SolicitacaoAceita(Guid SolicitacaoId);

internal sealed class OpcoesEnvio
{
    public int PrazoEnvioSegundos { get; init; } = 5;
}
