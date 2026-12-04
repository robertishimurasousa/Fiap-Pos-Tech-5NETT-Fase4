namespace Consumidor.Api;

internal sealed record ResultadoAcademico(Guid SolicitacaoId, decimal Media, string Situacao)
{
    internal static ResultadoAcademico Calcular(Guid solicitacaoId, decimal nota1, decimal nota2)
    {
        var media = (nota1 + nota2) / 2m;
        var situacao = media >= 7m ? "Aprovado" : "Reprovado";
        return new ResultadoAcademico(solicitacaoId, media, situacao);
    }
}
