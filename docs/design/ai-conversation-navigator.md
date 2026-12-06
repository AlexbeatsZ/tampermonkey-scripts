# AI Conversation Navigator maintenance and release

Read this document before changing script identity, update metadata or bookmark storage.

## Maintenance

AlexbeatsZ independently maintains this customized script in `AlexbeatsZ/tampermonkey-scripts`. The supplied script and the repository's previous `102.0.1` version were identical. Version `102.0.2-local` makes the maintainer and repository explicit without changing runtime behavior. Future local releases increment the numeric version and keep the `-local` suffix.

The homepage, source and support metadata point to this repository. Both `@updateURL` and `@downloadURL` point to:

`https://raw.githubusercontent.com/AlexbeatsZ/tampermonkey-scripts/main/scripts/ai-conversation-navigator.user.js`

The existing MIT license declaration remains in the userscript. `imports.json` records the original import; it is historical provenance, not the current release source.

## Installed-script continuity

Keep `@name AI Conversation Navigator` and the legacy `@namespace https://greasyfork.org` for the existing installed script. The namespace is an identity field, not a network endpoint. Do not change it merely to display the current maintainer; author, homepage, source and support metadata provide that information.

Keep existing GM storage keys (`acn_` and `acn_debug_enabled`), bookmark format and expiry behavior unless a separate data migration is implemented. A namespace/name migration requires an explicit installation and bookmark migration plan.

For an installation already using this repository's Raw update URL, a normal update check can fetch the new version. Otherwise, install the Raw URL over the existing script once and confirm the update settings. Browser installation is separate from GitHub publication.

## Release validation

- Run `tools/validate.ps1`.
- Confirm the new version is numerically newer, all repository metadata resolves to this repository, and matches/grants/storage keys are retained.
- For metadata-only releases, compare the runtime body with the supplied script; browser functional retesting is unnecessary when the body is unchanged.
- Commit and push the scoped changes, then verify the unauthenticated Raw URL returns the published version and content.


## ChatGPT MD3 runtime (103.0.0-local, 2026-12-06)

The user narrowed this release to ChatGPT. Gemini, Claude and all other old adapters remain unchanged; they do not use this new runtime. Before reusing the runtime elsewhere, review this design and the destination DOM again instead of copying selectors.

### Source and distribution

Maintain `lib/conversation-navigator.js`; `node tools/build-navigator.cjs` embeds it in the standalone script. No remote dependencies or runtime requests are added. The script still keeps its original name, namespace, update/download URLs and grants. Version 103.0.0-local is numerically newer than 102.0.2-local.

### Message boundaries and attachment failures

- Current ChatGPT uses `data-accepted-prompt-id`, a screen-reader heading with `data-conversation-role="user"`, and `data-user-message-bubble`. Legacy `data-message-author-role="user"` is still accepted. Prefer each message's accepted prompt ID over its containing turn ID: one virtual turn can contain multiple user messages.
- Deduplicate nested candidate roots and skip hidden branches, editors, contenteditable ancestors and the navigator itself. Only submitted user messages enter the list. Never treat inline toolbar SVGs or avatars as pictures.
- Text comes from the user content subtree, excluding controls, screen-reader duplicates and picture error labels. Image-only questions remain valid entries. Multiple pictures and documents form attachment chips on one message row.
- Image failure/loading placeholders can be `role="img"` without any `<img>`. They must count as pictures, and their “failed” text must not become the question title. Deduplicate an image nested inside its semantic image wrapper.
- Each click resolves current identity and refreshes DOM references even if the displayed text has not changed. Never fall back to the same numeric index if an identity has disappeared. Scroll the conversation's own scrolling ancestor to the entire user turn, not to the picture or text subnode.

### Virtual history, input and SPA navigation

ChatGPT can remove an entire window of virtual turns without leaving empty placeholders. Keep discovered questions in memory for this conversation, merging chronological IDs from overlapping windows. Do not sort history by cached pixel positions: older-page prepends and expanding pictures change those positions. A mounted root changing accepted ID is an edit replacement. A URL pathname change clears in-memory history, search and open state.

Normal DOM observation never scrolls or changes the user's input. Observe submitted message changes and virtual-list scrolls with a fixed short scheduling deadline; a continuous assistant stream cannot indefinitely postpone a question refresh. Both `/dot` and `/dots` routes skip/remove the UI, including transitions after a script has already loaded. A 750 ms route watcher does not patch the website's history methods.

The optional “补全目录” action scrolls upward until the history window stabilizes, then traverses down and restores the original question/offset when possible. It is bounded and cancelable; wheel/touch outside the panel or new input cancels it. Previously evicted targets are remounted near their cached position and re-resolved by ID, with a bounded search. History completion depends on what the site can currently load; slow/unavailable history can require another sweep. No private site API or framework state is read.

### MD3 appearance and controls

Use a Shadow DOM surface with 28 px panel corners, 18 px list states, tonal green accents close to ChatGPT, two-line previews, accessible SVG buttons and attachment chips. Default collapsed; click the right-side count button or press Alt+Shift+N. Search includes question text, document names and “图片”. Starred rows can be filtered. Previous/next buttons follow chronological questions. Escape collapses the panel. Reduced motion and narrow mobile viewports are respected.

Prefer the rendered main/body background over system color preference, supporting site dark mode and third-party dark themes. Navigation styles stay inside the Shadow DOM; the host uses `data-darkreader-ignore`. No site layout, scrolling prototypes or composer styles are changed by the ChatGPT runtime.

### Bookmark migration

The old `acn_<hostname><pathname>` numeric list and five-day TTL remain readable. Migrate numeric bookmarks only after a complete ordering is known; retain the old format for that ordering. New stable-ID bookmarks use `acn_md3_bookmarks_<hostname><pathname>` with the same expiry. Do not run the legacy all-`acn_` cleanup against the MD3 runtime's new JSON keys. Native IDs are preferred; fallback IDs hash the content and duplicate occurrence, so question text and picture URLs are never persisted by this runtime. The directory cache is memory-only.

### Verification boundary

19 DOM regressions and 16 isolated Chrome interaction checks cover pictures (including missing-image semantics), input drafts, late attachments, repeated questions, node replacements, virtual window eviction/history completion/restoration, bookmarks, theme changes, mobile bounds and dot/SPA transitions. Actual logged-in ChatGPT DOM was read to confirm modern semantics and a real missing-image placeholder. Test data, screenshots and previews are synthetic. These checks do not establish that a daily Tampermonkey instance has updated.
