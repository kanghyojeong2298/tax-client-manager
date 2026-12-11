$ErrorActionPreference = 'Stop'
$url  = 'https://kanghyojeong2298.github.io/tax-client-manager/os.html'
$name = '강남 세무 OS'
$sh   = New-Object -ComObject WScript.Shell
try {
  $cands = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
  )
  $exe = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
  if (-not $exe) { throw '크롬이나 엣지를 찾지 못했어요. 크롬을 설치한 뒤 다시 실행해 주세요.' }
  $dirs = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))
  foreach ($d in $dirs) {
    $l = $sh.CreateShortcut((Join-Path $d ($name + '.lnk')))
    $l.TargetPath = $exe
    $l.Arguments = "--app=$url --window-size=1440,900"
    $l.WorkingDirectory = Split-Path $exe
    $l.IconLocation = "$exe,0"
    $l.Description = '세무법인 엑스퍼트 강남 · 강남 세무 OS'
    $l.Save()
  }
  $br = if ($exe -like '*msedge*') { '엣지' } else { '크롬' }
  [void]$sh.Popup("바탕화면과 시작 메뉴에 '$name' 바로가기를 만들었어요.`n($br 앱 창으로 열려요)`n`n처음 열면 회사 이메일로 로그인해 주세요.", 0, "$name 설치 완료", 64)
  Start-Process $exe "--app=$url --window-size=1440,900"
} catch {
  [void]$sh.Popup("설치하지 못했어요.`n" + $_.Exception.Message, 0, "$name 설치", 16)
}
