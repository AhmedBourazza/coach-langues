# Image unique : l'API ASP.NET Core sert aussi le site Angular (wwwroot).

# 1) Site Angular
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npx ng build --configuration production

# 2) API
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY api/CoachLangues.Api.csproj api/
RUN dotnet restore api/CoachLangues.Api.csproj -r linux-x64 -p:PublishReadyToRun=true
COPY api/ api/
# ReadyToRun : le code est compilé d'avance (moins de compilation à la volée au démarrage). Sur 0,1 processeur
# (offre gratuite, instance mise en veille après 15 min), réveil mesuré à ~15 s au lieu de ~25 s (perf/README.md).
RUN dotnet publish api/CoachLangues.Api.csproj -c Release -r linux-x64 --self-contained false -p:PublishReadyToRun=true -o /app --no-restore

# 3) Exécution
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /app ./
COPY --from=web /web/dist/web/browser ./wwwroot
ENV ASPNETCORE_ENVIRONMENT=Production \
    ASPNETCORE_HTTP_PORTS=10000 \
    DOTNET_gcServer=0
EXPOSE 10000
USER $APP_UID
ENTRYPOINT ["dotnet", "CoachLangues.Api.dll"]
