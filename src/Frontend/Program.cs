var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHealthChecks();

var app = builder.Build();

app.UseFileServer();
app.MapHealthChecks("/health");
app.Run();
