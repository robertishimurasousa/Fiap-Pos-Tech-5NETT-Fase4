using System.Text.Json;
using System.Text.Json.Serialization;

namespace Contratos;

public sealed record SolicitacaoResultadoAcademico(
    Guid SolicitacaoId,
    [property: JsonConverter(typeof(NotaJsonConverter))] decimal Nota1,
    [property: JsonConverter(typeof(NotaJsonConverter))] decimal Nota2)
{
    public const string Fila = "processar-resultados";
}

// O contrato exige números JSON. O conversor padrão do MassTransit escreve decimais como texto.
internal sealed class NotaJsonConverter : JsonConverter<decimal>
{
    public override decimal Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.Number && reader.TryGetDecimal(out var valor))
        {
            return valor;
        }
        throw new JsonException("A nota deve ser um número decimal em JSON.");
    }

    public override void Write(Utf8JsonWriter writer, decimal value, JsonSerializerOptions options)
    {
        writer.WriteNumberValue(value);
    }
}
