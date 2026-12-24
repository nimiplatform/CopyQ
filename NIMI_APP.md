# CopyQ — Programmable Clipboard History & Snippet Vault

CopyQ is a privacy-first, strictly local-only programmable clipboard history manager and snippet vault inspired by the open-source CopyQ desktop utility. Organize clips across customizable tabs (`&clipboard`, `Code Snippets`, `Templates`, `Pinned`), search instantaneously with plain text or **RegExp** mode, automatically detect and redact secrets and PII before exporting or prompting, transform snippets through deterministic command rules with live before/after diff previews, and optionally refine snippets using a **strictly on-device (`local_only: true`) Clipboard Assistant**.

## First Steps

1. **Browse and copy immediately — 100% offline** — CopyQ opens straight into your local snippet vault preloaded with 10 demonstration clips across `&clipboard`, `Code Snippets`, `Templates`, and `Pinned`. No sign-in, server, or network connection is required to search, copy, edit, tag, pin, reorder, or merge clips.
2. **Filter with instant search or RegExp (`.*`)** — Use the search bar to filter across clip titles, contents, notes, tags, and MIME badges (`text/plain`, `code/ts`, `text/markdown`, `application/json`, `redacted/secret`). Toggle **`.*`** for case-insensitive regular expression matching with inline syntax validation.
3. **Edit inline, reorder, or merge clips** — Select any clip to edit its title, MIME format, tab, tags, note, and monospace body directly. Check two or more items in the list to merge them into a combined snippet, or click **New Clip** to capture new content with automatic command rules applied.
4. **Run programmable commands & inspect live diffs** — Switch to **Commands & Privacy** to enable built-in deterministic rules (**Redact Secrets & PII**, **Trim Whitespace**, **Strip URL Tracking Params**, **Prettify JSON**, **Convert to Bullet List**) or create custom **RegExp Replace** rules. Every rule renders a live line-by-line before/after diff before you apply it in place or save a transformed copy.

## Strictly Local-Only On-Device Clipboard Assistant (Nimi Runtime)

Click **Local Assistant** in the top toolbar whenever you want on-device AI assistance to summarize, clean up, convert, or templatize a clipboard snippet:

- **Hard `local_only: true` Routing Policy** — The optional `local_clip_assistant` AI slot declares `local_only: true` and `allowed_routes: [local]`, and sends `routePolicy: 'local-only'` on every turn. Nimi Runtime enforces that inference executes strictly on a local model and never routes clipboard contents to cloud providers.
- **Automatic Secret & PII Redaction Guard** — Before any prompt is dispatched, CopyQ's local redaction engine masks API keys (`sk-...`), AWS keys, GitHub tokens, JWTs, Bearer tokens, PEM private keys, password/secret assignments, emails, and phone numbers into `[REDACTED_*]` placeholders, backed by a fail-closed guard. You can inspect the exact redacted payload inside the drawer before generating.
- **One-Click Save to Vault** — Save generated snippets directly into your active CopyQ tab with inferred MIME formatting and tags.

If Nimi is disconnected or no local model is configured for `local_clip_assistant`, invoking the assistant opens Nimi Center to guide local model selection while preserving all local tabs, clips, and commands untouched.

## Privacy-Safe Cross-App Integration

When connected to Nimi Runtime, CopyQ passively provides the read-only local integration `io.github.nimiplatform.copyq.clips.v1` with two operations:

- `clips.search_safe` — Searches clips using substring or RegExp queries and returns only PII-redacted excerpts from non-secret items. Any item marked `redacted/secret` or containing high-risk credentials is strictly excluded.
- `clips.list_tabs` — Returns tab names, per-tab clip counts, and pinned counts without exposing clip text.

## Data Handling & Privacy

- All tabs, clips, tags, notes, and custom command rules are persisted exclusively on your device in local browser storage (`localStorage`).
- CopyQ makes zero direct external network requests and collects zero telemetry.
- Exports to `.cpq.json` and Markdown (`.md`) enable **Auto-redact secrets & PII on export** by default so sensitive tokens are masked before files leave the app.

## Limitations

- This standalone local-only web edition manages clipboard history inside the app (with 1-click Copy and explicit Paste System Clipboard actions) rather than running an OS-level background system tray daemon, global hotkey hooks, or native X11/Wayland/Win32 window monitoring.
- Binary image/rich-HTML OS clipboard formats from the desktop C++/Qt edition are not stored; this edition focuses on text, code, JSON, Markdown, and redacted secret snippets.

## Help & Upstream Project

- [Nimi fork](https://github.com/nimiplatform/CopyQ) · [Report an issue](https://github.com/nimiplatform/nimi/issues)
- Upstream CopyQ project (GPL-3.0 License): https://github.com/hluk/CopyQ
- Upstream CopyQ documentation: https://copyq.readthedocs.io/
