using Frontend;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHealthChecks();
builder.Services.AddHttpClient("produtor", cliente =>
{
    cliente.BaseAddress = new Uri(builder.Configuration["Apis:Produtor"] ?? "http://127.0.0.1:5081");
    cliente.Timeout = TimeSpan.FromSeconds(35);
});
builder.Services.AddHttpClient("consumidor", cliente =>
{
    cliente.BaseAddress = new Uri(builder.Configuration["Apis:Consumidor"] ?? "http://127.0.0.1:5082");
    cliente.Timeout = TimeSpan.FromSeconds(5);
});

var app = builder.Build();

app.UseFileServer(new FileServerOptions
{
    StaticFileOptions =
    {
        OnPrepareResponse = arquivo => arquivo.Context.Response.Headers.CacheControl = "no-cache"
    }
});
app.MapHealthChecks("/health");
app.MapPost("/api/solicitacoes", ApisResultados.EnviarAsync);
app.MapGet("/api/resultados/{solicitacaoId:guid}", ApisResultados.ConsultarAsync);
app.Run();
