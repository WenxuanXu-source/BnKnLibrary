# Wenxuan Xu's Library

The public citation catalogue at <https://library.wenxuanxu.uk/>.

This repository is the single home of the full citation catalogue. It contains
books, articles, chapters, conference papers, theses, reviews and other
records. [Museion](https://museion.wenxuanxu.uk/) only displays a selected
subset of these citations as shelf books.

## Data

`data/citations.json` is written by [Control](https://control.wenxuanxu.uk/)
through the GitHub Contents API. Do not hand-edit it unless you also keep
`version`, `categories` and each citation's `updatedAt` consistent.

```json
{
  "version": 2,
  "updated": "2026-12-01",
  "categories": [
    { "id": "shelf-01", "name": "R1C1 · 馬列選集", "description": "", "order": 1 }
  ],
  "citations": [
    {
      "id": "cite-shelf-01-book-001",
      "type": "book",
      "title": "…",
      "authors": ["…"],
      "year": "2011",
      "publisher": "…",
      "place": "…",
      "categories": ["shelf-01"],
      "comments": [
        { "id": "cmt-…", "author": "Wenxuan Xu", "body": "…", "createdAt": "…", "updatedAt": "…" }
      ],
      "museion": { "published": true, "bookId": "shelf-01-book-001", "shelfId": "shelf-01", "position": 0 }
    }
  ]
}
```

The public page renders each citation's `comments` inside the detail modal
(with a count chip on the card). Notes still live only in the Notes site; both
sites read the same `comments[]` arrays, so a comment is visible in both places.
The `museion` object records which shelf book, if any, mirrors the citation.

`data/citations.json` was initially seeded from
`BnKnMuseion/data/library.json`; `scripts/migrate-from-museion.ps1` documents
that one-time mapping.

## Local preview

The page fetches JSON, so open it through a local HTTP server rather than
`file://`:

```sh
npx serve .
# or
python -m http.server
```

## Deployment

1. Create the GitHub repository `WenxuanXu-source/BnKnLibrary`.
2. Push this folder to `main`.
3. In **Settings → Pages**, set the source to **GitHub Actions**.
4. Add the custom domain `library.wenxuanxu.uk`; the `CNAME` file already
   contains it.
5. The workflow in `.github/workflows/pages.yml` publishes the repository root.

Control needs a fine-grained token with `Contents: Read and write` on this
repository (as well as on `BnKnMuseion`, which still receives the selected
shelf books, and on `BnKnNotes` for the notes site).

## Structure

```text
index.html                 public catalogue
assets/css/library.css     shared palette, plaque and catalogue styles
assets/js/library.js       fetch, filter, paginate, citation formatting, detail modal
assets/favicon/            brand icon copied from www.wenxuanxu.uk
data/citations.json        canonical citation store
```
