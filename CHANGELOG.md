# Changelog

All notable changes to MDBList Sync. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

## 0.3.0 - 2026-11-28

### Changed

- Every setting now appears in Obsidian's settings search.
- Syncs read only the sync folder instead of every file in the vault.
- Requires Obsidian 1.13.0 or newer.

### Security

- Release files (`main.js`, `manifest.json`, `styles.css`) carry build provenance attestations. Verify them with `gh attestation verify main.js --repo nikonhub/obsidian-mdblist-plugin`.

## 0.2.0 - 2026-11-28

First public release.

### Added

- Manual one-way sync of the MDBList watchlist, lists, watched history, and ratings into one note per movie or show.
- A preview of new, updated, and skipped notes before any change is written to the vault.
- API key storage in Obsidian's secret storage, with migration of keys saved by 0.1.0.
- LiquidJS filters in filename templates, validated as you type.
- Posters, genres, descriptions, and TMDB links for watchlist and list items.

### Changed

- Requires Obsidian 1.11.4 or newer.

### Fixed

- Incomplete MDBList responses abort the sync before any note is written.
- A note is not created next to an existing one whose name differs only in case.
- A note that cannot be created is counted as skipped instead of stopping the sync.
- Items that match several notes are skipped without clearing those notes.
