# Self-hosting guide: set up your own MD-Editor from scratch

This guide walks you through putting MD-Editor on your own web address and completing the setup on Google’s side. You do not need to write code; just follow the steps.

- Based on: official Google and Cloudflare documentation as of December 2026. Both consoles change over time, so button names and positions may differ slightly
- Other languages: [繁體中文](../架站說明.md), [日本語](../ja/self-hosting.md), [한국어](../ko/self-hosting.md)
- Replace `https://YOUR-ADDRESS` in this guide with your own address, for example `https://my-notes-editor.pages.dev`

## Contents

1. [What you will do](#1-what-you-will-do)
2. [Get the code](#2-get-the-code)
3. [Deploy once to get your address](#3-deploy-once-to-get-your-address)
4. [Google setup: choose a mode](#4-google-setup-choose-a-mode)
5. [Google setup A: personal mode (only you)](#5-google-setup-a-personal-mode-only-you)
6. [Google setup B: external testing mode (you and friends)](#6-google-setup-b-external-testing-mode-you-and-friends)
7. [Add the client ID to your site](#7-add-the-client-id-to-your-site)
8. [Show MD-Editor in Google Drive’s right-click menu](#8-show-md-editor-in-google-drives-right-click-menu)
9. [Final checks](#9-final-checks)
10. [Run it on your own computer (for development)](#10-run-it-on-your-own-computer-for-development)
11. [Update, change the address, or shut down](#11-update-change-the-address-or-shut-down)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. What you will do

MD-Editor is a front-end-only web page. There is no back-end server and no database. Notes travel only between the user’s browser and Google Drive.

You need two things:

| Item | Purpose | Cost |
|---|---|---|
| **Web hosting** | Holds the built web files. This guide uses Cloudflare Pages and also lists the requirements for other hosts | The free plan is enough for personal use |
| **Google OAuth client ID** | Lets your site ask for Google sign-in and access to Drive | Usually free for personal use |

Overview:

```
Get the code → deploy once to get your address → use the address to get a client ID from Google
             → add the client ID to your site and redeploy → set up Drive’s right-click menu → done
```

> [!IMPORTANT]
> Why do you need your own? A client ID is tied to a web address. Someone else’s client ID does not work on your address, so everyone who hosts the app needs their own.

> [!NOTE]
> You only need the **client ID**. It appears in the web page’s code and is not a secret.
> Google also gives you a **client secret, which this project never uses**. Do not put it in any setting or commit it to GitHub.

---

## 2. Get the code

Choose one:

- **Fork (recommended)**: click “Fork” at the top right of the project page on GitHub to copy it to your account. Updating is easy, and it can deploy automatically
- **Download**: click “Code → Download ZIP” and unzip it. Suits deploying with commands (section 3.2)

---

## 3. Deploy once to get your address

You have no client ID yet, so the site will open but you cannot sign in. That is expected. The point of deploying now is to fix your address.

### 3.1 Option 1: Cloudflare Pages connected to GitHub (recommended)

1. Create an account and sign in to [Cloudflare](https://dash.cloudflare.com/)
2. Go to “**Workers & Pages**” → “**Create application**”
3. At the bottom of the page, find the link to **Pages** (“Get started” or “Continue to Pages”) and choose “**Import an existing Git repository**”

   > **Note**: Cloudflare now steers new projects toward **Workers** by default. Make sure you choose **Pages**: this project’s `_redirects` and `_headers` are written for Pages, and deploying with Workers needs extra configuration.

4. Choose GitHub, authorize it, select your fork, and click “**Begin setup**”
5. Fill in the build settings:

   | Field | Value |
   |---|---|
   | Project name | Your choice; it becomes the address `https://<name>.pages.dev` |
   | Production branch | `main` |
   | Framework preset | None |
   | Build command | `npm run build` |
   | Build output directory | `dist` |

6. Click “**Save and Deploy**” and wait for the build to finish
7. Write down the production address, for example `https://my-notes-editor.pages.dev`. If the name is taken, Cloudflare adds random characters, so **use the address it actually shows**

If the build fails and mentions the Node version, go to “Settings → Variables and Secrets” and add `NODE_VERSION` = `22.12.0` or newer.

### 3.2 Option 2: upload with commands (without connecting GitHub)

Requires [Node.js](https://nodejs.org/) 22.12 or later. In the project folder, run:

```bash
npm ci
npm run build
npx wrangler login
npx wrangler pages project create
npx wrangler pages deploy dist
```

- The first time, a browser opens for you to sign in to Cloudflare, and you are asked for a project name and production branch (enter `main`)
- A project created this way cannot be connected to GitHub later. To switch, create a new project

### 3.3 Other hosts

Any static web host works if it meets three requirements:

1. **HTTPS** (required for Google sign-in)
2. **Every address without a matching file returns `index.html` with status 200**. This app uses paths such as `/open`, `/v/...`, and `/auth/callback`, and sign-in fails without this setting
3. **The security headers are applied**: they are in `public/_headers`. If your host does not support that file, set the same headers on your server

The site must be at the root of a domain, not in a subpath (such as `example.com/editor/`). This is why GitHub Pages project sites (`account.github.io/project`) are not suitable.

---

## 4. Google setup: choose a mode

| | A. Personal mode | B. External testing mode |
|---|---|---|
| Who can sign in | **Only the Google account that created it** | Accounts on a list, up to 100 |
| Google review | Not needed | Not needed |
| “Google hasn’t verified this app” warning | No | Yes; click “Continue” |
| Granting access again | No 7-day limit | **Needed every 7 days** |
| Switching to the other later | Not possible; create a new Google Cloud project | Cannot be changed to personal mode |
| Good for | Only you | Several accounts of your own, or friends |

- Only one account will use it → follow [section 5](#5-google-setup-a-personal-mode-only-you)
- Other accounts will use it → follow [section 6](#6-google-setup-b-external-testing-mode-you-and-friends)

> [!NOTE]
> B is what this project used and verified during development. A is a newer Google feature; its rules here come from the official documentation, and **this project has not fully tested it in practice**. If A gives you trouble, use B.

> [!CAUTION]
> We do not recommend opening the app to the general public. MD-Editor needs permission to read and write the whole Drive (`drive`), which Google classifies as a “restricted scope”. Offering it publicly requires Google verification and possibly a third-party security assessment.

---

## 5. Google setup A: personal mode (only you)

1. Sign in with **the Google account that holds your notes** and open the [personal mode setup page](https://console.cloud.google.com/auth/overview/personal)
2. Project: a new one is created automatically if you have none, or choose “Create a new project” to name it yourself
3. For Application type, choose “**Web application**”
4. Under **Authorized redirect URIs**, add:

   ```
   https://YOUR-ADDRESS/auth/callback
   ```

5. If there is an **Authorized JavaScript origins** field, add:

   ```
   https://YOUR-ADDRESS
   ```

   If this page has no such field, go to “Google Auth Platform → Clients” after creating the client, open it, and add the value there. **This is required**: it is used when you sign in again while editing
6. Do not check “Use this client for an AI-powered agent”
7. Agree to the terms of service, click “Continue”, and copy the **Client ID**
8. Enable the Drive API: make sure the same project is selected at the top, open the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), and click “**Enable**”

Continue with [section 7](#7-add-the-client-id-to-your-site).

---

## 6. Google setup B: external testing mode (you and friends)

### 6.1 Create a project and enable the Drive API

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and sign in to your Google account
2. In the project menu at the top, choose “**New project**”, give it a name (for example `my-md-editor`), and switch to it once it is created
3. Open the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and click “**Enable**”

### 6.2 Set up the consent screen

1. In the left menu, go to “**Google Auth Platform**” → “**Get started**”
2. Fill in:

   | Field | Value |
   |---|---|
   | App name | Your choice; shown at sign-in |
   | User support email | Your Gmail address. **People who sign in may be able to see it**; if that matters to you, create the project with a different account |
   | Audience | **External** |
   | Contact information | Your email, which Google uses for notices |

3. Agree to the user data policy and click “Create”

### 6.3 Add the scopes

1. “Google Auth Platform” → “**Data Access**” → “Add or remove scopes”
2. Add these two (if they are not in the list, paste them under “Manually add scopes” at the bottom):

   ```
   https://www.googleapis.com/auth/drive
   https://www.googleapis.com/auth/drive.install
   ```

3. Click “Update”, then “Save”

| Scope | Why it is needed |
|---|---|
| `drive` | Reads the notes in the whole vault for the file tree, search, and backlinks, and saves the notes you edit |
| `drive.install` | Lets the app appear under “Open with” in Drive’s right-click menu |

### 6.4 Add test users

1. “Google Auth Platform” → “**Audience**”
2. Make sure the publishing status is “**Testing**”
3. Under “Test users”, click “Add users”, enter the Gmail addresses, and save. **Add your own account too**

### 6.5 Create the client ID

1. “Google Auth Platform” → “**Clients**” → “Create client”
2. For Application type, choose “**Web application**”, and name it as you like
3. Enter the addresses:

   | Field | Value to add |
   |---|---|
   | Authorized JavaScript origins | `https://YOUR-ADDRESS` |
   | Authorized redirect URIs | `https://YOUR-ADDRESS/auth/callback` |

   To develop on your own computer, also add `http://localhost:5173` and `http://localhost:5173/auth/callback`

4. Click “Create” and copy the **client ID**, which looks like `numbers-letters.apps.googleusercontent.com`

> [!IMPORTANT]
> The addresses must match exactly: the JavaScript origin **must not end with `/`**, and the redirect URI must end with exactly `/auth/callback`. Changes may take a few minutes to take effect.

---

## 7. Add the client ID to your site

The client ID is written into the web page **at build time**, so you **must redeploy** after setting it.

### With Cloudflare Pages connected to GitHub (3.1)

1. Open your Pages project → “**Settings**” → “**Variables and Secrets**”
2. Add a variable in the Production environment:

   | Name | Value |
   |---|---|
   | `VITE_GOOGLE_CLIENT_ID` | The client ID you copied |

   Plain text (Text) is fine for the type
3. Go to “**Deployments**” and choose “**Retry deployment**” on the latest one to rebuild

### With commands (3.2)

Copy `.env.example` to `.env.local` and enter your client ID:

```
VITE_GOOGLE_CLIENT_ID=your-client-id
```

Then rebuild and upload:

```bash
npm run build
npx wrangler pages deploy dist
```

`.env.local` is already in `.gitignore`, so it will not be committed.

### Try signing in

Open `https://YOUR-ADDRESS` and click “Sign in with Google”. In mode B you will see “Google hasn’t verified this app”; click “Continue” (or “Advanced” → “Go to …”). This is fine because it is your own site.

After signing in, “Open vault…” and “Open note…” work on the home page. **The app is usable from here on.** The next section adds it to Drive’s right-click menu.

---

## 8. Show MD-Editor in Google Drive’s right-click menu

### 8.1 Set up Drive UI integration

1. In the Google Cloud Console, make sure the same project is selected
2. “**APIs & Services**” → “**Enabled APIs & services**” → click “**Google Drive API**” → “**Drive UI integration**” tab
3. Fill in:

   | Field | Value |
   |---|---|
   | Application name | For example `MD-Editor`; shown in the right-click menu |
   | Short and long description | Your own text |
   | Application icons | Upload `icon-16.png`, `icon-32.png`, `icon-64.png`, `icon-128.png`, and `icon-256.png` from `public/icons/` |
   | Open URL | `https://YOUR-ADDRESS/open` |
   | Default MIME types | `text/markdown`, `text/x-markdown` |
   | Default file extensions | `md` |

4. **Do not check** the option that shows the OAuth consent screen automatically (Google has discontinued it)
5. Click “**Submit**”

Icons can take up to 24 hours to appear. `localhost` is not accepted here; you must use your production address.

### 8.2 Grant access

1. Open your site and sign in once (if you are already signed in, use “Sign out and clear local data” first and sign in again so the new settings apply)
2. Agree to **all** permissions on the permission screen
3. Reload [Google Drive](https://drive.google.com/), right-click a `.md` file → “**Open with**”, and you should see your app

If you see it, skip 8.3.

### 8.3 Still not there: set up the Marketplace SDK

During development, this project did both 8.1 and this step, and did not test separately whether this one is always needed. Do it only if the app is still missing after 8.2:

1. In the same project, enable the “**Google Workspace Marketplace SDK**” (the **SDK**, not the similarly named Marketplace API)
2. Open its “**App Configuration**”:

   | Field | Choice |
   |---|---|
   | App visibility | Public, with “Unlisted” checked. Personal Gmail accounts can only choose Public; **you cannot change it after saving** |
   | Installation settings | Individual + admin install |
   | App integrations | Check the Drive app |
   | OAuth scopes | The same two as in 6.3 |

3. Fill in the required fields and **only save the draft. Do not submit it for review or publish it**
4. If there is a “Test users” field, add the accounts that will use the app
5. Repeat 8.2

### 8.4 Known limitation

MD-Editor **does not** appear in Drive’s “New → More” menu at the top left. In our tests, configuring “Creating files” had no effect; it probably requires a published Marketplace listing. To create notes, use MD-Editor’s file tree.

---

## 9. Final checks

**Do not start with your real notes.** Create a test folder in Google Drive, put a subfolder named `.obsidian` and a few `.md` files in it, and go through this list:

- [ ] You can sign in on the home page, and “Open vault…” shows the test folder marked as a vault
- [ ] Open a note and type a few words; the status bar changes to “Saved”
- [ ] The file’s content is updated in Google Drive
- [ ] Right-clicking a `.md` file lets you open it with MD-Editor
- [ ] Reloading `https://YOUR-ADDRESS/help` shows the user guide (this confirms the address setting from section 3.3)

Before real use, right-click your vault folder in Drive → “Download” to keep a backup. For how to use the app, see the [user guide](user-guide.md).

---

## 10. Run it on your own computer (for development)

Requires Node.js 22.12 or later.

1. In your Google client settings, add `http://localhost:5173` and `http://localhost:5173/auth/callback` (see 6.5)
2. Copy `.env.example` to `.env.local` and enter your client ID
3. Run:

```bash
npm ci
npm run dev
```

4. Open http://localhost:5173

The port is fixed at 5173 because it must match the address registered with Google. Drive’s right-click menu can only point to your production address, so it cannot be tested locally.

Other commands:

| Command | Purpose |
|---|---|
| `npm run check` | Type checking |
| `npm test` | Run the tests |
| `npm run build` | Build into `dist/` |

---

## 11. Update, change the address, or shut down

**Update**

- Connected to GitHub: click “Sync fork” in your fork; Cloudflare redeploys automatically
- Uploaded with commands: download the new code, keep your `.env.local`, then rebuild and upload

**Change the address or use your own domain**

1. Add the domain under “Custom domains” in your Cloudflare Pages project
2. In your Google client settings, add the JavaScript origin and redirect URI for the new address
3. Update the “Open URL” in Drive UI integration

Drafts that have not been uploaded stay in the browser under the old address, so make sure every note says “Saved” before you switch.

**Interface language and support link**

- The interface is available in Traditional Chinese, English, Japanese, and Korean, and follows the browser’s language. No setup is needed
- The coffee-cup button on the home page, in the user guide, and in the editor’s title bar links to the original author’s support page. To use your own link or hide it, edit `src/ui/sponsor.ts` and redeploy

**Shut down**

1. Each user removes access at [third-party connections in their Google Account](https://myaccount.google.com/connections)
2. Delete the Cloudflare Pages project and the Google Cloud project

Notes in Google Drive are not affected.

---

## 12. Troubleshooting

| Message or problem | Cause and fix |
|---|---|
| `VITE_GOOGLE_CLIENT_ID is not set` | The variable is missing, or you did not redeploy after setting it (section 7) |
| `redirect_uri_mismatch` | The redirect URI does not match. It must be `https://YOUR-ADDRESS/auth/callback`, with no extra `/` and not `http` |
| `origin_mismatch` | The JavaScript origin is missing or ends with `/` |
| `access_denied`, “Access blocked”, or a message that the app is being tested | Mode B: this account is not on the test users list (6.4) |
| `client_user_mismatch` | Mode A: you signed in with an account other than the one that created the project |
| `invalid_client` | The client ID is wrong or incomplete, or you pasted the client secret |
| Sign-in works but reading Drive fails (403) | The Google Drive API is not enabled, or is enabled in another project. Wait a few minutes if you just enabled it |
| After sign-in, a message says access was not granted | A permission was left unchecked. Sign in again and check all of them |
| 404 after sign-in | The host does not send all addresses to `index.html` (3.3, item 2) |
| Cannot sign in on a Cloudflare preview address (`xxxx.project.pages.dev`) | Preview addresses are not registered with Google. Use the production address |
| You must grant access again every few days | Normal in mode B (7 days) |
| A work or school account cannot grant access | The administrator may block unreviewed apps. Ask them, or use a personal account |
| The app is missing from the right-click menu | Check in order: Drive UI integration was submitted, you signed in again and agreed to all permissions, Drive was reloaded, and you right-clicked a `.md` file. Finally, try 8.3 |

### Official documentation

- Google: [Get started with Google Auth Platform (including personal mode)](https://support.google.com/cloud/answer/15544987), [Manage app audience (test users, 7-day limit)](https://support.google.com/cloud/answer/15549945), [Manage OAuth clients](https://support.google.com/cloud/answer/15549257), [Configure a Drive UI integration](https://developers.google.com/workspace/drive/api/guides/enable-sdk), [Marketplace SDK configuration](https://developers.google.com/workspace/marketplace/enable-configure-sdk)
- Cloudflare: [Git integration for Pages](https://developers.cloudflare.com/pages/get-started/git-integration/), [Direct upload](https://developers.cloudflare.com/pages/get-started/direct-upload/), [Build image versions](https://developers.cloudflare.com/pages/configuration/build-image/)
