# MDBList Sync

**Turn your MDBList watchlist, lists, watched history, and ratings into a movie and TV library in Obsidian.**

![Illustration of a film frame flowing from MDBList into a note with properties in Obsidian](docs/banner.svg)

[Install](#install) · [Set up sync](#set-up-sync) · [Privacy](#privacy-and-network-use) · [Contributing](#contributing) · [MIT License](LICENSE)

## What you can sync

| Source | What you get in Obsidian |
| --- | --- |
| Watchlist | A `watchlist` flag to find what you want to watch next |
| Your lists | A `lists` property with the names of the selected lists that contain the title |
| Watched history | `watched` and `watched_at` properties |
| Ratings | Your `rating` and `rated_at` properties |

Each movie or show gets one Markdown note, even when it appears in several sources. Organize notes into **Movies** and **Shows**, customize new filenames, and optionally fetch posters, genres, and descriptions for watchlist and list items. Filter and group your library with [Obsidian Bases](https://obsidian.md/help/bases), [Dataview](https://blacksmithgu.github.io/obsidian-dataview/), or search.

<details>
<summary>Example note properties</summary>

```yaml
---
mdblist_id: tt2049403
title: Beetlejuice Beetlejuice
type: movie
year: 2024
imdb_id: tt2049403
tmdb_id: 917496
genres:
  - comedy
  - fantasy
watchlist: false
lists:
  - Halloween
watched: true
watched_at: 2025-10-21
rating: 8
rated_at: 2025-10-21
---
```

</details>

`mdblist_id` is the key the plugin uses to recognize a note on later syncs. Keep it unchanged; the other ID properties only serve as fallbacks.

## Install

You need Obsidian **1.13.0 or newer** and an MDBList account with an API key. [MDBList API access and quotas](https://docs.mdblist.com/docs/api)

1. In Obsidian, open **Settings → Community plugins** and select **Browse**.
2. Search for **MDBList Sync**, select **Install**, then **Enable**.

To install a release by hand, download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/nikonhub/obsidian-mdblist-plugin/releases/latest) into `<vault>/.obsidian/plugins/mdblist-sync/`, then enable the plugin under **Settings → Community plugins**. If your vault uses a custom configuration folder, use it in place of `.obsidian`.

## Set up sync

1. Copy your API key from MDBList Preferences. In **Settings → MDBList Sync**, use **API key** to add or select a named Obsidian secret, then select **Test**. [MDBList Preferences](https://mdblist.com/preferences/)
2. Choose a **Sync folder** and the sources to import. Watchlist and lists are enabled by default. To choose individual lists, select **Load lists**. Turn on **Watched history** or **Ratings** to import them.
3. Run **MDBList Sync: Sync** from the command palette, click the film icon in the ribbon, or select **Sync** in the plugin settings. Review the count of new, updated, and skipped notes, and of notes no longer in the selected sources, then select **Apply changes** to write to the vault.

## How notes are handled

- The plugin syncs manually, one way, from MDBList into your vault. It imports movies and shows and skips seasons and episodes.
- Notes are matched by media ID. You can rename a note or move it within the sync folder. Later syncs update plugin-managed properties and preserve the body and any properties you add yourself.
- When a title is absent from all selected sources, the plugin keeps its note and updates the properties for enabled sources after a complete sync.
- The filename template, folder grouping, and note body are applied when a note is created.

### Format filenames

In **Settings → MDBList Sync → File name**, use `{{title}}`, `{{year}}`, `{{type}}`, or `{{imdb}}`. All built-in filters from the bundled version of LiquidJS are available. Chain them with `|` to apply them from left to right. For example, `{{title | slugify}} ({{year}})` gives `back-to-the-future (1985).md`. [LiquidJS filter reference](https://liquidjs.com/filters/overview.html)

The table lists common filename filters.

| Filter | Effect |
| --- | --- |
| `downcase` | Convert the value to lowercase. |
| `upcase` | Convert the value to uppercase. |
| `capitalize` | Capitalize the first character and lowercase the rest. |
| `slugify` | Turn a title into a hyphenated slug. `downcase \| slugify: "latin"` gives `ete-a-paris` for `Été à Paris`. |
| `strip` | Remove leading and trailing whitespace before the next filter. |
| `normalize_whitespace` | Collapse consecutive whitespace to a single space before the next filter. |
| `replace: "from", "to"` | Replace every literal occurrence of `from` with `to`. Use `""` as the second argument to remove text. |
| `replace_first: "from", "to"` | Replace the first occurrence only. |
| `remove: "text"`, `remove_first: "text"` | Remove every occurrence of the text or just the first. |
| `prepend: "text"`, `append: "text"` | Add text before or after the value. |
| `truncate: 80, ""`, `truncatewords: 8, ""` | Shorten the text to a number of characters or words. The empty second argument omits the ellipsis. |
| `default: "undated"` | Use a fallback for an empty value, such as a missing year. |

## Privacy and network use

- The plugin makes HTTPS requests to `api.mdblist.com` when you test the connection, load lists, or run a sync. Requests include your API key and the parameters needed to read the selected data. The plugin performs read operations only and keeps your vault contents local.
- Obsidian can load embedded posters from `image.tmdb.org` or another image host supplied by MDBList when you view a generated note. Turn off **Poster, genres and description** before importing to avoid adding remote poster embeds to new notes. Existing embeds remain in their notes.
- Obsidian's SecretStorage holds the API key locally. Plugin settings contain the secret's name. If you upgrade from 0.1.0, the plugin moves the saved key into SecretStorage on first load. Select or add the secret on each device where you sync. The plugin has no analytics or telemetry.

## Contributing

Bug reports, feature ideas, and pull requests are welcome. For a bug report, include your Obsidian and plugin versions, your platform, and steps to reproduce it. Remove API keys and private list details from screenshots and logs. [Open an issue](https://github.com/nikonhub/obsidian-mdblist-plugin/issues/new)

Building from source needs Node.js **24 or newer**:

```bash
git clone https://github.com/nikonhub/obsidian-mdblist-plugin.git
cd obsidian-mdblist-plugin
npm ci
npm run build
```

Run `npm run dev` for a watch build, `npm test` for the test suite, `npm run lint` for the Obsidian ESLint rules, and `npm run build` for a type-checked production bundle. Copy `main.js`, `manifest.json`, and `styles.css` into a test vault's plugin folder for changes that write notes. [Development guidelines](AGENTS.md)

Describe user-facing changes under **Unreleased** in [CHANGELOG.md](CHANGELOG.md) as you make them.

To release, run `npm version 0.3.0` (or `patch`, `minor`, `major`). It updates `package.json`, `manifest.json`, and `versions.json`, moves the **Unreleased** entries of `CHANGELOG.md` into a dated section for the new version, commits, and creates a tag without a `v` prefix. It stops if **Unreleased** is empty. Push it with `git push --follow-tags`. The release workflow checks, builds, and drafts the GitHub release with the plugin files and that version's changelog section as release notes.

## License

MDBList Sync is an independent community project released under the [MIT License](LICENSE).
