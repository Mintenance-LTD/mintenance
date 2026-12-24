# Synthetic PostgreSQL 17 drill. No database URL, production data or existing cluster required.
# Run with pwsh -File scripts/ci/rehearse-release-restore.ps1 -PgBin <PostgreSQL bin directory>
param([Parameter(Mandatory)][string]$PgBin)
$ErrorActionPreference = 'Stop'
$PgBin = (Resolve-Path $PgBin).Path
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$drill = Join-Path ([IO.Path]::GetTempPath()) ("mint-drill-" + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $drill
$initial = @{}
foreach ($item in Get-ChildItem Env: | Where-Object Name -Like 'PG*') {
    $initial[$item.Name] = $item.Value
    [Environment]::SetEnvironmentVariable($item.Name, $null, 'Process')
}
function Invoke-DrillTool([string]$Name, [string[]]$Options) {
    $result = & (Join-Path $PgBin $Name) @Options
    if ($LASTEXITCODE) { throw "$Name failed, see $drill" }
    return $result
}
function Invoke-DrillQuery([string]$Query) {
    Invoke-DrillTool psql @('-X','-Atq','-v','ON_ERROR_STOP=1','-c',$Query)
}
function Get-DrillDigest {
    Invoke-DrillQuery @'
SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(p ORDER BY id) FROM public.profiles p),
  (SELECT jsonb_agg(j ORDER BY id) FROM public.jobs j),
  (SELECT jsonb_agg(m ORDER BY id) FROM public.messages m),
  (SELECT jsonb_agg(s ORDER BY id) FROM auth.sessions s),
  (SELECT jsonb_agg(b ORDER BY id) FROM storage.buckets b),
  (SELECT jsonb_agg(p ORDER BY job_id) FROM public.drill_receipts p),
  (SELECT jsonb_agg(p ORDER BY policyname) FROM pg_policies p WHERE schemaname = 'public'),
  public.release_security_status()
)::text);
'@
}
Push-Location $root
try {
    $env:PGUSER = 'drill_owner'
    $env:PGDATABASE = 'postgres'
    $env:PGHOST = '127.0.0.1'
    $env:PGCONNECT_TIMEOUT = '5'
    $env:PGPASSWORD = [guid]::NewGuid().ToString('N')
    $matrix = (Get-Content "$PSScriptRoot/release-security-role-matrix.psql" -Raw).Replace('\ir ../../supabase/','\i supabase/')
    if ($matrix -notmatch 'ROLLBACK;\s*$') { throw 'Unexpected fixture termination' }
    $commit = $matrix -replace 'ROLLBACK;\s*$', 'COMMIT;'
    Set-Content "$drill/commit.psql" $commit -Encoding utf8
    $watch = [Diagnostics.Stopwatch]::new()
    foreach ($phase in 'source','restore') {
        if ($phase -eq 'restore') { $watch.Start() }
        $cluster = Join-Path $drill $phase
        $pwfile = Join-Path $drill 'init-password'
        try {
            Set-Content $pwfile $env:PGPASSWORD -Encoding ascii
            $null = Invoke-DrillTool initdb @('-D',$cluster,'-U',$env:PGUSER,'-A','scram-sha-256',"--pwfile=$pwfile",'--locale=C','-E','UTF8')
        } finally { if (Test-Path -LiteralPath $pwfile) { Remove-Item -LiteralPath $pwfile } }
        $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
        $socket.Start()
        $env:PGPORT = $socket.LocalEndpoint.Port
        $socket.Stop()
        # Do not capture the server process's inherited stdout pipe on Windows.
        & (Join-Path $PgBin 'pg_ctl') -D $cluster -l "$cluster.log" -o "-h 127.0.0.1 -p $env:PGPORT" -w start
        if ($LASTEXITCODE) { throw "Startup failed, see $cluster.log" }
        try {
            if ($phase -eq 'source') {
                $null = Invoke-DrillTool psql @('-X','-w','-f',"$PSScriptRoot/release-security-role-matrix.psql")
                if ((Invoke-DrillQuery "select to_regclass('public.jobs') is null and to_regclass('public.messages') is null and to_regrole('authenticated') is null") -ne 't') { throw 'Rollback incomplete' }
                Write-Output 'Role matrix passed. Rollback removed fixture objects and grants.'
                $null = Invoke-DrillTool psql @('-X','-w','-f',"$drill/commit.psql")
                # Model a private object separately from its database record.
                # pg_dump does not back up the bytes in an object store.
                $null = New-Item -ItemType Directory -Path "$drill/source-files"
                Set-Content -LiteralPath "$drill/source-files/job-2.txt" -Value 'Synthetic job 2 receipt. Funded 20000p. Fee 2400p. Contractor 17600p.' -Encoding utf8
                $objectHash = (Get-FileHash -LiteralPath "$drill/source-files/job-2.txt").Hash
                Compress-Archive -LiteralPath "$drill/source-files/job-2.txt" -DestinationPath "$drill/private.zip"
                $null = Invoke-DrillQuery @"
CREATE TABLE public.drill_receipts (job_id integer PRIMARY KEY, bucket text REFERENCES storage.buckets(id),
  object_hash text, funded integer, fee integer, contractor integer);
ALTER TABLE public.drill_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.drill_receipts FROM PUBLIC, anon, authenticated;
INSERT INTO public.drill_receipts VALUES(2,'job-attachments','$objectHash',20000,2400,17600);
"@
                $before = Get-DrillDigest
                $null = Invoke-DrillTool pg_dump @('-Fc','-f',"$drill/data.dump",'postgres')
                $hash = (Get-FileHash "$drill/data.dump").Hash
            } else {
                if ((Get-FileHash "$drill/data.dump").Hash -ne $hash) { throw 'Archive changed' }
                $null = Invoke-DrillQuery 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;'
                $null = Invoke-DrillTool pg_restore @('-e','--single-transaction','-d','postgres',"$drill/data.dump")
                if (!$before -or (Get-DrillDigest) -ne $before) { throw 'Digest mismatch' }
                Expand-Archive -LiteralPath "$drill/private.zip" -DestinationPath "$drill/restored-files"
                $restoredHash = (Get-FileHash -LiteralPath "$drill/restored-files/job-2.txt").Hash
                $reconciled = Invoke-DrillQuery @"
SELECT count(*)=1 FROM public.drill_receipts r
JOIN storage.buckets b ON b.id=r.bucket JOIN public.jobs j ON j.id=r.job_id
WHERE b.public=false AND r.object_hash='$restoredHash'
AND r.funded=j.budget*100 AND r.funded=r.fee+r.contractor
AND NOT has_table_privilege('anon','public.drill_receipts','SELECT')
AND NOT has_table_privilege('authenticated','public.drill_receipts','SELECT');
"@
                if ($reconciled -ne 't') { throw 'Restored private receipt or ledger mismatch' }
                $check = Invoke-DrillQuery @'
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004","aal":"aal1"}';
SELECT count(*) = 0 AND NOT has_column_privilege('public.messages','content','INSERT')
  AND NOT has_column_privilege('public.jobs','budget','UPDATE') FROM public.jobs;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000005","aal":"aal2"}';
SELECT count(*) = 2 FROM public.jobs;
ROLLBACK;
'@
                if (($check -join ',') -ne 't,t') { throw 'Restored role assertions failed' }
                $watch.Stop()
                Write-Output "Separate cluster restore verified in $($watch.ElapsedMilliseconds) ms including bootstrap. Synthetic database, private file and ledger only."
            }
        } finally { $null = Invoke-DrillTool pg_ctl @('-D',$cluster,'-m','fast','-w','stop') }
    }
    Write-Output "Synthetic evidence directory $drill"
} finally {
    Pop-Location
    foreach ($name in 'PGUSER','PGDATABASE','PGHOST','PGPORT','PGCONNECT_TIMEOUT','PGPASSWORD') {
        [Environment]::SetEnvironmentVariable($name,$null,'Process')
    }
    foreach ($entry in $initial.GetEnumerator()) { [Environment]::SetEnvironmentVariable($entry.Key,$entry.Value,'Process') }
}
