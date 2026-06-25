# DevHub

**A local-first developer hub for Windows — your projects, files, links, notes, and credentials in one place, reachable in a couple of keystrokes.**

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL%203.0-blue.svg)](LICENSE)
![Platform: Windows x64](https://img.shields.io/badge/Platform-Windows%20x64-0078D6)

![DevHub main window — sidebar with project groups, a project's resources grouped by type, and the resource detail panel](docs/screenshots/hero.png)

DevHub keeps everything that belongs to a project — the files, the links, the
notes, the credentials — organized together, and lets you jump to any of it from
anywhere with a global hotkey. Everything lives in a single local SQLite database:
**no account, no cloud sync, no telemetry**. It runs quietly in the system tray
and integrates with Windows Explorer so files you work with land in the right
project automatically.

---

## Table of contents

- [Features at a glance](#features-at-a-glance)
- [Installation](#installation)
- [App shell & navigation](#app-shell--navigation)
- [Groups & projects](#groups--projects)
- [Resources & resource types](#resources--resource-types)
- [Tags](#tags)
- [Quick-search overlay](#quick-search-overlay)
- [File watcher](#file-watcher)
- [Windows Explorer integration & file tracking](#windows-explorer-integration--file-tracking)
- [System tray](#system-tray)
- [Skins](#skins)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Settings reference](#settings-reference)
- [Backup & restore](#backup--restore)
- [Onboarding tutorial](#onboarding-tutorial)
- [Building from source](#building-from-source)
- [Contributing & security](#contributing--security)
- [License](#license)

---

## Features at a glance

- **[Projects & groups](#groups--projects)** — organize projects into groups, mark favourites, reorder freely, and color-code everything.
- **[Resources](#resources--resource-types)** — attach files, links, rich-text/Markdown notes, credentials, and your own custom resource types; pin and favourite what you use most.
- **[Tags](#tags)** — tag resources, projects, and groups; sort tags into categories; explore usage stats and relationships.
- **[Quick-search overlay](#quick-search-overlay)** — a global hotkey opens a search overlay to jump to anything without leaving what you're doing.
- **[File watcher](#file-watcher)** — point DevHub at folders and have new files auto-added to the right project by extension, with dry-run, ignore patterns, and move/missing detection.
- **[Explorer integration](#windows-explorer-integration--file-tracking)** — an *Edit in DevHub* right-click entry, plus NTFS File-ID tracking that follows files when they move or get renamed.
- **[System tray](#system-tray)** — runs in the tray with optional launch-on-login.
- **[Skins](#skins)** — five visual themes, from a slate-dark default to warm paper and parchment.
- **[Backup](#backup--restore)** — export and import your whole workspace as JSON.
- **[Onboarding tutorial](#onboarding-tutorial)** — a first-run guided workspace you can restore or remove anytime.

---

## Installation

DevHub targets **Windows 10 / 11 (64-bit)**. It relies on Windows-specific
features — NTFS File IDs for move tracking, the Explorer context menu, and the
system tray.

1. Download the latest installer (`DevHub-Setup-x.y.z.exe`) from the
   [**Releases**](https://github.com/BrunoSskr/LocalDevHub/releases) page.
2. Run it. The installer (NSIS) lets you choose the install location and installs
   per-user — no administrator rights required.
3. Launch DevHub. On first run it seeds a short [guided tutorial workspace](#onboarding-tutorial).

> **Code signing.** Release builds are **not currently Authenticode-signed**, so
> Windows SmartScreen may show a "Windows protected your PC" prompt the first
> time you run the installer. Choose **More info → Run anyway** to proceed. If you
> prefer, [build from source](#building-from-source) instead.

Your data is stored locally in Electron's per-user app-data directory
(`%APPDATA%\DevHub`) as `devhub.db` (the SQLite database) and
`devhub-settings.json`. The exact path is shown in **Settings → Data & Storage**.

---

## App shell & navigation

![DevHub app shell showing the title bar, left sidebar, main panel, and right detail panel](docs/screenshots/app-shell.png)

The window has four regions: a custom **title bar**, the **left sidebar**, the
**main panel**, and a contextual **right panel**.

![The sidebar with navigation items, project groups, and a project expanded to show favourite resources](docs/screenshots/sidebar-navigation.png)

- **Title bar** — drag to move, double-click to maximize. The minimize and close
  buttons can each be set to either tray or taskbar/quit behavior (see
  [Settings](#settings-reference)).
- **Sidebar** — collapsible and resizable. The top holds navigation:
  **Home**, **Resource Types**, **All Tags**, **Watcher**, and (in the footer)
  **Settings**. Below that is your project hierarchy: groups → projects →
  favourite resources. A search box filters by name, and a sort toolbar switches
  between **Custom order** (drag to arrange), **Alphabetical**, and **Frequent**.
- **Main panel** — shows the active page (Home, a group home, a project, Resource
  Types, All Tags, Watcher, or Settings).
- **Right panel** — appears contextually: a resource's [metadata panel](#resources--resource-types)
  when a resource is selected, a project info panel when a project is open, or a
  bulk tag editor when several resources are multi-selected.

**Navigating:** click items in the sidebar; double-click a group to open its home
dashboard. Press your **Home key** (default `Backspace`) with nothing focused to
back out — it deselects the current resource, then returns to Home.

---

## Groups & projects

![A group home page showing its project cards and recently accessed items](docs/screenshots/group-home.png)

**Groups** are containers for related projects. **Projects** hold your resources.

### Working with groups

- **Create:** the *New Group* button in the sidebar footer, or right-click a group.
- **Edit / delete:** right-click a group → *Edit group* (rename, set group tags)
  or *Delete group* (choose whether to also delete the contained projects or just
  ungroup them).
- **Reorder:** drag groups in the sidebar (in Custom-order sort).
- **Group home:** double-click a group to see just its projects and recent items.

### Working with projects

- **Create / edit:** *New Project*, or right-click a project → *Edit*. Fields:
  **name**, **description**, **color**, **group** (with autocomplete), and
  **project tags/labels**.
- **Favourite:** click the star to surface a project in Home's favourites.
- **Reorder & move:** drag projects within a group, or drag them between groups in
  the sidebar.
- **Delete:** removes the project and all its resources (with confirmation).

---

## Resources & resource types

![Creating a resource — the type dropdown and type-specific fields in the resource form](docs/screenshots/resource-form.png)

A **resource** is anything that belongs to a project. Each resource has a **type**
that determines its fields. DevHub ships five built-in types and lets you define
your own.

### Built-in types

- **File** — a path to a file on disk, with a Browse picker and an optional
  "how to run" hint.
- **Link** — a URL (validated as `http(s)://`).
- **Note** — rich text with a Markdown editor (bold, italic, inline code, code
  blocks, lists, headings) plus an optional linked-files field.
- **Credential** — freeform monospace content you can reveal and copy, plus
  optional linked files.
- **Unassigned** — the fallback type (for example, a watcher-imported file that
  matched no rule).

### Creating & editing

1. On a project page, click **+ New resource** (or right-click an existing one →
   *Edit*).
2. Pick a **type**, give it a **name** and optional **description**, add **tags**
   (with live suggestions), and fill the type-specific fields.
3. Switching type preserves the values you entered per type, and any auto-tags
   defined on the new type are merged in.

![A resource selected, with its metadata panel showing tags, fields, description, and timestamps](docs/screenshots/resource-metadata-panel.png)

### Acting on resources

- **Select** a resource to open its **metadata panel** on the right (inline-edit
  name, tags, fields, description; see timestamps and file info).
- **Pin** to keep it at the top of its type section; **favourite** (star) to nest
  it under its project in the sidebar.
- **Copy** (`Ctrl+C` or right-click) copies the type's configured *copy field* —
  e.g. a link's URL or a credential's secret.
- **Open / Reveal** opens the type's *open field* (file or URL) or reveals the
  file in Explorer.
- **Reorder** within a type by dragging; **move** a resource to another project.

### Custom resource types

![The Resource Types page — type list, editor, and resources-using panes](docs/screenshots/resource-types-page.png)

Open **Resource Types** from the sidebar to manage your own types in a three-pane
editor.

![The type editor — name, abbreviation, color, custom fields, copy/open fields, and auto-tags](docs/screenshots/type-editor.png)

**Define a type** with a **name**, a 1–4 character **abbreviation** (shown as a
colored badge), a **color**, a **description**, and any number of **custom
fields**. Each field has a name and a field type — **text**, **textarea**,
**path**, **url**, **linked files**, or **linked resources**. You also choose
which field is the **copy field** and which is the **open field**, and set
**auto-tags** that are applied to every resource of this type (optionally
overridden per project).

---

## Tags

![The All Tags page — tag scopes with categories, category management, and a tag's detail/stats pane](docs/screenshots/all-tags-page.png)

Tags work across three scopes — **resource tags**, **project tags**, and **group
tags** — each with its own categories. Manage them all from the **All Tags** page.

- **Tag anything:** add tags in a resource's metadata panel, a project's form, or a
  group's edit dialog. Tag input offers autocomplete from tags already in use plus
  context-aware suggestions (by project, type, or file extension).
- **Organize:** create **categories** and drag tags into them; rename, delete, or
  reorder categories.
- **Explore:** select a tag to see its usage count, the resources/projects/groups
  using it, co-occurring tags, and what auto-applies it (types or watchers).
- **Rename / delete** a tag from its context menu — changes propagate everywhere
  it's used.

---

## Quick-search overlay

![The quick-search overlay open over the desktop with a query and ranked results](docs/screenshots/quick-search-overlay.png)

Press **`Ctrl+Shift+Space`** (the default, configurable) anywhere on the system to
open a frameless, always-on-top search overlay — without switching to DevHub
first.

- **What it searches:** projects, groups, resources, and tag categories — matching
  on names, descriptions, tags, note/credential content, type names, and file
  paths. With an empty query it lists your **recently accessed** resources.
- **Filter chips:** type `!` for a group filter, `"` for a project filter, or `#`
  for a tag filter.
- **Keyboard:** `↑`/`↓` or `Tab`/`Shift+Tab` to move; **`Enter`** actions the
  selected result and **`Shift+Enter`** does the *other* action; **`Esc`** closes
  (or clears first, depending on your setting). Clicking the desktop behind it
  also dismisses it.
- **Enter vs. Shift+Enter:** by default `Enter` opens the item in DevHub and
  `Shift+Enter` reveals the file in Explorer — you can swap these in
  [Settings → Overlay](#settings-reference). Items with no file location always
  open in DevHub.

The overlay's size and vertical position are configurable; it appears centered on
whichever display your cursor is on.

---

## File watcher

![The Watcher page — the watched-folder list beside the detail/activity pane](docs/screenshots/watcher-page.png)

Point DevHub at folders and have **new files automatically turned into resources**
in the right project, classified by extension. Open **Watcher** from the sidebar.

### Create a watch folder

A four-step stepper walks you through it:

| Step | What you configure |
| --- | --- |
| ![Stepper step 1 — choosing the source folder and label](docs/screenshots/watcher-stepper-1-source.png) | **Source** — pick the folder to watch and an optional display label. |
| ![Stepper step 2 — extension filter, ignore patterns, and scan depth](docs/screenshots/watcher-stepper-2-filter.png) | **Filter** — which file extensions to watch (empty = all), ignore patterns (`*`, `**`, `?`), and scan depth (1–20, default 10). |
| ![Stepper step 3 — assigning projects with default tags and extension-to-type rules](docs/screenshots/watcher-stepper-3-projects.png) | **Projects** — assign one or more projects; per project set **default tags**, **extension → type** rules, and a **fallback type**. |
| ![Stepper step 4 — the review summary before creating](docs/screenshots/watcher-stepper-4-review.png) | **Review** — confirm the summary, then create. |

### Tune, dry-run & monitor

![A watcher's detail pane — the WHEN/CLASSIFY/ADD-TO-PROJECTS cards and the dry-run bar](docs/screenshots/watcher-detail-pane.png)

- **Detail pane** — edit a watcher as three pipeline cards (**When** = source +
  filter, **Classify** = type rules, **Add to projects** = assignments). The
  status badge shows **active**, **paused**, or **inert** (enabled but no projects
  assigned).
- **Type resolution** follows a clear cascade: a project's extension rule → its
  fallback → the folder's extension rule → the folder's fallback → otherwise
  *unassigned*.
- **Dry-run bar** — type a filename to preview exactly what would happen: whether
  it passes the filters (and why not, if blocked) and which projects, types, and
  tags it would land in.
- **Skips:** dotfiles are always ignored, along with your
  [global ignore list](#settings-reference), a folder's own ignore patterns, and
  anything outside the extension filter. Files that already exist when a watcher
  starts are not re-imported.

![The watcher activity tab — a filterable log of added, moved, and missing files](docs/screenshots/watcher-activity-tab.png)

- **Activity tab** — a filterable log of **added**, **moved**, **missing**,
  **removed**, and **tags-merged** events, grouped by drop and burst. Filter by
  status, name, folder, project, or date range, and expand any row for details and
  open/reveal actions.
- **Folder list** — per-folder status and project/extension chips; right-click to
  edit, pause/resume, or delete.
- **Notifications** — optional toasts when files are added, moved, or go missing
  (see [Settings → Notifications](#settings-reference)).

---

## Windows Explorer integration & file tracking

### "Edit in DevHub" context menu

![The Windows Explorer right-click menu showing the "Edit in DevHub" entry](docs/screenshots/explorer-context-menu.png)

Enable **Explorer context menu** in [Settings → General](#settings-reference) to
add an **Edit in DevHub** entry to the right-click menu for **files (all types)
and folders**. Enabling it writes a per-user registry entry (`HKCU\Software\Classes\*\shell\DevHub`
and `…\Directory\shell\DevHub`); toggling it off removes them. The installer also
writes these keys, and removes them on uninstall.

![The shell import modal — choosing a project and group for a file sent from Explorer](docs/screenshots/shell-import-modal.png)

**Sending files in:** right-click a file (or several) and choose *Edit in DevHub*.

- A **single new file** opens an import dialog where you pick or create the target
  **project** and **group**, set the **name**, and add **tags**.
- A file **already tracked** jumps straight to its resource.
- **Multiple files** open a bulk dialog that imports, moves, and re-tags in one go,
  with a results summary.

### File-ID move tracking

![A resource showing the missing-file prompt with Update path, Ignore, and Remove options](docs/screenshots/missing-file-prompt.png)

DevHub records each file's **NTFS File ID**, so a tracked file keeps its link even
when you **move or rename** it. A live tracker watches the parent folders and
repoints resources automatically; at startup DevHub re-checks tracked files and
recovers any that moved. A file that genuinely can't be found is **flagged
missing — never silently deleted** — and the resource offers to **Update path**,
**Ignore**, or **Remove** it.

---

## System tray

![The DevHub system-tray icon with its right-click menu (Show DevHub, Quit)](docs/screenshots/system-tray-menu.png)

DevHub runs in the system tray. **Right-click** the tray icon for **Show DevHub**
and **Quit**. A **single click** either opens the window or the quick-search
overlay (your choice in Settings); a **double click** always opens the window. The
first time the window hides to the tray, a one-time balloon explains where it
went.

---

## Skins

Switch the look in **Settings → Appearance**. A skin restyles the whole app —
colors, fonts, button styles, and corner radii. There are five:

| Preview | Skin | Intent |
| --- | --- | --- |
| ![Slate skin](docs/screenshots/skin-slate.png) | **Slate** *(default)* | Blue-slate dark surfaces — the DevHub classic. |
| ![Terminal Pro skin](docs/screenshots/skin-terminal-pro.png) | **Terminal Pro** | Dracula palette, monospace. |
| ![Editorial skin](docs/screenshots/skin-editorial.png) | **Editorial** | Warm paper, rust accent, serif. |
| ![Clean White skin](docs/screenshots/skin-clean-white.png) | **Clean White** | GitHub-light palette with pill-shaped tags. |
| ![Notebook skin](docs/screenshots/skin-notebook.png) | **Notebook** | Sepia parchment, serif, ruled-line background. |

---

## Keyboard shortcuts

| Shortcut | Where | Action |
| --- | --- | --- |
| `Ctrl+Shift+Space` *(default, configurable)* | Anywhere (global) | Open / close the quick-search overlay |
| `Backspace` *(default `homeKey`, configurable)* | App, when no input is focused | Deselect the current resource, then go Home |
| Mouse "back" button | App | Same as the Home key |
| `Ctrl+C` | App, with a resource selected | Copy the resource type's *copy field* |
| `F2` | App, with a project active | Inline-rename the project |
| `↑` / `↓`, `Tab` / `Shift+Tab` | Overlay | Move the selection |
| `Enter` / `Shift+Enter` | Overlay | Open / reveal (swap via the *Enter key action* setting) |
| `Esc` | Overlay | Close (or clear first, per the *Escape key* setting) |
| `!` / `"` / `#` (empty input) | Overlay | Start a group / project / tag filter chip |

---

## Settings reference

Settings are grouped into nine sections, each with its own **Reset to defaults**.

### General

| Setting | Effect | Default |
| --- | --- | --- |
| Reset all settings | Restore every setting to factory defaults | — |
| Launch on login | Start DevHub when Windows starts | Off |
| Explorer context menu | Add *Edit in DevHub* to the Explorer right-click menu (writes an `HKCU` registry key) | Off |
| Recently accessed items | How many items the *Recently Accessed* lists show (3 / 6 / 9 / 12) | 6 |
| Remember sidebar group expansion | Restore which sidebar groups were expanded on next launch | Off |
| Remember page state when navigating | Keep search, selection, and scroll on Resource Types, All Tags, and Watcher (cleared when the app closes) | Off |
| Onboarding tutorial | Delete (optionally with the demo folder) or restore the [tutorial workspace](#onboarding-tutorial) | — |

### Appearance

| Setting | Effect | Default |
| --- | --- | --- |
| Visual skin | The active [skin](#skins) | Slate (`default`) |

### Keyboard Shortcuts

| Setting | Effect | Default |
| --- | --- | --- |
| Global overlay hotkey | Hotkey that opens the quick-search overlay (recorded live; warns on AltGr collisions) | `Ctrl+Shift+Space` |
| Home key | Key that navigates Home when nothing is focused | `Backspace` |

### Window & Tray

| Setting | Effect | Default |
| --- | --- | --- |
| Remember window size and position | Restore the window's last bounds on launch | On |
| Start minimized to tray | Start hidden in the tray instead of opening the window | Off |
| Minimize button | What the title-bar minimize button does (hide to tray / minimize to taskbar) | Hide to tray |
| Close button (X) | What the title-bar close button does (hide to tray / quit) | Hide to tray |
| Tray icon click | What a single tray click does (open DevHub / open quick search) | Open DevHub |

### Overlay

| Setting | Effect | Default |
| --- | --- | --- |
| Width | Overlay width in px (400–900) | 660 |
| Height | Overlay height in px (300–700) | 520 |
| Vertical position | Distance from the top of the screen (5–60%) | 18% |
| Recent results limit | Max recent items when the overlay opens empty (3 / 5 / 8 / 10) | 5 |
| Escape key | `Esc` closes immediately, or clears the query first | Close immediately |
| Enter key action | `Enter` opens in DevHub or reveals in folder (`Shift+Enter` does the other) | Open in DevHub |

### Notifications

| Setting | Effect | Default |
| --- | --- | --- |
| Show watcher notifications | Master toggle for watcher toasts | On |
| New files added | Notify when the watcher adds a resource | On |
| Missing files | Notify when a tracked file can't be found | On |
| Moved / renamed files | Notify when a tracked file moves or is renamed | Off |
| Watcher notification duration | How long watcher toasts stay (2–20s) | 6s |
| Show copy notifications | Toast when text/paths are copied | On |
| Copy notification duration | How long copy toasts stay (1–10s) | 3s |
| Toast position | Screen corner for toasts (bottom-right / bottom-left / top-right / top-left) | Bottom right |

### Files & Watching

| Setting | Effect | Default |
| --- | --- | --- |
| Global ignore list | Folder/file-name patterns ignored by **all** watch folders (applies on watcher restart; at least one entry kept) | — |

### Data & Storage

| Setting | Effect | Default |
| --- | --- | --- |
| Data location | Shows (and copies) the path where your database and settings live | — |
| Export all data | Save all projects, resources, and settings to a JSON backup | — |
| Import from backup | Restore from a backup — **replaces all existing data** | — |

### About

Shows the app version. (Repository and issue-tracker links live in this README.)

---

## Backup & restore

In **Settings → Data & Storage**, **Export all data** writes your entire
workspace — projects, resources, tags, types, and settings — to a single JSON
file. **Import from backup** restores such a file; note that **import replaces all
existing data** (you'll be asked to confirm), after which every window, including
the overlay, reloads.

---

## Onboarding tutorial

On first launch, DevHub seeds a small **guided workspace**: tutorial groups
("DevHub Basics", "DevHub Power Features", and a "Going Further" reference group),
a set of teaching projects and resource cards covering core and advanced features,
some tutorial tags, and a **live watch folder** ("Tutorial Inbox") that
demonstrates the [file watcher](#file-watcher) when you drop files into it. The
demo files live under `%APPDATA%\DevHub\DevHub Tutorial`.

Manage it any time in **Settings → General**:

- **Delete all tutorial assets** removes the seeded groups, projects, cards, and
  the watch folder, and (optionally) the demo folder on disk. Tutorial tags you've
  reused on your own resources are kept, and **your own data is never touched**.
- **Restore tutorial** brings back a fresh copy — it's safe to run any time and
  never affects anything you've created.

---

## Building from source

**Prerequisites:** [Node.js](https://nodejs.org/) 18+ (20 LTS recommended) and
npm, on **Windows**, plus Git. DevHub depends on Windows-specific features and a
native module (`better-sqlite3`).

```bash
# 1. Clone
git clone https://github.com/BrunoSskr/LocalDevHub.git
cd LocalDevHub

# 2. Install dependencies
#    (postinstall rebuilds the native better-sqlite3 module for Electron's ABI)
npm install

# 3. Run in development
npm run dev
```

Other useful scripts:

```bash
npm run typecheck   # TypeScript type-check (no emit)
npm test            # run the Vitest suite
npm run build       # type-check + bundle the app into out/
npm run dist        # package a Windows x64 NSIS installer into dist/
```

`npm run dist` produces the installer in `dist/` via **electron-builder** (NSIS
target, x64). The installer registers the *Edit in DevHub* context-menu entry on
install and removes it on uninstall.

> **Native module note:** `better-sqlite3` is rebuilt against Electron's ABI by the
> `postinstall` step. If you switch Node or Electron versions, re-run `npm install`.

---

## Contributing & security

Contributions are welcome on a best-effort basis. Please read
[CONTRIBUTING.md](CONTRIBUTING.md) for the development setup, branch/commit
conventions, and PR process, and follow the [Code of Conduct](CODE_OF_CONDUCT.md).

For anything security-sensitive, **do not open a public issue** — use GitHub's
private vulnerability reporting as described in [SECURITY.md](SECURITY.md).

---

## License

DevHub is licensed under the **GNU General Public License v3.0 only**
(`GPL-3.0-only`). See [LICENSE](LICENSE) for the full text.

This is a personal open-source project, provided **as-is** on a **best-effort**
basis, with no warranty and no guaranteed support.
