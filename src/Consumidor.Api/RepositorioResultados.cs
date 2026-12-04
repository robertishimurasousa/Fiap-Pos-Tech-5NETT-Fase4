using Microsoft.Data.Sqlite;

namespace Consumidor.Api;

internal sealed class RepositorioResultados(IConfiguration configuracao)
{
    private readonly string _conexao = new SqliteConnectionStringBuilder
    {
        DataSource = configuracao["Resultados:Banco"] ?? Path.Combine(AppContext.BaseDirectory, "resultados.sqlite3")
    }.ToString();

    internal void Preparar()
    {
        using var conexao = new SqliteConnection(_conexao);
        conexao.Open();
        using var comando = conexao.CreateCommand();
        comando.CommandText = """
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS resultados (
                solicitacao_id TEXT NOT NULL PRIMARY KEY,
                media TEXT NOT NULL,
                situacao TEXT NOT NULL
            );
            """;
        comando.ExecuteNonQuery();
    }

    internal bool Gravar(ResultadoAcademico resultado)
    {
        using var conexao = new SqliteConnection(_conexao);
        conexao.Open();
        using var comando = conexao.CreateCommand();
        comando.CommandText = """
            INSERT INTO resultados (solicitacao_id, media, situacao)
            VALUES ($id, $media, $situacao)
            ON CONFLICT (solicitacao_id) DO NOTHING;
            """;
        comando.Parameters.AddWithValue("$id", resultado.SolicitacaoId);
        comando.Parameters.AddWithValue("$media", resultado.Media);
        comando.Parameters.AddWithValue("$situacao", resultado.Situacao);
        return comando.ExecuteNonQuery() == 1;
    }

    internal ResultadoAcademico? Consultar(Guid solicitacaoId)
    {
        using var conexao = new SqliteConnection(_conexao);
        conexao.Open();
        using var comando = conexao.CreateCommand();
        comando.CommandText = "SELECT media, situacao FROM resultados WHERE solicitacao_id = $id;";
        comando.Parameters.AddWithValue("$id", solicitacaoId);
        using var leitor = comando.ExecuteReader();
        return leitor.Read() ? new ResultadoAcademico(solicitacaoId, leitor.GetDecimal(0), leitor.GetString(1)) : null;
    }
}
