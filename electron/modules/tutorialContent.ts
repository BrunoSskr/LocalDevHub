// Tutorial seed blueprint — the structure of the first-run "DevHub Tutorial"
// workspace. Built-in types only (file / link / credential / note), per the
// Phase 1 decision, so deleting the tutorial can never orphan a user resource.
//
// The lessons are carried entirely by ordinary app elements — group/project
// names + descriptions and resource card names + descriptions/notes — so the
// user learns by exploring real entries, never a forced tour.
//
// NOTE ON COPY: this is interim teaching copy meant to be iterated on. Editing
// any `name` / `description` / `content` string here changes the tutorial
// without touching the seeding code.

export type SeedType = 'file' | 'link' | 'credential' | 'note'

export interface SeedResourceSpec {
  type: SeedType
  name: string
  description: string
  /** Inline primary-field value: URL (link), text (credential), markdown (note). Ignored for file. */
  content?: string
  /** File-type only: path RELATIVE to the demo folder root; the seeder makes it absolute. */
  file?: string
  tags?: string[]
  favourite?: boolean
  /** Seed this resource into "Recently accessed" on first launch (sets last_accessed_at). */
  recent?: boolean
}

export interface SeedProjectSpec {
  name: string
  description: string
  color: string
  tags?: string[]
  /** Mark the project itself as a favourite so it appears on the Home dashboard at first launch. */
  favourite?: boolean
  resources: SeedResourceSpec[]
}

export interface SeedGroupSpec {
  name: string
  tags?: string[]
  projects: SeedProjectSpec[]
}

export interface TutorialBlueprint {
  /** Folder (relative to the demo root) the tutorial watcher watches for new files. */
  watchSubfolder: string
  watchLabel: string
  watchDefaultTags: string[]
  /** Locates the project the watch folder is assigned to, by group+project name. */
  watchTarget: { group: string; project: string }
  groups: SeedGroupSpec[]
}

// Built-in type ids (see database.ts migration v6).
const FILE = 'file'
const LINK = 'link'
const CRED = 'credential'
const NOTE = 'note'

// Reusable colours (match the built-in type palette).
const BLUE = '#378ADD'
const GREEN = '#1D9E75'
const AMBER = '#EF9F27'
const VIOLET = '#7F77DD'

