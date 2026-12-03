using System.Text.Json;

namespace Frontend;

internal static class ApisResultados
{
    internal static Task<IResult> EnviarAsync(JsonElement notas, IHttpClientFactory apis, CancellationToken cancelamento)
    {
        var requisicao = new HttpRequestMessage(HttpMethod.Post, "/solicitacoes")
        {
            Content = JsonContent.Create(notas)
        };
        return RepassarAsync(apis, "produtor", requisicao, cancelamento);
    }

    internal static Task<IResult> ConsultarAsync(Guid solicitacaoId, IHttpClientFactory apis, CancellationToken cancelamento)
    {
        var requisicao = new HttpRequestMessage(HttpMethod.Get, $"/resultados/{solicitacaoId}");
        return RepassarAsync(apis, "consumidor", requisicao, cancelamento);
    }

    private static async Task<IResult> RepassarAsync(
        IHttpClientFactory apis,
        string destino,
        HttpRequestMessage requisicao,
        CancellationToken cancelamento)
    {
        using (requisicao)
        using (var cliente = apis.CreateClient(destino))
        {
            try
            {
                using var resposta = await cliente.SendAsync(requisicao, cancelamento);
                var corpo = await resposta.Content.ReadAsStringAsync(cancelamento);
                return Results.Content(corpo, resposta.Content.Headers.ContentType?.ToString(),
                    statusCode: (int)resposta.StatusCode);
            }
            catch (Exception erro) when (!cancelamento.IsCancellationRequested &&
                erro is HttpRequestException or OperationCanceledException)
            {
                return Results.Problem(title: "Serviço indisponível", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        }
    }
}
