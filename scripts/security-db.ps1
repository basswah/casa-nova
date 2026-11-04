param([string]$SqlFile, [switch]$ReadOnly, [switch]$Status, [switch]$DisableSignup)
$ErrorActionPreference = 'Stop'
# Read only the existing Supabase CLI credential; never print or persist it.
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class SupabaseCredential {
  [StructLayout(LayoutKind.Sequential)] public struct Credential {
    public uint Flags; public uint Type; public IntPtr TargetName; public IntPtr Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob;
    public uint Persist; public uint AttributeCount; public IntPtr Attributes;
    public IntPtr TargetAlias; public IntPtr UserName;
  }
  [DllImport("advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool Read(string target, uint type, uint flags, out IntPtr credential);
  [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr credential);
}
'@
$pointer = [IntPtr]::Zero
if (-not [SupabaseCredential]::Read('Supabase CLI:supabase', 1, 0, [ref]$pointer)) {
  throw 'Supabase CLI credential unavailable. Run supabase login.'
}
try {
  $credential = [Runtime.InteropServices.Marshal]::PtrToStructure($pointer, [type][SupabaseCredential+Credential])
  $bytes = New-Object byte[] $credential.CredentialBlobSize
  [Runtime.InteropServices.Marshal]::Copy($credential.CredentialBlob, $bytes, 0, $bytes.Length)
  $token = [Text.Encoding]::UTF8.GetString($bytes)
  if ($token.StartsWith('go-keyring-base64:')) {
    $token = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($token.Substring(18)))
  }
  if ($DisableSignup) {
    $authConfig = Invoke-RestMethod -Method Patch -Uri 'https://api.supabase.com/v1/projects/zhdvyvazcatflllvvwno/config/auth' -Headers @{ Authorization = "Bearer $token" } -ContentType 'application/json' -Body '{"disable_signup":true}' -TimeoutSec 30
    $authConfig | Select-Object disable_signup | ConvertTo-Json
    return
  }
  if ($Status) {
    $authConfig = Invoke-RestMethod -Method Get -Uri 'https://api.supabase.com/v1/projects/zhdvyvazcatflllvvwno/config/auth' -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 30
    $authConfig | Select-Object site_url,uri_allow_list,disable_signup,external_anonymous_users_enabled | ConvertTo-Json
    return
  }
  if (-not $SqlFile) { throw 'SqlFile is required for SQL operations.' }
  $queryText = [IO.File]::ReadAllText((Resolve-Path -LiteralPath $SqlFile).Path)
  $payload = @{ query = $queryText; read_only = [bool]$ReadOnly } | ConvertTo-Json
  $result = Invoke-RestMethod -Method Post -Uri 'https://api.supabase.com/v1/projects/zhdvyvazcatflllvvwno/database/query' -Headers @{ Authorization = "Bearer $token" } -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($payload)) -TimeoutSec 60
  $result | ConvertTo-Json -Depth 100
} finally {
  [SupabaseCredential]::CredFree($pointer)
  $token = $null
  if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
}
