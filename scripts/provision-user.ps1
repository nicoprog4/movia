param(
  [Parameter(Mandatory = $true, Position = 0)]
  [ValidateSet('bootstrap', 'admin-existing', 'member', 'reset-password')]
  [string]$Action,

  [Parameter(Position = 1, ValueFromRemainingArguments = $true)]
  [string[]]$CommandArguments
)

$projectRoot = Split-Path -Parent $PSScriptRoot
$environmentFile = Join-Path $projectRoot '.env.local'
if (-not (Test-Path $environmentFile)) {
  throw 'No encuentro .env.local en la raíz del proyecto.'
}

$settings = @{}
Get-Content $environmentFile | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
    $settings[$matches[1]] = $matches[2].Trim().Trim('"').Trim("'")
  }
}

if (-not $settings['VITE_SUPABASE_URL']) {
  throw 'Falta VITE_SUPABASE_URL en .env.local.'
}

$environmentNames = @(
  'SUPABASE_URL',
  'CLINIC_ID',
  'SUPABASE_SECRET_KEY',
  'INITIAL_USER_PASSWORD'
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
  $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

$env:SUPABASE_URL = $settings['VITE_SUPABASE_URL']
$env:CLINIC_ID = $settings['VITE_CLINIC_ID']
$secret = Read-Host 'Clave secreta de Supabase recien rotada' -AsSecureString
$password = Read-Host 'Contrasena temporal (minimo 8 caracteres)' -AsSecureString
$secretPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
$passwordPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
$exitCode = 0

try {
  $env:SUPABASE_SECRET_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPtr)
  $env:INITIAL_USER_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPtr)
  & node (Join-Path $PSScriptRoot 'provision-user.mjs') $Action @CommandArguments
  $exitCode = $LASTEXITCODE
} finally {
  foreach ($name in $environmentNames) {
    if ($null -eq $previousEnvironment[$name]) {
      Remove-Item "Env:\$name" -ErrorAction SilentlyContinue
    } else {
      [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process')
    }
  }
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPtr)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPtr)
}

if ($exitCode -ne 0) {
  exit $exitCode
}
