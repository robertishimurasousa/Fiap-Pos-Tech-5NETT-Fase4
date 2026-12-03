FROM mcr.microsoft.com/dotnet/sdk:10.0 AS compilacao
WORKDIR /codigo

ARG PROJETO
COPY global.json ./
COPY src/ ./src/
RUN dotnet publish "src/${PROJETO}/${PROJETO}.csproj" --configuration Release --output /app/publicado

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app

RUN install -d -o "$APP_UID" /dados
COPY --from=compilacao /app/publicado ./
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet"]
