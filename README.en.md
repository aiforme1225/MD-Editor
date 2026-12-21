# MD-Editor

[繁體中文](README.md) ｜ **English** ｜ [日本語](README.ja.md) ｜ [한국어](README.ko.md)

A browser editor for opening and editing your Obsidian notes (`.md`) right on the Google Drive website.

On a computer without Obsidian, right-click a `.md` file in Google Drive and start editing. Changes are saved back to Drive automatically. The interface and guides are available in Traditional Chinese, English, Japanese, and Korean.

![The editor](screenshots/desktop.png)

## Features

- **Feels close to Obsidian**: live preview, source, and reading modes; click a table cell to edit it
- **Links and browsing**: `[[wikilinks]]` with suggestions, backlinks, file tree, quick switcher, full-text search, outline, and bookmarks
- **Obsidian syntax**: callouts, embeds, tags, properties, math, Mermaid, and footnotes
- **Autosave**: changes are kept in the browser while you are offline, and if another device changed the same note, you compare the versions instead of overwriting one
- **Works on phones and computers**: light and dark themes, font sizes, and a customizable formatting toolbar
- **Four interface languages**: follows your browser’s language, and you can switch at any time

<img src="screenshots/mobile.png" alt="MD-Editor on a phone" width="280">

## Safety principles

Obsidian always comes first. MD-Editor only edits and creates:

- It never writes to the `.obsidian` folder and never creates app files in your vault
- The code has no features for deleting, moving, or renaming files
- Browsing, searching, and indexing are read-only; saving updates only the note you are editing
- There is no back-end server, tracking, or advertising. Notes travel only between your browser and Google Drive
- Sign-in tokens are kept only in memory and never written to browser storage

Automated tests guard these rules (`tests/safety/`). Even so, **back up your vault** before using MD-Editor on real notes for the first time.

## Getting started

**This project does not provide a public site.** You host your own copy, which takes free web hosting and your own Google OAuth client ID.

| Document | Contents |
|---|---|
| **[Self-hosting guide](docs/en/self-hosting.md)** | From scratch: deploying the site, Google setup, Drive’s right-click menu, and troubleshooting |
| **[User guide](docs/en/user-guide.md)** | How to use every feature, shortcuts, and FAQ (also at `/help` on your site) |

In short:

1. Fork this project and deploy it to Cloudflare Pages (build command `npm run build`, output directory `dist`)
2. Use your new address to get a client ID from Google. If only you will use the app, you can choose “personal mode”, which needs no review
3. Put the client ID in the environment variable `VITE_GOOGLE_CLIENT_ID` and redeploy
4. Set up Drive UI integration so MD-Editor appears under “Open with” in Google Drive

## Limitations

- MD-Editor needs permission to **read and write your entire Google Drive** to build the file tree, search, and backlinks. Use only a site you host yourself or trust
- It is not real-time co-editing: if two people change the same note at once, the person who saves later chooses on the conflict screen
- Obsidian plugins are not supported
- Notes reach Obsidian through your existing sync tool (such as Google Drive for desktop)

## Development

Requires Node.js 22.12 or later.

```bash
npm ci
cp .env.example .env.local   # enter VITE_GOOGLE_CLIENT_ID
npm run dev                  # http://localhost:5173
```

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Build into `dist/` |
| `npm run check` | Type checking |
| `npm test` | Unit tests |

Built with TypeScript, Svelte 5, CodeMirror 6, Vite, and the Google Drive API.

Code comments are in Traditional Chinese. Codes such as `S-1`, `F-ED-11`, and `N-SEC-4` in them are numbers from the internal specification: `S` for vault safety rules, `F` for features, and `N` for non-functional requirements. See `tests/safety/rules.test.ts` for the safety rules. Interface translations are in `src/i18n/`.

## Support

If MD-Editor helps you, you can [buy me a coffee on Ko-fi](https://ko-fi.com/aiforme1225).

## License

[MIT License](LICENSE). The software is provided “as is”, without warranty of any kind. Please keep your own backups.

This is an independent project and is not affiliated with or endorsed by Obsidian, Google, or Cloudflare. All names and trademarks belong to their owners.
