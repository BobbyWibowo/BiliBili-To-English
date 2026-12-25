# BiliBili To English glossaries

Ready-to-import glossaries for the extension's **Glossaries** panel, plus FluentRead-compatible TSV exports for users who prefer FluentRead.

All glossaries here are Chinese → English snapshots generated from the local HoYoverse knowledge base. They are **not bundled** with the extension; download and import only the lists you want.

## Extension glossaries (`bte/`)

| Game | Download | Terms |
| --- | --- | ---: |
| Genshin Impact | [`bte/genshin-glossary.json`](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/genshin-glossary.json) | 431 |
| Honkai: Star Rail | [`bte/honkai-star-rail-glossary.json`](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/honkai-star-rail-glossary.json) | 304 |
| Zenless Zone Zero | [`bte/zenless-zone-zero-glossary.json`](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/zenless-zone-zero-glossary.json) | 173 |
| Petit Planet | [`bte/petit-planet-glossary.json`](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/petit-planet-glossary.json) | 39 |

Download a file by clicking its link or right-clicking and choosing **Save link as…** (the links point directly to raw files). Then open the extension popup, open the **Glossaries** panel from the main menu, and click **Import JSON in new tab** (this opens the full options page so the file picker does not dismiss it). Click **Import JSON** there and turn on the **Glossaries** switch.

### Priority

The order in the **Glossaries** panel is the conflict priority: higher entries win when the same Chinese term appears in multiple glossaries. Arrange imported glossaries in whatever order you prefer; use the move buttons or uncheck a glossary to disable it temporarily.

### Schema

```json
{
  "schema": "bte-glossary",
  "schemaVersion": 1,
  "id": "my-glossary",
  "name": "My Glossary",
  "targetLanguage": "en",
  "entries": [
    { "source": "原神", "target": "Genshin Impact" },
    { "source": "拉娜", "target": "Rana", "confidence": 0.55 }
  ]
}
```

- Source language is always Chinese; there is no `sourceLanguage` field.
- `targetLanguage` is optional and defaults to `en`. Supported target languages match the extension's target language picker.
- `confidence` is optional and defaults to `1.0` (full confidence). Entries at `0.8` or above are also replaced inline inside longer text; lower-confidence entries only match complete text (including simple outer punctuation/parentheses).
- `group` is optional organizational metadata.
- Files must be valid JSON objects with a non-empty `entries` array. Duplicate `source` values within one file are allowed only when `target` and `confidence` are identical.
- Importing a file with an existing `id` replaces that glossary's data while keeping its position and enabled state.

## FluentRead exports (`fluentread/`)

| Game | Download |
| --- | --- |
| Genshin Impact | [`fluentread/genshin-glossary.tsv`](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/genshin-glossary.tsv) |
| Honkai: Star Rail | [`fluentread/honkai-star-rail-glossary.tsv`](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/honkai-star-rail-glossary.tsv) |
| Zenless Zone Zero | [`fluentread/zenless-zone-zero-glossary.tsv`](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/zenless-zone-zero-glossary.tsv) |
| Petit Planet | [`fluentread/petit-planet-glossary.tsv`](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/petit-planet-glossary.tsv) |

These use the `source → target` TSV format supported by FluentRead v0.0.44 (`source\ttarget\tsrc_lng\ttgt_lng`, UTF-8 without BOM). FluentRead applies every imported entry inline and has no per-term confidence toggle, so these exports include only entries at the extension's inline threshold (`confidence >= 0.8`).

## Maintenance

These exports are maintained by the repository maintainer/fork owner and refreshed periodically as the glossaries are updated. The `glossaries/` directory is tracked in the main repository for downloads but excluded from extension builds and release artifacts.
