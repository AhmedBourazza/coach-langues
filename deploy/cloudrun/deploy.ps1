# Déploie Réplique : image Docker -> Artifact Registry -> Cloud Run (europe-west1), puis Firebase Hosting (replique.web.app).
# Usage : .\deploy\cloudrun\deploy.ps1 -Secrets C:\chemin\vers\secrets.yaml
# secrets.yaml (hors du dépôt) : ConnectionStrings__Default, Jwt__Key, Gemini__ApiKey, Speech__WhisperApiKey,
# GoogleTts__ApiKey, Brevo__ApiKey, Email__From, Legal__ContactEmail.
param(
    [Parameter(Mandatory)] [string] $Secrets,
    [string] $Project = "replique-516707",
    [string] $Region = "europe-west1"
)
$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot\..\.."
$image = "$Region-docker.pkg.dev/$Project/replique/app:latest"

docker build --pull -t $image $root  # --pull : dernière image .NET (correctifs de sécurité)
docker push $image

# Réglages publics + secrets en un seul fichier temporaire, effacé ensuite.
$vars = New-TemporaryFile
try {
    $lines = (Get-Content "$PSScriptRoot\settings.yaml" -Encoding utf8) + "" + (Get-Content $Secrets -Encoding utf8)
    [IO.File]::WriteAllLines($vars, $lines, (New-Object Text.UTF8Encoding $false)) # sans BOM, pour gcloud
    gcloud run deploy replique --project=$Project --image=$image --region=$Region --port=10000 `
        --allow-unauthenticated --memory=512Mi --cpu=1 --min-instances=0 --max-instances=2 `
        --timeout=3600 --session-affinity --env-vars-file=$vars --quiet
} finally { Remove-Item $vars }

Push-Location $PSScriptRoot
try { firebase deploy --only hosting --project $Project --non-interactive } finally { Pop-Location }
