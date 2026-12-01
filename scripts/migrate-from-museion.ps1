param(
  [string]$MuseionDir = (Join-Path $PSScriptRoot '..\..\BnKnMuseion'),
  [string]$OutputDir = (Join-Path $PSScriptRoot '..\data')
)

$ErrorActionPreference = 'Stop'

function Name-Of($entry) {
  if ($null -eq $entry) { return '' }
  if ($entry -is [string]) { return $entry.Trim() }
  if ($entry.PSObject.Properties.Name -contains 'name') { return ([string]$entry.name).Trim() }
  return ([string]$entry).Trim()
}

function Clean-List($value) {
  $items = New-Object System.Collections.Generic.List[string]
  foreach ($entry in @($value)) {
    if ($null -eq $entry) { continue }
    $text = Name-Of $entry
    if (-not $text) { continue }
    foreach ($part in ($text -split "[;\u3001\uff1b]")) {
      $clean = $part.Trim().Trim('.').Trim()
      if ($clean -and $clean -notmatch '^[,\.\-]+$') { $items.Add($clean) }
    }
  }
  return @($items)
}

function Year-Of($book) {
  foreach ($candidate in @($book.publicationYear, $book.publicationDate)) {
    $match = [regex]::Match([string]$candidate, '(1[5-9]\d{2}|20\d{2})')
    if ($match.Success) { return $match.Value }
  }
  return ([string]$book.publicationYear).Trim()
}

function Text-Of($value) {
  if ($null -eq $value) { return '' }
  return ([string]$value).Trim()
}

$libraryPath = [System.IO.Path]::GetFullPath((Join-Path $MuseionDir 'data\library.json'))
$outputPath = [System.IO.Path]::GetFullPath((Join-Path $OutputDir 'citations.json'))
if (-not (Test-Path -LiteralPath $libraryPath)) {
  throw "Museion library not found: $libraryPath"
}

$library = Get-Content -LiteralPath $libraryPath -Raw -Encoding UTF8 | ConvertFrom-Json

$categories = New-Object System.Collections.Generic.List[object]
$order = 0
foreach ($shelf in @($library.shelves)) {
  $order += 1
  $categories.Add([ordered]@{
    id          = [string]$shelf.id
    name        = [string]$shelf.name
    description = Text-Of $shelf.description
    order       = $order
  })
}

$shelfNames = @{}
foreach ($shelf in @($library.shelves)) { $shelfNames[[string]$shelf.id] = [string]$shelf.name }

$fallbackDate = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$citations = New-Object System.Collections.Generic.List[object]
$seen = New-Object 'System.Collections.Generic.HashSet[string]'

foreach ($book in @($library.books)) {
  $title = Text-Of $book.title
  if (-not $title) { continue }
  $bookId = Text-Of $book.id
  if (-not $bookId) { continue }
  $citationId = "cite-$bookId"
  if (-not $seen.Add($citationId)) { continue }

  $createdAt = Text-Of $book.createdAt
  if (-not $createdAt) { $createdAt = $fallbackDate }
  $updatedAt = Text-Of $book.updatedAt
  if (-not $updatedAt) { $updatedAt = $createdAt }

  $isbn = Text-Of $book.isbn13
  if (-not $isbn) { $isbn = Text-Of $book.isbn10 }
  $pages = ''
  if ($null -ne $book.pages -and (Text-Of $book.pages)) { $pages = Text-Of $book.pages }
  $shelfId = Text-Of $book.shelfId
  $position = 0
  if ($null -ne $book.position) { $position = [int]$book.position }

  $citations.Add([ordered]@{
    id           = $citationId
    type         = 'book'
    title        = $title
    subtitle     = Text-Of $book.subtitle
    authors      = @(Clean-List $book.authors)
    editors      = @()
    translators  = @(Clean-List $book.translators)
    year         = Year-Of $book
    publisher    = Text-Of $book.publisher
    place        = Text-Of $book.publicationPlace
    edition      = Text-Of $book.edition
    isbn         = $isbn
    journal      = ''
    volume       = ''
    issue        = ''
    pages        = $pages
    doi          = ''
    url          = ''
    abstract     = ''
    keywords     = @()
    language     = $(if (Text-Of $book.language) { Text-Of $book.language } else { 'zh' })
    notes        = Text-Of $book.notes
    collection   = $(if ($shelfNames.ContainsKey($shelfId)) { $shelfNames[$shelfId] } else { '' })
    categories   = @($shelfId)
    archiveId    = ''
    archiveUrl   = Text-Of $book.archiveUrl
    coverUrl     = Text-Of $book.coverUrl
    comments     = @()
    museion      = [ordered]@{
      published = $true
      bookId    = $bookId
      shelfId   = $shelfId
      position  = $position
    }
    sourceFile   = 'BnKnMuseion/data/library.json'
    createdAt    = $createdAt
    updatedAt    = $updatedAt
  })
}

$data = New-Object System.Collections.Specialized.OrderedDictionary
$data.Add('version', 2)
$data.Add('updated', (Get-Date).ToString('yyyy-MM-dd'))
$data.Add('categories', $categories.ToArray())
$data.Add('citations', $citations.ToArray())

$json = $data | ConvertTo-Json -Depth 10
if (-not (Test-Path -LiteralPath $OutputDir)) { New-Item -ItemType Directory -Path $OutputDir | Out-Null }
[System.IO.File]::WriteAllText($outputPath, ($json + "`n"), (New-Object System.Text.UTF8Encoding($false)))

Write-Output ("Wrote {0} citations across {1} categories to {2}" -f $citations.Count, $categories.Count, $outputPath)
