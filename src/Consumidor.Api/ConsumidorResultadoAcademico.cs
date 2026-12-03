using Contratos;
using MassTransit;

namespace Consumidor.Api;

internal sealed class ConsumidorResultadoAcademico(
    RepositorioResultados repositorio,
    ILogger<ConsumidorResultadoAcademico> logger) : IConsumer<SolicitacaoResultadoAcademico>
{
    public Task Consume(ConsumeContext<SolicitacaoResultadoAcademico> contexto)
    {
        contexto.CancellationToken.ThrowIfCancellationRequested();
        var mensagem = contexto.Message;
        var resultado = ResultadoAcademico.Calcular(mensagem.SolicitacaoId, mensagem.Nota1, mensagem.Nota2);

        if (repositorio.Gravar(resultado))
        {
            logger.LogInformation("Resultado da solicitação {SolicitacaoId} gravado.", mensagem.SolicitacaoId);
        }
        else
        {
            logger.LogInformation("Resultado da solicitação {SolicitacaoId} já existia.", mensagem.SolicitacaoId);
        }
        return Task.CompletedTask;
    }
}
