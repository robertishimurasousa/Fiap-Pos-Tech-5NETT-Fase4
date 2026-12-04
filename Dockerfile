FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS compilacao
WORKDIR /codigo

ARG PROJETO
ARG TARGETARCH
COPY global.json ./
COPY src/ ./src/
RUN dotnet publish "src/${PROJETO}/${PROJETO}.csproj" --arch "$TARGETARCH" \
    --configuration Release --output /app/publicado \
    && mkdir /dados

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app

COPY --from=compilacao --chown=$APP_UID /dados /dados
COPY --from=compilacao /app/publicado ./
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet"]