export const TUTORIAL_BLUEPRINT: TutorialBlueprint = {
  watchSubfolder: 'Watched Inbox',
  watchLabel: 'Tutorial Inbox',
  watchDefaultTags: ['from-watcher'],
  watchTarget: { group: 'DevHub Power Features', project: 'Power · The Live Watcher' },
  groups: [
    // ─────────────────────────────────────────────────────────────────────
    {
      name: 'DevHub Basics',
      tags: ['tutorial'],
      projects: [
        {
          name: 'Basics · 1 · Start Here',
          description: 'Open the cards top to bottom — each one teaches one gesture.',
          color: BLUE,
          tags: ['tutorial', 'getting-started'],
          favourite: true,
          resources: [
            {
              type: NOTE,
              name: 'Open me first',
              favourite: true,
              recent: true,
              description: 'Click a card to open its detail panel on the right.',
              content:
                '# Welcome to DevHub 👋\n\nClick any card and its details open in the panel on the right. That panel is where a resource lives — its fields, tags and description.\n\nWork down this project, then move on to **Basics · 2 · Tags & Filtering**.',
              tags: ['tutorial', 'getting-started'],
            },
            {
              type: NOTE,
              name: 'Favourite me — click my ☆ star',
              description: 'Favourited cards pin to the top of their group and appear in the sidebar.',
              content:
                '# Favourites\n\nClick the **star** on this card (or the Favourite button in the panel). Favourites rise to the top of their type group and show up under the project in the left sidebar.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Open me, then add a tag',
              description: 'Click the Tags field in the panel and type a word (no # needed), then Enter.',
              content:
                '# Tags\n\nOpen this card and click the **Tags** field at the top of the panel. Type a plain word and press Enter — **you do not type the `#` yourself**; DevHub shows the `#` for you. Tags are shared across the whole app — you will filter by them in the next project.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Type any letter to search this project',
              description: 'Just start typing — no search box to click. Try `tutorial`, then `#tutorial`, to feel text vs. tag search.',
              content:
                '# Instant search\n\nWith a project open, just **start typing** — a search bar appears and filters the cards as you go. Press Esc to clear.\n\n**Try it right here:**\n\n1. Type `tutorial`. That is a *text* search: it matches every card that mentions the word **tutorial** (in its name, description or notes) **or** carries a `tutorial` tag — so all the Start-Here cards show.\n2. Now type `#` and choose **#tutorial** from the suggestions. The `#` switches to a *tag* search: only cards actually **tagged** `tutorial` remain. This very card drops out of the grid — it only *mentions* the word, it is not tagged with it.\n\nThat is the difference: plain text searches everything, while `#` matches a tag exactly.',
              tags: ['getting-started'],
            },
          ],
        },
        {
          name: 'Basics · 2 · Tags & Filtering',
          description: 'Click a #tag on any card to filter this project by it.',
          color: GREEN,
          tags: ['tutorial'],
          resources: [
            {
              type: NOTE,
              name: 'Click my #blue tag',
              description: 'Clicking a tag chip on a card filters the project to that tag.',
              content:
                '# Filter by tag\n\nSee the `#blue` chip on this card? Click it. The project now shows only `#blue` cards. Click it again to clear the filter.',
              tags: ['tutorial', 'blue'],
            },
            {
              type: NOTE,
              name: 'I am #blue too',
              description: 'Filtering by #blue shows this card alongside the first.',
              content: '# Also #blue\n\nWhen you filter by `#blue`, this card appears with the other one. Tags group related things no matter their type.',
              tags: ['blue'],
            },
            {
              type: NOTE,
              name: 'Manage every tag on the All Tags page',
              description: 'The All Tags entry in the sidebar lists, renames and categorises all tags.',
              content:
                '# All Tags\n\nOpen **All Tags** in the left sidebar. There you can rename a tag everywhere at once, group tags into categories, and click a tag to see exactly which resources, projects and groups use it.',
              tags: ['tutorial'],
            },
          ],
        },
        {
          name: 'Basics · 3 · Reorder & Organise',
          description: 'Drag to reorder, and select several cards at once.',
          color: AMBER,
          tags: ['tutorial'],
          resources: [
            {
              type: NOTE,
              name: '★ Favourites reorder only among favourites',
              favourite: true,
              description: 'Drag me — I can only move above/below the other favourite.',
              content:
                '# Reordering, part 1\n\nFavourites always sit at the top of a type group. Drag this card — it can only swap places with the **other favourite**. Favourites and non-favourites never mix while dragging.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: '★ The other favourite',
              favourite: true,
              description: 'A second favourite so you can reorder within the favourite tier.',
              content: '# Reordering, part 1\n\nDrag me past the favourite above. Notice you cannot drag me *below* the plain notes — the two tiers stay separate.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Drag me to reorder (non-favourites)',
              description: 'Plain cards reorder among themselves, below the favourites.',
              content:
                '# Reordering, part 2\n\nDrag this card up or down. It reorders within the non-favourite tier and can never jump above a favourite.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'A sibling to drag past',
              description: 'Gives the reorder lesson something to move around.',
              content: '# Reordering, part 2\n\nUse me to practise dragging cards into a new order.',
              tags: ['tutorial'],
            },
            {
              type: FILE,
              name: 'Reorder the TYPE cards too',
              file: 'README.md',
              description: 'This File card gives the project a second type group — drag the group headers to reorder, or use the sort buttons.',
              content: '',
              tags: ['tutorial', 'file'],
            },
            {
              type: NOTE,
              name: 'Ctrl+click me, then a sibling',
              description: 'Ctrl/Shift-click selects several cards for a bulk action.',
              content:
                '# Multi-select\n\nHold **Ctrl** and click this card, then Ctrl-click another (or Shift-click a range). A bulk bar appears so you can tag or delete them together. Esc clears the selection.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Select us together',
              description: 'The second card for the multi-select lesson.',
              content: '# Multi-select\n\nSelect me together with the card above, then try adding a tag to both at once from the panel.',
              tags: ['tutorial'],
            },
          ],
        },
        {
          name: 'Basics · 4 · Move Me Around (sidebar)',
          description: 'These cards teach the left sidebar: reorder & move projects, reorder groups, open a group home.',
          color: VIOLET,
          tags: ['tutorial'],
          resources: [
            {
              type: NOTE,
              name: 'Reorder projects within a group',
              favourite: true,
              description: 'In the sidebar, drag this project above or below its siblings.',
              content:
                '# Reorder projects\n\nIn the left sidebar, drag this project (under **DevHub Basics**) up or down to reorder it among its siblings. The order sticks.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Move a project to another group',
              description: 'Drag this project from DevHub Basics onto DevHub Power Features in the sidebar.',
              content:
                '# Move across groups\n\nIn the sidebar, drag this whole project from **DevHub Basics** and drop it onto the **DevHub Power Features** group. Hovering a collapsed group expands it so you can aim.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Reorder the groups themselves',
              description: 'Drag a group header in the sidebar to reorder DevHub Basics vs Power Features.',
              content: '# Reorder groups\n\nGrab a group header in the sidebar and drag it up or down to reorder your groups.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Double-click a group to open its home',
              description: 'Double-click a group name in the sidebar to open that group’s home dashboard.',
              content:
                '# Group home\n\nDouble-click a group’s name in the sidebar (try **DevHub Power Features**) to open its **group home** — a dashboard of that group’s projects, recent items and anything needing attention.',
              tags: ['tutorial'],
            },
          ],
        },
      ],
    },
    // ─────────────────────────────────────────────────────────────────────
    {
      name: 'DevHub Power Features',
      tags: ['tutorial'],
      projects: [
        {
          name: 'Power · Resource Types & Fields',
          description: 'One of each built-in type, plus how fields and linked files work.',
          color: BLUE,
          tags: ['tutorial'],
          resources: [
            {
              type: FILE,
              name: 'File — Open or Reveal a real file',
              file: 'README.md',
              description: 'File resources point at a path on disk. Double-click to open, right-click to reveal.',
              content: '',
              tags: ['tutorial', 'file'],
            },
            {
              type: LINK,
              name: 'Link — double-click to open in your browser',
              content: 'https://example.com',
              description: 'Link resources hold a URL.',
              tags: ['tutorial', 'link'],
            },
            {
              type: CRED,
              name: 'Credential — masked, reveal & copy',
              content: 'host: db.example.com\nuser: demo\npassword: hunter2',
              description: 'Credential content stays masked until you reveal it, and is one-click copyable.',
              tags: ['tutorial', 'credential'],
            },
            {
              type: NOTE,
              name: 'Note — Markdown, with a Linked files field',
              description: 'Open me and scroll the panel: notes also have a “Linked files” field.',
              content:
                '# Fields\n\nEvery type is just a set of **fields**. Open this note and look at the panel — besides the Markdown body it has a **Linked files** field. The next card shows how to fill it.',
              tags: ['tutorial', 'note'],
            },
            {
              type: NOTE,
              name: 'Drag a file from your PC onto me to link it',
              description: 'Drop any file (e.g. from the DevHub Tutorial/samples folder) onto this card to attach it as a linked file.',
              content:
                '# Linked files\n\nDrag a file from Explorer and drop it **onto this card** — it gets added to my Linked files. A resource can point at many files on disk this way. (To link to *other DevHub resources* instead, see **Power · Custom Types & Tag Management**.)',
              tags: ['tutorial', 'note'],
            },
          ],
        },
        {
          name: 'Power · Files From Your Computer',
          description: 'Three ways to pull files from your computer into DevHub.',
          color: GREEN,
          tags: ['tutorial'],
          resources: [
            {
              type: NOTE,
              name: 'Drop a file onto this project',
              description: 'Drag any file onto the main area — it becomes a card in Unassigned.',
              content:
                '# Drag in: whole project\n\nDrag a file from Explorer onto this project’s main area. DevHub creates a card for it under **Unassigned**, where you can give it a type.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Drop onto a specific type card',
              description: 'Hover a type group while dragging to file the new card straight into that type.',
              content:
                '# Drag in: a type\n\nWhile dragging a file, hover a **type group header** before you drop — the new card is created already assigned to that type instead of Unassigned.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Drop onto a project in the sidebar',
              description: 'You can also drop files onto a project in the left sidebar.',
              content:
                '# Drag in: the sidebar\n\nDrag a file onto any project name in the left sidebar to add it there without opening the project first.',
              tags: ['tutorial'],
            },
          ],
        },
        {
          name: 'Power · Copy & Open',
          description: 'Ctrl+C and double-click, and how the type decides what they do.',
          color: AMBER,
          tags: ['tutorial'],
          resources: [
            {
              type: CRED,
              name: 'Select me and press Ctrl+C',
              content: 'token: sk-demo-0000-1111-2222',
              description: 'Ctrl+C copies the selected card’s “Copy field”. For Credentials that is the secret.',
              tags: ['tutorial', 'credential'],
            },
            {
              type: NOTE,
              name: 'Ctrl+C copies the type’s Copy field',
              description: 'In Resource Types each type picks a “Copy field”; if none is set, Ctrl+C copies the name.',
              content:
                '# Ctrl+C\n\nSelect any card and press **Ctrl+C**. DevHub copies that type’s **Copy field** — the URL for Links, the secret for Credentials, and so on. Open **Resource Types** and you can choose which field is the Copy field for each type. If a type has none set, Ctrl+C just copies the card’s name.',
              tags: ['tutorial'],
            },
            {
              type: LINK,
              name: 'Double-click me to open',
              content: 'https://example.com',
              description: 'Double-click opens a type’s “Open field” — a URL here, a file path for File resources.',
              tags: ['tutorial', 'link'],
            },
          ],
        },
        {
          name: 'Power · The Live Watcher',
          description: 'A real folder watcher fills this project. Tweak it, dry-run it, then drop a file.',
          color: VIOLET,
          tags: ['tutorial', 'watcher'],
          resources: [
            {
              type: NOTE,
              name: 'This project has a live folder watcher',
              favourite: true,
              description: 'A watch folder (the Tutorial Inbox) is assigned to this project.',
              content:
                '# Live watchers\n\nThis project is wired to a **watch folder** on disk — the *Tutorial Inbox* inside your DevHub Tutorial folder. Anything dropped in there becomes a card here automatically, tagged `from-watcher`.',
              tags: ['tutorial', 'watcher'],
            },
            {
              type: NOTE,
              name: 'Open Watcher and tweak this watcher',
              description: 'In the Watcher page, change the inbox’s tags or file-type rules, then save.',
              content:
                '# Tweak it\n\nOpen **Watcher** in the sidebar and select the *Tutorial Inbox*. Try changing its default tag or restricting it to certain file extensions, then save your change.',
              tags: ['tutorial', 'watcher'],
            },
            {
              type: NOTE,
              name: 'Try a dry-run, then drop a real file',
              description: 'Use the watcher dry-run to predict what a filename would do, then drop a file to confirm.',
              content:
                '# Dry-run, then confirm\n\nIn the Watcher detail, use the **dry-run** box: type a filename to preview whether it would be captured and how it would be tagged. Then drop an actual file into the **Watched Inbox** folder and watch a card appear in this project.',
              tags: ['tutorial', 'watcher'],
            },
          ],
        },
        {
          name: 'Power · Custom Types & Tag Management',
          description: 'Build your own resource type, and manage tags across the app.',
          color: BLUE,
          tags: ['tutorial'],
          resources: [
            {
              type: NOTE,
              name: 'Create your own resource type',
              favourite: true,
              description: 'Resource Types → New type. Add fields, pick a colour, set the Copy and Open fields.',
              content:
                '# Custom types\n\nOpen **Resource Types** and choose **New type**. Give it a name and colour, then add fields (text, URL, path, …). Pick which field Ctrl+C copies and which one double-click opens. Your type then appears everywhere a built-in type does.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Add a “Linked resources” field to connect cards',
              description: 'Give your custom type a Linked resources field, then drag one card onto another to link them.',
              content:
                '# Linking resources to each other\n\nWhen building a type, add a field of kind **Linked resources**. A card of that type can then point at *other DevHub resources* — drag a card from another type group onto it to create the link. (This complements the **Linked files** field, which points at files on disk.)',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Tag management on the All Tags page',
              description: 'Rename, categorise and inspect tag usage from one place.',
              content:
                '# Managing tags\n\nThe **All Tags** page is mission control for tags: rename a tag everywhere at once, sort tags into categories, and click any tag to see which resources, projects and groups use it and what it co-occurs with.',
              tags: ['tutorial'],
            },
          ],
        },
        {
          name: 'Power · When Files Move or Vanish',
          description: 'DevHub keeps up when your files move, and tells you when they go missing.',
          color: VIOLET,
          tags: ['tutorial', 'watcher'],
          resources: [
            {
              type: NOTE,
              name: 'Rename a tracked file — the card keeps up',
              favourite: true,
              description: 'Rename or move a tracked file on the same drive and DevHub relocates the card for you.',
              content:
                '# Files that move\n\nOnce a card points at a file, you can **rename or move that file** (on the same drive) and DevHub follows it — the card silently updates to the new location. Try it: drop a file in the **Watched Inbox**, then rename it on disk.',
              tags: ['tutorial', 'watcher'],
            },
            {
              type: NOTE,
              name: 'Move it to another folder — still tracked',
              description: 'Same-drive moves are followed automatically; no need to re-point the card.',
              content:
                '# Moving across folders\n\nMove a tracked file into a different folder on the same drive and DevHub still finds it. Only moves to a *different drive* need a manual re-point (the card will ask).',
              tags: ['tutorial', 'watcher'],
            },
            {
              type: NOTE,
              name: 'Delete a tracked file — it is flagged missing',
              description: 'Deleted or unreachable files show a missing badge and a prompt to relocate or remove them.',
              content:
                '# Files that vanish\n\nDelete a tracked file (or unplug its drive) and its card is marked **missing** — a prompt lets you point it at the file’s new home or remove the card. Nothing is lost silently.',
              tags: ['tutorial', 'watcher'],
            },
          ],
        },
        {
          name: 'Power · The Full Tag System',
          description: 'Tags are not just for resources — projects and groups have their own, and tags can be categorised.',
          color: GREEN,
          tags: ['tutorial'],
          resources: [
            {
              type: NOTE,
              name: 'Tag a whole project',
              favourite: true,
              description: 'Click a project’s header to open its info panel, then add project tags.',
              content:
                '# Project tags\n\nClick a project’s header (the coloured bar at the top) to open its **info panel**, then add **project tags**. These are separate from resource tags — they describe the project itself.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Tag a whole group',
              description: 'Right-click a group in the sidebar → Edit to give the group its own tags.',
              content:
                '# Group tags\n\nGroups can carry tags too. Right-click a group in the sidebar and choose **Edit** to add **group tags** — handy for tagging a whole area of work at once.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Sort tags into categories',
              description: 'On the All Tags page you can group tags into categories and inspect each one’s usage.',
              content:
                '# Tag categories\n\nOpen **All Tags**. It keeps resource, project and group tags on separate tabs, lets you organise tags into **categories**, and shows — for any tag you click — exactly where it is used and what it co-occurs with.',
              tags: ['tutorial'],
            },
          ],
        },
        {
          name: 'Power · Overlay, Home & Settings',
          description: 'The quick-search overlay, your Home dashboard, skins, and removing the tutorial.',
          color: GREEN,
          tags: ['tutorial'],
          resources: [
            {
              type: NOTE,
              name: 'Press Ctrl+Shift+Space anywhere',
              favourite: true,
              description: 'The global overlay searches DevHub from any application.',
              content:
                '# Quick-search overlay\n\nFrom anywhere on your system, press **Ctrl+Shift+Space**. A search overlay pops up so you can jump straight to a resource and open or copy it without switching to DevHub first.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Home is your dashboard',
              description: 'The Home entry in the sidebar overviews favourites, recent items and groups.',
              content:
                '# Home\n\nClick **Home** at the top of the sidebar for a dashboard: your favourite projects, recently accessed resources, and a glance at every group. It is the fastest way back into whatever you were doing.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Try a different skin',
              description: 'Settings → Appearance lets you re-theme the whole app instantly.',
              content: '# Skins\n\nOpen **Settings → Appearance** and pick a skin. The entire app re-themes immediately — find one you like.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Finished? Remove (or later restore) the tutorial',
              description: 'Settings → General → Delete all tutorial assets. You can restore it from the same place.',
              content:
                '# Cleaning up\n\nWhen you have had enough of the tutorial, open **Settings → General** and choose **Delete all tutorial assets**. Tags you reused on your own cards are kept, and your data is never touched. Changed your mind later? **Restore tutorial** lives in the same spot.',
              tags: ['tutorial'],
            },
          ],
        },
      ],
    },
    // ─────────────────────────────────────────────────────────────────────
    // Optional, skippable reference. Curious users can dig; everyone else can
    // ignore it without missing the core path.
    {
      name: 'DevHub · Going Further',
      tags: ['tutorial'],
      projects: [
        {
          name: 'Going Further · Power Tools & Admin',
          description: 'Optional extras — automation, backups, OS integration, and startup behaviour.',
          color: BLUE,
          tags: ['tutorial'],
          resources: [
            {
              type: NOTE,
              name: 'Let DevHub tag things for you',
              favourite: true,
              description: 'A resource type or a watch folder can apply tags automatically to every new card.',
              content:
                '# Auto-tagging\n\nA resource **type** can carry auto-tags so every new card of that type is tagged for you, and a **watch folder** can apply default tags to everything it catches. Set them when editing a type (Resource Types) or a watcher (Watcher).',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Back up everything',
              description: 'Settings → Data & Storage exports your whole DevHub to a file, and imports it back.',
              content:
                '# Backups\n\nOpen **Settings → Data & Storage**. **Export** writes all your projects, resources, tags and settings to a single file; **Import** restores them on another machine or after a reset.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Right-click files in Windows Explorer',
              description: 'Enable “Edit in DevHub” to jump from any file in Explorer straight into DevHub.',
              content:
                '# Explorer integration\n\nIn **Settings → General**, turn on the **Explorer context menu**. Windows then shows “Edit in DevHub” when you right-click a file or folder, so you can pull anything into DevHub without opening it first.',
              tags: ['tutorial'],
            },
            {
              type: NOTE,
              name: 'Start with Windows, live in the tray',
              description: 'Settings → General (launch on login) and Window & Tray control how DevHub starts and hides.',
              content:
                '# Startup & tray\n\nWant DevHub always at hand? **Settings → General → Launch on login** starts it with Windows, and **Settings → Window & Tray** lets it run quietly in the system tray — the overlay hotkey still works while it is hidden.',
              tags: ['tutorial'],
            },
          ],
        },
      ],
    },
  ],
}
