# Downloads cricket headlines and scores, then writes data\news.js for the website.
#   .\update-news.ps1                  update once
#   .\update-news.ps1 -EveryMinutes 3  keep updating until the window is closed
param([int]$EveryMinutes = 0)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
[Net.ServicePointManager]::DefaultConnectionLimit = 6
Add-Type -AssemblyName System.Net.Http

$dataDir = Join-Path $PSScriptRoot 'data'
$outFile = Join-Path $dataDir 'news.js'
$perTeam = 25

# Team name -> ESPNcricinfo feed number
$teams = [ordered]@{
    'Sri Lanka' = 8; 'India' = 6; 'Australia' = 2; 'England' = 1; 'Pakistan' = 7
    'South Africa' = 3; 'New Zealand' = 5; 'West Indies' = 4; 'Bangladesh' = 25
    'Afghanistan' = 40; 'Zimbabwe' = 9; 'Ireland' = 29
}

$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(25)
$http.DefaultRequestHeaders.UserAgent.ParseAdd('Mozilla/5.0 (compatible; CricketNewsReader/1.0)')

function Get-NodeText($node, [string]$name) {
    $n = $node.SelectSingleNode("*[local-name()='$name']")
    if ($n) { return (($n.InnerText -replace '<[^>]+>', '') -replace '\s+', ' ').Trim() }
    return ''
}

function Update-News {
    $feeds = @(
        @{ name = 'top'; source = 'ESPNcricinfo'; team = ''; url = 'https://www.espncricinfo.com/rss/content/story/feeds/0.xml' }
        @{ name = 'bbc'; source = 'BBC Sport'; team = ''; url = 'https://feeds.bbci.co.uk/sport/cricket/rss.xml' }
        @{ name = 'scores'; source = ''; team = ''; url = 'https://static.cricinfo.com/rss/livescores.xml' }
    )
    foreach ($t in $teams.Keys) {
        $feeds += @{ name = $t; source = 'ESPNcricinfo'; team = $t; url = "https://www.espncricinfo.com/rss/content/story/feeds/$($teams[$t]).xml" }
    }

    # Start every download together, then read the results in order
    foreach ($f in $feeds) { $f.task = $http.GetByteArrayAsync($f.url) }

    $stories = @{}
    $scores = @()
    $failed = @()
    foreach ($f in $feeds) {
        try {
            $bytes = $f.task.GetAwaiter().GetResult()
            $xml = New-Object System.Xml.XmlDocument
            $xml.XmlResolver = $null
            $xml.Load((New-Object System.IO.MemoryStream(, $bytes)))
        } catch {
            $failed += $f.name
            continue
        }
        $items = @($xml.SelectNodes('//item'))

        if ($f.name -eq 'scores') {
            $scores = @($items | ForEach-Object {
                [pscustomobject]@{ title = (Get-NodeText $_ 'title'); link = (Get-NodeText $_ 'link') -replace '^http:', 'https:' }
            })
            continue
        }

        if ($f.team) { $items = @($items | Select-Object -First $perTeam) }
        foreach ($item in $items) {
            try {
                $id = Get-NodeText $item 'guid'
                $title = Get-NodeText $item 'title'
                $link = (Get-NodeText $item 'link') -replace '^http:', 'https:'
                if (-not $title -or -not $link) { continue }
                if (-not $id) { $id = $link }
                if (-not $stories.ContainsKey($id)) {
                    $date = [DateTimeOffset]::Parse((Get-NodeText $item 'pubDate'), [Globalization.CultureInfo]::InvariantCulture)
                    $image = Get-NodeText $item 'coverImages'
                    if (-not $image) {
                        $thumb = $item.SelectSingleNode("*[local-name()='thumbnail' or local-name()='content']")
                        if ($thumb) { $image = $thumb.GetAttribute('url') -replace '/standard/240/', '/standard/800/' }
                    }
                    $stories[$id] = [pscustomobject]@{
                        id = $id; title = $title; text = (Get-NodeText $item 'description'); link = $link
                        image = ($image -replace '^http:', 'https:'); source = $f.source
                        date = $date.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ'); teams = @()
                    }
                }
                $s = $stories[$id]
                if ($f.team) {
                    if ($s.teams -notcontains $f.team) { $s.teams = @($s.teams) + $f.team }
                } elseif ($f.source -eq 'BBC Sport') {
                    foreach ($t in $teams.Keys) {
                        if (($s.title + ' ' + $s.text) -cmatch "\b$t\b" -and $s.teams -notcontains $t) { $s.teams = @($s.teams) + $t }
                    }
                }
            } catch { continue }   # skip one malformed item, keep the rest
        }
    }

    if ($stories.Count -eq 0) {
        Write-Host "$(Get-Date -Format HH:mm)  No news could be downloaded. Check the internet connection. The old news is kept."
        return $false
    }

    $data = [ordered]@{
        updated = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
        teams = @($teams.Keys); failed = @($failed); scores = @($scores)
        stories = @($stories.Values | Sort-Object date -Descending)
    }
    if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory $dataDir | Out-Null }
    $js = 'window.NEWS = ' + ($data | ConvertTo-Json -Depth 5 -Compress) + ';'
    $tmp = "$outFile.tmp"
    [IO.File]::WriteAllText($tmp, $js, (New-Object Text.UTF8Encoding($false)))
    Move-Item $tmp $outFile -Force
    $note = if ($failed) { "  (not reachable: $($failed -join ', '))" } else { '' }
    Write-Host "$(Get-Date -Format HH:mm)  $($stories.Count) stories, $($scores.Count) matches$note"
    return $true
}

if ($EveryMinutes -le 0) {
    if (Update-News) { exit 0 } else { exit 1 }
}
while ($true) {
    Start-Sleep -Seconds ($EveryMinutes * 60)
    try { Update-News | Out-Null } catch { Write-Host "Update failed: $($_.Exception.Message)" }
}
