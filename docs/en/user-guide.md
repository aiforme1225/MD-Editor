# MD-Editor User Guide

A browser editor for opening and editing your Obsidian notes (`.md`) right on the Google Drive website.

- App address: ask the person who set up the site (called the “administrator” in this guide). To set up your own site, see [Self-hosting guide](self-hosting.md)
- Read this guide online: add `/help` to the app address (no sign-in needed). “User guide” on the app’s home page opens the same guide
- Other languages: [繁體中文](../../使用說明書.md), [日本語](../ja/user-guide.md), [한국어](../ko/user-guide.md) (or switch the language at the top right of `/help`)
- Guide version: matches specification v0.22 (2026-12-21)

## Contents

1. [What is MD-Editor?](#1-what-is-md-editor)
2. [Sharing with other accounts or friends (for administrators)](#2-sharing-with-other-accounts-or-friends-for-administrators)
3. [Getting started](#3-getting-started)
4. [Three ways to open a note](#4-three-ways-to-open-a-note)
5. [The screen](#5-the-screen)
6. [Editing notes](#6-editing-notes)
7. [Saving, offline use, and conflicts](#7-saving-offline-use-and-conflicts)
8. [Links, search, and browsing a vault](#8-links-search-and-browsing-a-vault)
9. [Images and attachments](#9-images-and-attachments)
10. [Daily notes, templates, and bookmarks](#10-daily-notes-templates-and-bookmarks)
11. [Appearance and interface settings](#11-appearance-and-interface-settings)
12. [Using MD-Editor on a phone](#12-using-md-editor-on-a-phone)
13. [Safety and privacy](#13-safety-and-privacy)
14. [What MD-Editor does not do (use Obsidian instead)](#14-what-md-editor-does-not-do-use-obsidian-instead)
15. [Keyboard shortcuts](#15-keyboard-shortcuts)
16. [FAQ](#16-faq)

---

## 1. What is MD-Editor?

- On a **computer without Obsidian** (at work, at school, or someone else’s), right-click a `.md` note in Google Drive and edit it
- It feels close to Obsidian: live preview, `[[wikilinks]]`, file tree, quick switcher, backlinks, and full-text search
- Changes are **saved back to Google Drive automatically**, and your sync tool brings them to Obsidian on your computer and phone
- **The top rule: Obsidian comes first.** MD-Editor only edits and creates. It never changes your `.obsidian` settings and never deletes, moves, or renames any file

> [!note]
> **What is a vault?** It is an Obsidian note collection: a folder that contains an `.obsidian` subfolder. MD-Editor looks upward from the note you open, and treats the folder that contains `.obsidian` as the vault.

---

## 2. Sharing with other accounts or friends (for administrators)

In Google’s “**External, Testing**” mode, only Google accounts on the “test users” list can sign in (up to 100). To let your other accounts or friends use the app, the administrator (the owner of the Google Cloud project) adds them to the list as follows.

> [!note]
> If you chose “**personal mode**” when setting up the site, only the account that created the project can sign in. You cannot share the app with others, so you can skip this chapter.

### 2.1 Add test users

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and sign in with the administrator account
2. In the project menu at the top, switch to the project you created for the site
3. In the left menu, go to “**Google Auth Platform**” → “**Audience**”
4. Under “**Test users**”, click “**Add users**”, enter the person’s Gmail address (you can enter several at once), and click “Save”
5. If you also set up the “**Google Workspace Marketplace SDK**”, open its “**App Configuration**” and add the same account as a test user there (so that MD-Editor appears under “Open with” in Google Drive; adding it in both places is safest)

### 2.2 Tell them

Send them the following:

- Your app address
- The user guide: the app address followed by `/help` (no sign-in needed; use `/help#3` to jump straight to “Getting started”)
- A note that “Google hasn’t verified this app” appears on first sign-in, and that this is expected (see 3.2)

### 2.3 Limits to know about

| Item | Details |
|---|---|
| Number of people | Up to 100 test users |
| Accounts not on the list | Google blocks sign-in and shows “Access blocked” |
| Each person’s data | Everyone uses only **their own** Google Drive. Notes do not pass through any server, and the administrator cannot see other people’s notes |
| Granting access again | In testing mode, you may need to grant access again about **every 7 days**. Just agree once more |
| Removing a user | Delete the account from the same “Test users” list |

### 2.4 Editing the same vault with a friend

1. In Google Drive, right-click the vault folder → “Share”, and add the person as an “**Editor**”
2. They click “Open vault…” on the MD-Editor home page and find the folder under “**Shared with me**”
3. Note: MD-Editor is **not real-time co-editing** (unlike Google Docs). If two people change the same note at the same time, the person who saves later sees the conflict dialog (see 7.3). Neither side is overwritten

---

## 3. Getting started

### 3.1 Back up first (strongly recommended)

Before using MD-Editor on your real vault for the first time:

1. In Google Drive, right-click the vault folder → “**Download**” to keep a zip backup
2. Try it on one or two unimportant notes first
3. You can also turn on read-only mode (see 13.3) and check that all your notes look right before you start editing

### 3.2 Sign in and grant access

1. Open the app address from your administrator in a browser (the latest Chrome, Edge, or Safari is recommended)
2. Click “**Sign in with Google**” and choose the account to use
3. If you see “**Google hasn’t verified this app**”:
   - Click “**Advanced**” at the bottom left
   - Then click “**Go to (app name) (unsafe)**”
   - This appears because the app is not publicly listed and has not been sent to Google for review. First make sure the address is one you set up yourself, or one given to you by someone you trust
   - This warning does not appear in personal mode
4. The permission screen lists access such as “See, edit, create, and delete all of your Google Drive files”. Click “**Continue**” or “**Allow**”
   - Why such broad access? MD-Editor has to read the notes in the whole vault for links, search, and backlinks
   - However, MD-Editor **contains no code for deleting files**. It writes only the note you are editing (see 13.1)
5. After signing in, you return to the home page and see “Open vault…” and “Open note…”

> [!tip]
> From then on, the home page signs you in automatically.

### 3.3 Show MD-Editor in Google Drive’s right-click menu

This is set up when you sign in for the first time. After that:

1. Open [Google Drive](https://drive.google.com/) (reload it if it is already open)
2. Right-click any `.md` file → “**Open with**”, and you will see **MD-Editor**
3. If it is not there, see the [FAQ](#16-faq)

### 3.4 Opening a vault for the first time

The first time you open a vault, MD-Editor **builds an index** in the background (it reads the links, headings, and tags of every note) and shows the progress in the status bar. You can edit before it finishes, but backlinks and full-text search are complete only when the index is done. Later visits are fast because only changed notes are read.

---

## 4. Three ways to open a note

| Method | How | Good for |
|---|---|---|
| **Right-click in Google Drive** (most common) | Right-click a `.md` file → “Open with” → MD-Editor | When you have already found the note in Drive |
| **Open a vault from the home page** | Click “Open vault…” and choose the vault folder (folders with `.obsidian` are marked as vaults) | Browsing the whole vault |
| **Open a note from the home page** | Click “Open note…”, then browse folders or search `.md` files by name | When you know the note’s name |

Also:

- The home page lists your “**Recent vaults**”. Click one to go straight in
- After opening, the address has a fixed form, so you can **bookmark it in your browser** and return to the same note
- The chooser starts from either “My Drive” or “Shared with me”
- If a note is not in any vault (no `.obsidian` is found), it opens in “**Single-file mode**”: you can edit and save, but there is no file tree, backlinks, and so on. Use “**Choose vault…**” in the status bar to pick a parent folder as the vault

---

## 5. The screen

From top to bottom: the **title bar**, three columns (**left sidebar** | **editor** | **right sidebar**), and the **status bar**.

| Area | What it does |
|---|---|
| **Title bar** | Tabs of open notes, mode switch, theme and language, command palette, home, sign out, and the coffee-cup support link |
| **Left sidebar** | Three tabs: file tree, full-text search, bookmarks. `Ctrl+\` collapses or expands it |
| **Editor** | Edit your note. The formatting toolbar is at the top |
| **Right sidebar** | Backlinks, outline (a list of headings; click to jump), and properties (frontmatter, read-only) |
| **Status bar** | The **safety status** is at the far left (see 7.1), followed by the vault name, character count, reading time, and indexing progress. |

> [!tip]
> Can’t find a feature? Press `Ctrl+P` to open the **command palette** and type a keyword; every feature is there. To read this guide while editing: command palette → “**Open user guide (new tab)**”.

---

## 6. Editing notes

### 6.1 Three modes

| Mode | Description | Switch |
|---|---|---|
| **Live preview** (default) | The line with the cursor shows Markdown source, and the other lines show the formatted result, just like Obsidian | `Ctrl+E` toggles live preview and source |
| **Source** | Plain Markdown text with syntax highlighting | `Ctrl+E` |
| **Reading** | Fully formatted and not editable; links are clickable | `Ctrl+Shift+E` |

Each tab remembers its own mode.

### 6.2 Formatting toolbar

The row of buttons above the editor inserts only standard Markdown:

- Undo, redo
- Headings (H1–H3; click “Hn” next to them for H4–H6), bold, italic, strikethrough, highlight, inline code
- Link, bulleted list, numbered list, task list, quote, callout, code block, table, horizontal rule

How to use it:

- **With text selected**: applies the format to the selection; click again to remove it
- **With nothing selected**: inserts the syntax and puts the cursor in the middle so you can type
- Hover over a button to see its description and shortcut
- To hide the toolbar, click the hide button at its right end, or turn off “Show formatting toolbar” in the Theme panel
- **Customize the toolbar**: choose “Customize formatting toolbar…” in the Theme panel (on a phone: “⋯” at the top right → “Theme, language, and font size”) or in the command palette. Drag the handle on the left or use the up and down buttons to change the order, clear a checkbox to hide a button, and add, move, or delete dividers. You can also add indent, decrease indent, and internal link to the desktop toolbar. Changes apply immediately, desktop and phone have separate layouts, and they are kept only on this device. “Reset to default” restores the original layout

### 6.3 Common editing actions

- Undo / redo: `Ctrl+Z` / `Ctrl+Shift+Z`
- Bold / italic / link: `Ctrl+B` / `Ctrl+I` / `Ctrl+K`
- Check off a task: `Ctrl+Enter`, or click the checkbox in live preview
- Find and replace: `Ctrl+F` / `Ctrl+H`
- Lists continue automatically, `Tab` indents, and brackets and `**` are paired automatically
- Input methods for Chinese, Japanese, and Korean work without interruptions or lost characters

### 6.4 Supported Obsidian syntax

| Syntax | Example |
|---|---|
| Wikilinks | `[[Note]]`, `[[Note#Heading]]`, `[[Note#^block-id]]`, `[[Note\|display text]]` |
| Tags (click to search) | `#reading`, `#project/MD-Editor` |
| Task list | `- [ ] to do`, `- [x] done` |
| Highlight | `==important==` |
| Comment (hidden in reading mode) | `%%comment%%` |
| Callout (foldable) | `> [!note]- Title` |
| Footnote | `[^1]` |
| Math | `$E=mc^2$`, `$$...$$` |
| Mermaid diagram | ` ```mermaid ` |
| Code block (highlighted) | ` ```python ` |
| Block ID | `Paragraph text ^abc123` |
| Table | Click a cell in live preview to edit it |
| YAML properties | The `---` block at the start of the file, shown as a read-only properties panel |

Syntax that is **kept as is and not run**: Dataview queries (shown as “runs only in Obsidian”), Templater’s `<% %>`, and inline fields such as `field:: value`. MD-Editor never changes them.

### 6.5 Properties (frontmatter)

- In live preview, the YAML at the start of a file appears as a **read-only** properties panel
- To change properties, click “**Edit in source mode**” on the panel and edit the text directly
- MD-Editor never adds properties on its own and never reformats your YAML

---

## 7. Saving, offline use, and conflicts

### 7.1 Safety status (far left of the status bar)

It always tells you whether this note is safely saved to Google Drive:

| Shown | Meaning | What to do |
|---|---|---|
| ✓ Saved 10:12 | Saved to Google Drive | Nothing |
| ⟳ Saving… | Uploading | Wait a moment |
| Offline: changes are kept on this computer… | No network; changes are kept in the browser | They upload automatically when you are back online |
| Save failed (retrying in N s) | The upload failed and will be retried | If it keeps failing, check your network |
| ⚠ Conflict: autosave paused | Another device also changed this note | See 7.3 |
| 🔒 Read-only, nothing is written to Drive | Read-only mode, or this note can only be read | — |

### 7.2 Autosave

- Saves **1 second** after you stop typing, and at most every 5 seconds while you keep typing
- To save right away: `Ctrl+S`
- If you close the tab with unsaved changes, the browser shows a warning. “●” also appears before the title of the browser tab
- Every change is also kept as a draft in the browser right away, so **a crash or closing the tab by accident does not lose your work**
- When you open MD-Editor again and some drafts have not been uploaded, the home page says that notes have “changes that are not uploaded”. You can upload or discard them

### 7.3 Handling conflicts

A conflict happens when Obsidian on your phone or computer changes the same note while you edit it in MD-Editor:

- **You have not typed anything** → it switches to the newer version on Drive and shows a short message
- **You also made changes** → autosave pauses and the conflict dialog shows the differences side by side. Choose one of three:

| Option | Result |
|---|---|
| **Keep my version** | Your version replaces the one on Drive (you can still recover the replaced version from the “version history” in Drive) |
| **Keep the version on Drive** | Your changes are dropped and the version on Drive is used |
| **Merge manually** | Opens a merge editor where you choose part by part or edit directly. Background colors show which side each part came from |

Until you choose, **neither version is overwritten**.

### 7.4 Protection against accidental clearing

If saving would make a note empty, or remove more than 80% of its content at once, MD-Editor pauses autosave and asks you to confirm.

### 7.5 Restoring an older version from Google Drive

If the content was damaged by mistake:

1. Command palette (`Ctrl+P`) → “**Open this note in Google Drive (with version history)**”
2. In Drive, right-click the file → “File information” → “**Manage versions**”, then download or restore any older version

### 7.6 Working with sync tools

- Syncing your vault with Google Drive for desktop on a computer, or FolderSync on a phone, works fine. MD-Editor always updates files in place, so sync tools see only “file changed” and no copies are created
- **We recommend setting FolderSync’s conflict handling to “keep both” or “ask”**, not “always overwrite remote”

---

## 8. Links, search, and browsing a vault

### 8.1 Wikilinks

- **Insert a link**: type `[[` to get a list of notes, type a few letters to filter it, and press Enter to insert
  - In the list, type `#` for headings, `^` for blocks, and `|` for display text
  - `aliases` in a note’s frontmatter are listed too
  - The link format (shortest path, relative path, wikilink or Markdown link) follows your Obsidian settings
- **Open a link**: `Ctrl`+click opens it in a new tab. Links to a heading or block scroll to that place
- **Link preview**: hold `Ctrl` and hover over a link to see a preview of the note
- **Notes that do not exist yet**: these links look faint. Clicking one opens a new note, and **the file is created on Drive only when you type the first character**. If you close it without typing, no empty file is left behind
  - Before creating the file, the location is checked on Drive once more. If the folder is not in this vault, is `.obsidian` or a hidden folder, has a duplicate with the same name, or was renamed or moved, the note is not created and your text stays on screen

### 8.2 Backlinks (right sidebar)

- **Linked mentions**: all notes that link to this one, with context. Click to go there
- **Unlinked mentions**: notes that mention this note’s title without a link. Whether to add a link is up to you

### 8.3 Quick switcher (`Ctrl+O`)

Find notes by name, path, or alias, with recently opened notes first. If nothing matches, press Enter to open a new note (the file is created only when you type).

### 8.4 Full-text search (`Ctrl+Shift+F`)

Searches the content of all notes and shows each note’s name and matching text with the keyword highlighted. Advanced syntax:

| Syntax | Example |
|---|---|
| Tag | `tag:#reading` |
| Folder | `path:projects` |
| Exact phrase | `"exact phrase"` |

### 8.5 File tree (left sidebar)

- Shows the vault’s folders and highlights the open note
- Hover over a file to see its full path and when it was last modified
- Right-click menu: **new note**, **new folder**, **Show in Google Drive**
- File names have some limits (they cannot contain `\ / : * ? " < > | # ^ [ ]`, cannot start with `.`, and so on) to avoid problems on Windows, on phones, or in Obsidian. You also cannot create a file if the same folder already has one with that name (even if only upper/lower case differs)
- If Drive has two folders with the same name in the same place, the file tree shows them as one, but you cannot create notes or folders inside (it is unclear which one to use). Combine them in Drive or Obsidian first

### 8.6 Tabs

- Open several notes at once, and drag tabs to reorder them
- Switch: `Ctrl+Alt+→` / `Ctrl+Alt+←`. Close: `Ctrl+Alt+W` or middle-click
- **Right-click a tab**: close, close other tabs, close tabs to the right, copy note path (starting from the vault folder, without the extension, for example `Inbox/Shopping list`), show in file tree
- Previous / next note (browsing history): `Alt+←` / `Alt+→`
- Your tabs are restored when you open MD-Editor again

### 8.7 Switching vaults

Command palette → “**Switch vault**” lists your recent vaults:

- **Add a vault**: choose it with “Open vault…” on the home page, or open any note in it from Google Drive. It is added to the list automatically
- **Remove from the list**: also clears that vault’s index and settings on this computer. Nothing on Google Drive is touched. To remove the vault that is open now, switch to another vault or go home first

---

## 9. Images and attachments

- **Display**: `![[image.png]]`, `![[image.png|300]]` (sets the width), `![](path/image.png)`, and images from web addresses
- **Embed other notes**: `![[Other note]]` and `![[Other note#Heading]]` appear in a read-only frame. Click to open the original
- **PDF, audio, video**: `![[file.pdf]]` opens in the browser’s built-in viewer; audio and video play directly
- **Paste or drag images**:
  - Paste from the clipboard, or drag files from your file manager into the editor (“Drop to insert attachments” appears)
  - Images are uploaded to the **attachment folder** set in Obsidian and named `Pasted image YYYYMMDDHHMMSS.png`. If the name is taken, “ 1”, “ 2”, and so on is added
  - If a dragged file’s name does not suit all devices, it is adjusted: characters that are not allowed become “-”, names reserved by Windows (such as `CON.png`) become `CON_.png`, and very long names are shortened (the extension is kept)
  - If the attachment folder does not exist, you are asked before it is created
  - Dropping a file outside the note does not make the browser open it

---

## 10. Daily notes, templates, and bookmarks

These features read your Obsidian settings. Use them from the command palette (`Ctrl+P`):

| Feature | Command | Details |
|---|---|---|
| Today’s daily note | “Daily note: open today’s note” | Uses the folder and date format of Obsidian’s Daily notes plugin. **If today’s note does not exist, it is not created automatically**; create it in Obsidian (this avoids duplicates if your phone creates it at the same time) |
| Earlier and later daily notes | “Daily note: previous note”, “Daily note: next note” | Opens the previous or next existing daily note |
| Insert a template | “Template: insert template” | Lists the notes in your template folder and inserts one at the cursor. Supports `{{title}}`, `{{date}}`, `{{time}}`, `{{date:YYYY-MM-DD}}`, and more |
| Bookmarks | “Bookmarks” tab in the left sidebar | Shows your Obsidian bookmarks (notes, folders, groups, searches, web addresses). **View only**: add or delete them in Obsidian |

---

## 11. Appearance and interface settings

Click the “**Theme**” button in the title bar to open the Theme panel:

| Setting | Details |
|---|---|
| Light or dark | System / Light / Dark |
| Language | 繁體中文, English, 日本語, 한국어. The first time, it follows your browser’s language (English if it is none of these). Changing the language saves your note first and then reloads the page. Your notes are never translated or changed |
| Note font size | 12–28px, with `A−`, a slider, `A+`, and reset |
| Interface font size | 12–20px (sidebars, menus, toolbar, status bar) |
| Readable line length | When on, notes have a comfortable maximum width. When off, they use the full width (good for wide tables) |
| Show formatting toolbar | Hides the toolbar on desktop |
| Customize formatting toolbar | Button order, visibility, and dividers (see 6.2) |
| Open notes in reading mode on phones | Starts in reading mode on phones (see 12) |

Also:

- **Focus mode** (`Ctrl+Alt+F`): shows only the note and hides the title bar, sidebars, toolbar, and status bar. The safety status and a “Leave focus mode” button stay at the top right
- You can also change the language on the home page, at the top right of the user guide, or with “Language…” in the command palette
- **Support**: the coffee-cup button “Buy me a coffee” on the home page, in the user guide, and in the editor’s title bar opens the support page in a new tab (on phones it is in the “⋯” menu). Every feature works the same whether or not you support the project
- These settings are **kept only in this device’s browser** and are never written to your vault, so your phone and computer can differ
- To zoom the whole page, use the browser’s own `Ctrl++` / `Ctrl+-`

---

## 12. Using MD-Editor on a phone

On screens up to 768px wide, the interface adapts:

- **Reading mode first**: existing notes open in reading mode. Tap “**Edit**” at the bottom right to edit, which prevents accidental changes. You can turn this off in the Theme panel
- **Toolbar above the keyboard**: while you type, the formatting toolbar sits above the on-screen keyboard and can be swiped sideways. It also has indent and decrease indent, the `[[` internal link, and “Hide keyboard”
- **Sidebars are drawers**: tap `≡` at the top left to open the file tree, and swipe it away to close it (with a keyboard on a tablet, `Esc` works too)
- **Title bar**: shows the current note’s name; tap it to list open notes. The “⋯” menu has home, theme and language, command palette, sign out, and the support link
- **Open a note quickly**: use the search button in the title bar (phones have no `Ctrl+O`)
- **Status bar**: shows only the safety status. Tap ⓘ for the vault, character count, and indexing progress

> [!warning]
> Keyboards behave differently on iPhone and Android. If you run into problems, such as the keyboard covering the toolbar, please tell your administrator.

---

## 13. Safety and privacy

### 13.1 What MD-Editor promises about your vault

- **It writes only** the note you are editing, notes or folders you ask it to create, and attachments you add
- **It never touches** the `.obsidian` settings folder (read-only)
- **It never deletes, moves, or renames** any file (the code has no such features)
- **It creates no app files in your vault**. The app’s settings, index, and drafts stay in your browser
- **It never changes content on its own**: it adds no properties, fixes no syntax, and reformats nothing. Saving keeps the original encoding, line endings, and final newline
- Opening, browsing, searching, and indexing are **completely read-only**
- Notes travel only between your browser and Google Drive. **They do not pass through any other server**, and there is no tracking or advertising

### 13.2 Activity log

**Every write** MD-Editor makes to Google Drive is recorded (time, file, action, and size change). See it with the command palette → “**Open activity log**”. It also links to each file’s version history in Drive.

### 13.3 Read-only mode

Command palette → “**Turn on read-only mode**”: all notes can be viewed but not changed, and the status bar shows “Read-only, nothing is written to Drive”. It is a good way to check that your notes look right when you first start.

### 13.4 On someone else’s computer or a public computer

- **Public computer mode**: under “This computer” on the home page, check “**This is a public computer**”. Note content, the index, the activity log, recent vaults, and tabs are then kept only in memory or in this tab, and are cleared when you close it (changes that have not been uploaded are still kept until they are)
- **When you finish, always** click “**Sign out and clear local data**” (on the home page or in the editor)
  - It revokes access and clears MD-Editor’s data on this computer
  - Before clearing, it lists drafts that have not been uploaded so you can confirm
  - If you signed in more than an hour ago (and the sign-in expired), Google does not accept the request to revoke access. Local data is still cleared, and the home page reminds you to remove access yourself as described in 13.5
  - **You are not signed out of Google itself**, so remember to do that separately

### 13.5 Stop using MD-Editor and revoke access

Go to [Google Account → Third-party apps and services](https://myaccount.google.com/connections), find the app’s name, and click “Delete all connections” to remove MD-Editor’s access to your Google Drive.

---

## 14. What MD-Editor does not do (use Obsidian instead)

To avoid interfering with Obsidian and your vault, these features are left out on purpose:

| Not available | Why |
|---|---|
| Deleting files or folders | Sync tools would remove them from your computer and phone too, and links would break |
| Renaming or moving notes | Only renaming in Obsidian updates all links automatically |
| Editing in the properties panel | It is hard to write YAML back without changing its formatting. Edit the text in source mode instead |
| Creating daily notes automatically | Your phone might create one at the same time, causing duplicates |
| Adding or deleting bookmarks | Bookmarks are stored in `.obsidian`, which MD-Editor never writes to |
| Running Dataview, Templater, or community plugins | Only the original text is shown |
| Opening Canvas, editing Excalidraw | Not supported |
| Real-time co-editing | Simultaneous changes are handled with conflict detection |
| Google Docs, Sheets, and similar formats | Only `.md` notes are supported |

---

## 15. Keyboard shortcuts

Press `Ctrl+/` in MD-Editor to see this list at any time. On a Mac, use `Cmd` instead of `Ctrl`.

### Open and search

| Shortcut | Action |
|---|---|
| `Ctrl+O` | Quick switcher: open a note by name |
| `Ctrl+P` | Command palette: find any feature |
| `Ctrl+Shift+F` | Search the whole vault |
| `Ctrl+F` / `Ctrl+H` | Find and replace in this note |
| `Ctrl`+click a link | Open the link (in a new tab); click a tag to search for it |
| `Alt+←` / `Alt+→` | Previous / next note (browsing history) |

### Edit

| Shortcut | Action |
|---|---|
| `Ctrl+S` | Save to Drive now (it normally saves automatically) |
| `Ctrl+B` / `Ctrl+I` | Bold / italic |
| `Ctrl+K` | Insert link |
| `Ctrl+Enter` | Check or uncheck a task |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `[[` | Link to another note (type a name for suggestions) |

### View

| Shortcut | Action |
|---|---|
| `Ctrl+E` | Toggle live preview and source mode |
| `Ctrl+Shift+E` | Toggle reading mode |
| `Ctrl+\` | Collapse or expand the left sidebar |
| `Ctrl+Alt+F` | Focus mode: show only the note (press again to go back) |
| `Ctrl+/` | Show the list of shortcuts |

### Tabs

| Shortcut | Action |
|---|---|
| `Ctrl+Alt+→` / `Ctrl+Alt+←` | Next / previous tab |
| `Ctrl+Alt+W` | Close tab (browsers reserve `Ctrl+W`) |

---

## 16. FAQ

### Q: Sign-in shows “Access blocked” or says the app is being tested
This account is not on the test users list yet. Ask your administrator to add it as described in chapter 2. Also make sure you signed in with the account that was added (it is easy to pick the wrong one if you have several).

### Q: MD-Editor is not under “Open with” in Google Drive
1. Sign in on the app’s home page and grant access once
2. Reload the Google Drive page
3. Make sure you right-clicked a `.md` file
4. Still missing: ask your administrator to check that your account was also added as a test user in the Marketplace SDK (2.1, step 5)
5. In the meantime, use “Open note…” on the home page

### Q: After a few days I had to sign in and grant access again
In testing mode, access expires after about 7 days. Just agree again. Your notes and settings are not affected.

### Q: Drive’s “New” menu has no entry for a new MD-Editor note
That works only after the app is publicly listed. For now, right-click in MD-Editor’s file tree and choose the new note command.

### Q: What do I do when I see “Conflict” while editing?
See 7.3. If you are not sure, choose “Merge manually”, where you can see both versions.

### Q: Obsidian does not show what I changed in MD-Editor
MD-Editor only saves to Google Drive. Your computer or phone needs a sync tool (such as Google Drive for desktop or FolderSync) to bring the files down. Check that the status bar says “Saved”, then check your sync tool.

### Q: A note opens as read-only and I cannot edit it
Possible reasons:
- Read-only mode is on (command palette → “Turn off read-only mode”)
- The file is not UTF-8 text
- The file is in the `.obsidian` folder (always read-only)
- The same note is being edited in another tab of this browser
- You have only “Viewer” access to the file (in a shared vault)

### Q: My settings (font size, theme, language) are gone on another computer
Settings are kept only in each device’s browser and do not sync. This is so that no files are left in your vault.

### Q: I found a bug, or a note looks wrong
1. First restore the note from Drive’s version history (see 7.5)
2. Open the activity log (13.2) to see which files MD-Editor wrote
3. Tell your administrator what happened
