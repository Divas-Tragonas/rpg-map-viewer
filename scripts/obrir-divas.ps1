# Obre l'app de Divas en local (http://localhost:3001), després de comprovar
# que la carpeta té l'última versió de GitHub (branca master).
# No descarta ni amaga mai canvis locals: si n'hi ha que impedeixen actualitzar,
# ho diu i obre l'app igualment amb la versió que hi ha.
# S'engega amb "Obrir Divas.bat" (doble clic) a l'arrel del repositori.

$ErrorActionPreference = 'Continue'
$port = 3001
$url = "http://localhost:$port"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repo

function Write-Ok($t)   { Write-Host "  [OK] $t" -ForegroundColor Green }
function Write-Avis($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Write-Pas($t)  { Write-Host ""; Write-Host "$t" -ForegroundColor Cyan }

function Test-Port {
    try {
        $c = New-Object Net.Sockets.TcpClient
        $iar = $c.BeginConnect('127.0.0.1', $port, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne(500) -and $c.Connected
        $c.Close()
        return $ok
    } catch { return $false }
}

Write-Host "=== Divas: obrir l'app en local ===" -ForegroundColor Magenta
$avisos = @()

# 1. Comprovar la versió de GitHub
Write-Pas "1. Comprovant si hi ha una versió nova a GitHub..."
$abans = (git rev-parse HEAD 2>$null)
$branca = (git rev-parse --abbrev-ref HEAD 2>$null)
if ($branca -ne 'master') {
    Write-Avis "Ara estàs a la branca '$branca', no a 'master'. No toco res: obro l'app tal com està."
    $avisos += "No s'ha actualitzat: la carpeta no és a la branca master."
} else {
    git fetch origin master --quiet 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Avis "No he pogut connectar amb GitHub (internet o permisos). Obro la versió que ja tens."
        $avisos += "No s'ha pogut comprovar GitHub."
    } else {
        $darrere = [int](git rev-list --count HEAD..origin/master)
        $davant  = [int](git rev-list --count origin/master..HEAD)
        if ($darrere -eq 0) {
            Write-Ok "Ja tens l'última versió."
            if ($davant -gt 0) { Write-Avis "Tens $davant canvi(s) guardats aquí que encara no s'han pujat a GitHub." }
        } else {
            Write-Host "  Hi ha $darrere canvi(s) nous a GitHub. Actualitzant..."
            $sortida = git merge --ff-only origin/master 2>&1
            if ($LASTEXITCODE -eq 0) {
                Write-Ok "Actualitzat a l'última versió."
            } else {
                Write-Avis "NO s'ha pogut actualitzar. No he tocat cap fitxer teu."
                if ($davant -gt 0) {
                    Write-Avis "Motiu: aquesta carpeta té $davant canvi(s) propis que no són a GitHub."
                } else {
                    Write-Avis "Motiu: hi ha fitxers modificats aquí que la versió nova també canvia:"
                    $sortida | Where-Object { "$_" -match '^\s+\S' } | ForEach-Object { Write-Host "       $_" -ForegroundColor Yellow }
                }
                Write-Avis "Obro l'app amb la versió que tens ara. Demana a Claude que ho arregli."
                $avisos += "La versió de GitHub NO s'ha pogut baixar (canvis locals)."
            }
        }
    }
}

# 2. Instal·lar dependències si cal
$despres = (git rev-parse HEAD 2>$null)
$canviaPaquets = $false
if ($abans -and $despres -and $abans -ne $despres) {
    $fitxers = git diff --name-only $abans $despres
    if ($fitxers -match '^package(-lock)?\.json$') { $canviaPaquets = $true }
}
if (-not (Test-Path 'node_modules') -or $canviaPaquets) {
    Write-Pas "2. Instal·lant les llibreries (pot trigar uns minuts)..."
    npm install
    if ($LASTEXITCODE -ne 0) { Write-Avis "npm install ha fallat; provo d'obrir l'app igualment." }
} else {
    Write-Pas "2. Llibreries"
    Write-Ok "Ja estan instal·lades."
}

# 3. Engegar l'app (si no ho està ja) i obrir el navegador
Write-Pas "3. Engegant l'app..."
$reiniciar = ($abans -ne $despres)
if (Test-Port) {
    if ($reiniciar) {
        Write-Avis "L'app ja estava oberta amb la versió d'abans. Tanca la finestra negra 'Divas - servidor' i torna a fer doble clic per veure la nova."
    } else {
        Write-Ok "L'app ja estava engegada."
    }
} else {
    # No es fa servir 'npm run dev': el "&" de la carpeta (d&d) trenca els llançadors de
    # node_modules\.bin a cmd. Es crida Next directament amb node i una ruta relativa.
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/k title Divas - servidor & node node_modules\next\dist\bin\next dev -p 3001' -WorkingDirectory $repo
    Write-Host "  Esperant que l'app estigui a punt" -NoNewline
    $t = 0
    while (-not (Test-Port) -and $t -lt 120) { Start-Sleep -Seconds 1; $t++; Write-Host "." -NoNewline }
    Write-Host ""
    if (Test-Port) { Write-Ok "App engegada." } else { Write-Avis "L'app triga a engegar. Mira la finestra 'Divas - servidor' per si hi ha errors." }
}

Start-Process $url
Write-Host ""
Write-Ok "Obert: $url"
if ($avisos.Count -gt 0) {
    Write-Host ""
    Write-Host "ATENCIÓ:" -ForegroundColor Yellow
    $avisos | ForEach-Object { Write-Host " - $_" -ForegroundColor Yellow }
    Write-Host ""
    Read-Host "Prem Enter per tancar aquesta finestra"
} else {
    Start-Sleep -Seconds 3
}
