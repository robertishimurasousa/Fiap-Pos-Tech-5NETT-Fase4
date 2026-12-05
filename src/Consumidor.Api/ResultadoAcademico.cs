namespace Consumidor.Api;

// Resultado gravado pelo consumidor e devolvido pela API usando o ID da mensagem.
internal sealed record ResultadoAcademico(Guid SolicitacaoId, decimal Media, string Situacao)
{
    internal static ResultadoAcademico Calcular(Guid solicitacaoId, decimal nota1, decimal nota2)
    {
        // A classificação usa a média decimal antes de qualquer arredondamento de exibição.
        var media = (nota1 + nota2) / 2m;
        var situacao = media >= 7m ? "Aprovado" : "Reprovado";
        return new ResultadoAcademico(solicitacaoId, media, situacao);
    }
}
