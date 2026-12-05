using System.Text.Json;

namespace Frontend;

// O frontend roteia o envio ao produtor e a consulta do mesmo ID ao consumidor.
internal static class ApisResultados
{
    // Encaminha as notas ao produtor, que define a validação e o contrato de aceite.
    internal static Task<IResult> EnviarAsync(JsonElement notas, IHttpClientFactory apis, CancellationToken cancelamento)
    {
        var requisicao = new HttpRequestMessage(HttpMethod.Post, "/solicitacoes")
        {
            Content = JsonContent.Create(notas)
        };
        return RepassarAsync(apis, "produtor", requisicao, cancelamento);
    }

    // Consulta o resultado registrado pelo consumidor com o UUID recebido no envio.
    internal static Task<IResult> ConsultarAsync(Guid solicitacaoId, IHttpClientFactory apis, CancellationToken cancelamento)
    {
        var requisicao = new HttpRequestMessage(HttpMethod.Get, $"/resultados/{solicitacaoId}");
        return RepassarAsync(apis, "consumidor", requisicao, cancelamento);
    }

    // Centraliza a chamada HTTP e a tradução de falhas de transporte para as duas rotas.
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
                // Repassa o JSON sem reserializar, preservando a precisão decimal e o status da API.
                var corpo = await resposta.Content.ReadAsStringAsync(cancelamento);
                return Results.Content(corpo, resposta.Content.Headers.ContentType?.ToString(),
                    statusCode: (int)resposta.StatusCode);
            }
            // Um problema de conexão vira 503. Uma requisição cancelada pelo cliente segue o cancelamento.
            catch (Exception erro) when (!cancelamento.IsCancellationRequested &&
                erro is HttpRequestException or OperationCanceledException)
            {
                return Results.Problem(title: "Serviço indisponível", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        }
    }
}
