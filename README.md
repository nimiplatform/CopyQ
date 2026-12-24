> **Independent Nimi adaptation** of [hluk/CopyQ](https://github.com/hluk/CopyQ)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# CopyQ (Nimi v2 Standalone Adaptation)

Privacy-first, strictly `local_only` **Programmable Clipboard History & Snippet Vault** adapted from upstream [hluk/CopyQ](https://github.com/hluk/CopyQ) (GPL-3.0) for Nimi (`managed-web` + `web`).

## Features

- **Multi-Tab Clipboard Vault**: Organize clips across `&clipboard`, `Code Snippets`, `Templates`, `Pinned`, and custom tabs with instant search, RegExp (`.*`) filtering, MIME format badges, tags, inline editing, reordering, merging, and 1-click clipboard copy.
- **Secret & PII Redaction + Programmable Commands**: Deterministic detection and masking of API keys, AWS keys, GitHub tokens, JWTs, Bearer tokens, private keys, password assignments, emails, and phone numbers, alongside built-in and custom RegExp transform commands with live before/after diff previews.
- **Portable Backups**: Export and import `.cpq.json` vault bundles or Markdown (`.md`) snippet archives with auto-redaction enabled by default.
- **Strictly Local-Only AI Assistant (`local_clip_assistant`)**: Optional on-demand slide-over drawer enforcing `local_only: true` + `allowed_routes: [local]` with automatic secret redaction before prompting and 1-click saving back to the vault.
- **Safe Cross-App Integration (`io.github.nimiplatform.copyq.clips.v1`)**: Passively provides read-only `clips.search_safe` (redacted non-secret matches only) and `clips.list_tabs`.

## Development

```bash
pnpm install
pnpm exec nimi-app sync
pnpm run dev:web        # http://127.0.0.1:4523
pnpm run typecheck
pnpm test
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```

## License & Attribution

Licensed under the **GNU General Public License v3.0** — see [LICENSE](./LICENSE) and [AUTHORS](./AUTHORS). Adapted from upstream [CopyQ](https://github.com/hluk/CopyQ) by Lukas Holecek and contributors.
