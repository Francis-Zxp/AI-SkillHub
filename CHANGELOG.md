# Changelog

All notable changes to AI SkillHub are documented here.

## 3.4.0 — Easier to find, safer to change (2027-01-01)

- The library can be shown for one AI tool: 查看 → Codex lists what that tool has, lacks or has trouble with. Each card on the AI 工具 page links to what is not synced there.
- Add a skill by keyword: the add window searches skills.sh when you ask it to, and only the skill you pick starts ticked. Pasted commands such as `npx skills add owner/repo@skill` and `git clone -b …` are understood.
- Search puts the closest match first and understands mixed Chinese, English and Korean. A result opens the skill itself, with its instructions.
- Packs say what they are for in plain words: 70 well-known packs and about 1,000 of their skills have a written summary in Chinese and Korean, 40 packs in English. The rest keep their author's own words.
- See what you use: how often Claude Code called each skill, sorting by use, newest or rating, and a 没用过 filter. Other AI tools do not report this.
- One number for 问题 everywhere, with the reason on each row (同名冲突, 同步失败, 有残留 …) and a button that settles it. Packs waiting for a safety check count too.
- Batch work: move several packs to a folder, select all shown, and see what was skipped and why. What failed stays selected.
- The safety page confirms one group at a time, each button saying what it does. Confirming checks the installed files again, and is refused when they are not what the page showed.
- One switch covers every copy of a skill in a pack, after updates and rollbacks too. Deleting a pack no longer hands its settings to another one.
- An update or rollback cut short by a crash or power cut is put right at the next launch.
- The safety check also reads .bash, .zsh, .psm1, .cjs, .vbs and long SKILL.md files. Packs already in use stay in use and are listed once for a look.
- MCP: Claude Desktop's new settings folder; keys are shared, replaced and undone without loss; an entry changed outside asks before it is overwritten; 保存并测试; a failed test says why and what to do; `claude mcp add` and `codex mcp add` can be pasted; connection tests use your proxy; login pages are recognised.
- Errors stay on screen and say what to do, in the language of the app. First run brings in only what you ticked.
- A pack’s details show its GitHub address under the name. Click it to open the repository in your browser.
- Small windows with large text: the switches in a pack’s details stay inside the window, and the circles of the 归纳 scene no longer cover each other.
- Removed: the strip at the bottom of the home page that covered content, and hidden panels nobody could see.

## 3.3.3 — Out of your way while it works (2026-12-31)

- Background work gives way to what you are doing: Git, PowerShell and the scanning threads run below normal priority.
- Fewer disk writes: reading the state back at each launch and after each sync is one commit instead of about 350. Finding installed AI tools starts no process.
- Faster updates: new versions land side by side, and backups and version checks need fewer Git calls. The same 21 changed packs on a copy of a real library: 47 and 54 seconds in two runs, instead of 67.
- A command that was only a comment when you confirmed a pack asks again if it becomes a real one. Findings that need a look come first and are never cut off by the page limit.
- "Confirm all" no longer carries out a waiting rollback; a rollback keeps its own button.
- A helper left running by Git can no longer hold up a whole update. A clean-up cut short by closing the app starts again at the next launch.
- A renamed pack keeps its waiting update. If an update cannot be undone after a failed check, the pack leaves your tools until it has been scanned.
- MCP: the connection test accepts servers that keep their event stream open, and adding from GitHub after the key expired says what happened.

## 3.3.2 — Updates that keep your packs working, and a lighter app (2026-12-25)

- An update that needs a look no longer takes the pack away. The version in use stays in every AI tool, and the new one waits on the security page under 有新版本, until you press 更新到新版本.
- A confirmation covers the flagged lines, not the whole file, so an unrelated edit upstream no longer asks again. On a library of 69 packs, 9 instead of 25 now need a look. Quoted warnings, commented-out commands, character lists in patterns and commands in plain documents no longer count as attacks; the same content in a SKILL.md, a prompt, a script or a hook still does. Prompt files and Skills inside `dist` are now checked too.
- A pack whose author renamed every folder keeps its Skills. If the new layout cannot be fetched, the old version stays; a pack that was already emptied this way repairs itself on the next update.
- Updates are faster: changed packs are fetched, checked and backed up side by side, and short commands no longer wait a quarter of a second each.
- Lighter on the computer, same look and behaviour: each Origin MCP process takes about 80 MB instead of 565 MB; the star map no longer draws 240 frames a second on fast screens while it turns by itself; the island scene is released even if the window was minimised while it loaded; old import leftovers, exports and backups are cleaned once a day, only what SkillHub made.
- Pack descriptions no longer show language bars, badges, sponsor lines or HTML.
- MCP: two servers in one paste cannot end up sharing a key; removing one server keeps a key another still uses; Codex's own servers stay in its config; undo covers every tool a server reached; a change saved by the client meanwhile is kept; the add sheet submits what it shows; a retry keeps the project scope; a plain web address no longer passes the connection test.
- A confirmation on the security page applies only to the report you saw. A rollback checks the old version before it lands. One pack that cannot be backed up no longer stops the rest.
- Imports keep every file the author committed, a ZIP import stays on the branch you chose, and links you made under another name are never removed.
- Enter while choosing a Chinese, Japanese or Korean input candidate no longer copies a prompt or submits a form.
- Measured on a library of 70 packs: updating 13 changed packs takes about 44 seconds; 13 updates on 3.3.1 candidates took 80 to 176. A full rebuild takes about 7 seconds instead of 26. The update script now only fetches; SkillHub does the rest once.
- Prompts: search and copy a single prompt from anywhere with Ctrl+Shift+P, or call it as `/prompt-<name>` in your AI tools. It works as soon as the source is added, with nothing to turn on. It only runs when you call it, you can switch it off per source, and a source with no recognisable prompts gets no entry.
- Antigravity 2.x sees your skills: real folders plus a declaration in its `skills.json`. SkillHub adds and removes only its own entry there. Antigravity reads skills at startup, so restart it after a change; SkillHub now tells you when.
- A source whose upstream rewrote its history updates again, when it is certain that nobody committed locally. The change still passes the security scan, and the old version is kept.
- Fewer safety prompts: a pack is held only for what could do harm where it sits, such as a command in a script or an instruction override in text an AI reads. A command in a README no longer holds it, and you can look at those later. A confirmed pack stays confirmed unless something new needs a look. Zero-width characters can no longer hide a word from the rules, and invisible tag characters are now caught.
- A new version rebuilds once on its first launch, so what it changes takes effect without another step.
- What a skill is for now comes from its name and the first sentence of its description, matched as whole words. A frontend skill is no longer described as reviewing papers because its text mentions a "preview". When nothing fits, the skill keeps its author's own words instead of a wrong label, in the app and in the parent entries.
- Fixed: a single pack's switch could rewrite its parent entry with worse names; content from a zip could be published before it was scanned; a removed zip's skills stayed published; one badly named skill folder could stop a whole sync; a GitHub rate limit showed as a failure; a refresh of GitHub stats held up your switches; old Prompt launchers ignored their source's security review.

## 3.3.1 — Uninstalled tools stay quiet, honest call names, safer re-adds and updates (local candidate, 2026-10-22)

- An AI tool uninstalled while taken over no longer turns every skill red; it drops out until reinstalled, and leftover entries can actually be removed (only SkillHub's own links). The shared Codex/Coze folder no longer strips one tool's skills when the other is uninstalled.
- 复制调用名 copies exactly the names AI tools list; imports no longer save the automatic summary as the user's note; /blob/ file links import their skill.
- Re-adding a pack never replaces its security record or skips 待确认安全; source updates are re-scanned and held for review when needed; version rollback keeps the real remote and branch (broken ones are repaired); same-name local imports, deletes and failed copies no longer damage other packs.
- MCP: retry keeps the intended state, missing-key cells open the key editor, Codex env_vars and CODEX_HOME are honoured, inline Codex tables are editable, keys in URLs are masked, and failure reasons follow the UI language.
- Toasts show above drawers and dialogs with distinct tones; 归纳 home and full screen behave; 发现 asks before taking over a tool.
- Second round (10-23): source updates are fetched, scanned and only then fast-forwarded to exactly the scanned revision (a flagged pack is withdrawn from every tool first; a check that cannot run holds the update; ignored local files are never overwritten); ZIP snapshot refreshes follow the same order; config clones are scanned before first delivery; held updates say why.
- Codex's bundled MCP servers (node_repl) are read-only "Built-in" cells and never ask for keys; Claude Code's project `.mcp.json` is written without the `cmd /c` wrapper; key-like URL path segments count as inline secrets; the shared Codex/Coze folder is cleaned when both tools are uninstalled; the add sheet explains duplicate/too-long errors and counts only tools that change.
- 51 findings from a multi-agent sweep with 3-way verification, then a review round with Codex; see docs/reviews/v3.3.1-fixes.md.

## 3.3.0 — Per-tool sync, MCP matrix, island climates, lower memory (2026-10-15)

- New shell: sidebar with text labels and per-tool sub-items, a top bar with working Ctrl/⌘+K search, "+ 添加" from anywhere (paste a GitHub address, owner/repo, /tree/ path, local folder or .zip — or an MCP config), "更新 (N)" and one sync status dot. Plain-language terms throughout (技能 / 技能包 / MCP / AI 工具); the fake "真实写入授权" pill and the Workspaces page are gone.
- First-run consent: nothing is written to any AI tool folder before the user agrees; per-tool "接管" switches and a global pause are enforced by the backend. Existing users keep their current tools.
- Skills: one row of AI-tool icons per skill pack — sync or remove per tool with one click; background, debounced delivery that never locks the window; disabling a child skill also removes it from its parent entry; one-box import with a preview of the skills, the security result and target tools (flagged packs stay "仅加入技能库（保持停用）"); adopt all existing skills at once; Cursor and Gemini CLI as experimental targets; same-name personal folders are reported as conflicts and never moved.
- MCP: a servers × AI tools matrix (Codex, Claude Code, Claude Desktop, Cursor) with one click per cell and "启用其余 N 个" per column; paste a config from any README (JSON, TOML, VS Code, OpenCode); templates and a Discover tab; API keys entered in the app are stored as user environment variables and referenced from configs; user-started connection test (initialize + tools/list only); per-tool results with Undo and a readable history. Every write still goes through snapshot, fingerprint, atomic write and read-back.
- Sky islands: eight random climates (meadow, snow peaks, desert mesa, tropical, autumn, volcano, crystal, rice terraces) and nine kinds of weather, reroll and pin from the "世界" panel; visual bug fixes; far fewer draw calls.
- Memory: the WebView is hidden and trimmed when the window is minimized or long in the background, the 3D scene sleeps to a still image when unseen, per-frame allocations removed, WebView2 network service in-process and a smaller V8 young generation. Minimized: ~330 MB → ~20 MB (isolated profile).
- Layout follows user feedback: the 3.2.x home layout is back (the scene fills the page, the four numbers sit in the bottom bar and never cover it), the slim icon rail returns, language / theme / GitHub sit in the top bar again, and the home scenes are 群岛 / 星图 / 归纳 (the 2D category summary). The two modern and two classic themes are removed; every remaining theme is listed in Settings.
- Library rows show the user's own note first and carry a one-click "复制调用名". Copied names are what AI tools accept: the parent entry, or "parent child" for a skill inside a pack (never the internal `pack__child` key). ⋯ menus float above cards and lists.
- Second feedback round: liquid-glass chrome (translucent, rim-lit, with lens refraction on the large surfaces, off on software rendering or reduced transparency); 群岛 / 星图 / 归纳 and the scene controls share one aligned toolbar row with a sliding selection bead; the full-screen bottom bar is compact and centred again; equal simple-view cards; theme-coloured progress; two-line library rows with copy after the name, user folders first and an enable chip for packs that are off.
- Weathers combine (clouds, mist, rainbow and aurora stack; one precipitation at a time) and the rainbow is a seamless spectrum with a faint secondary bow. The star map's glow sits in the sphere's centre. Animals walk with a diagonal gait instead of pacing; island rims no longer curl up.
- Codex's own bundled MCP servers (e.g. node_repl) stay in Codex and no longer report missing API keys; re-adding a flagged pack keeps its security evidence; the 归纳 skill count matches the library.
- Includes the subsequent root Skill, Prompt task panel, sync feedback, portrait and narrow-window fixes tested locally through October 12.
- Close temporary MCP files before Windows replacement; retry brief sharing locks only after rechecking the target fingerprint. Preserve externally edited or persistently locked files and report the system error code.

## 3.2.18 — Client discovery and Coze delivery (2026-10-06)

- Detect WorkBuddy AI installations outside default folders and resolve the Skills profile from installed product metadata.
- Probe every listed AI tool; retain desktop evidence when a CLI is absent, and distinguish discovery from automatic delivery.
- Detect Coze desktop and automatically deliver real Skill entries to its default shared scan directory, preserving personal entries and existing registered paths. Explain the separate cloud Agent selection step required by `/`.
- Require actual SkillHub-owned delivery evidence before labeling personal Skills as managed.
- Read registered Codex desktop versions and inspect plugin manifests without traversing runtime dependencies.
- User confirmed Coze invocation after adding the discovered local Skill to a cloud Agent.

## 3.2.17 - 2026-10-06 - Recoverable Windows update failures

- Keep windows and app resources intact if Windows rejects the update installer launch; exit only after a successful launch.
- Display an installation-specific error instead of a misleading network error.
- Prevent webview update-check arguments from overriding the forward-only version policy.
- Include Claude Desktop local Code/Store detection, WorkBuddy Skills delivery, mixed-DPI rendering and compact navigation fixes.
- Windows binaries are not Authenticode signed; Smart App Control acceptance on recipient devices remains unverified. Tauri package signature verification is retained.

## 3.2.15 - 2026-10-03 - Stable update progress and clearer source browsing

- Keep the dashboard scene in place while source updates run, so the background and controls no longer move with the progress panel.
- Filter the library by Skill, Prompt or other sources directly from its source totals.
- Open the latest update results to see each source and its specific outcome, including skipped sources and their reasons.
- Refresh the project homepage with matching English, Chinese and Korean guides and a sharp English 4K Sky noon screenshot.

## 3.2.14 - 2026-10-03 - Clear update results and uncluttered controls

- Shorten update actions and size dashboard buttons from their contents, preventing footer text overlap at large text sizes and high DPI.
- Retain the latest per-source check result on update buttons, with check time and counts in their tooltip. Skipped, failed, pending and locally preserved files never qualify as fully up to date; changing the source set invalidates the previous library result.
- Shift the existing icon presets down one label and add a larger fourth size, with migration for existing preferences and no change to text sizing.
- Position notifications above the actual footer with 20 px clearance across pages and themes.

## 3.2.13 - 2026-10-03 - Consistent navigation panel and stable moving labels

- Restore one rounded navigation panel across themes and pages; its surrounding rail is transparent and shares the page background.
- Remove conflicting home-only and Sky-only panel rules; reserve space for the star map introduction beside the restored panel.
- Move star map labels to persistent compositor surfaces, avoiding per-frame glyph rasterization. Automatic rotation follows display refresh cadence when rendering capacity permits, with adaptive fallback for slower devices.
- Keep drag, zoom, label collision handling, reduced motion and off-page animation suspension.

## 3.2.12 - 2026-10-03 - Natural motion, Chinese typography and Origin bridge setup

- Fix cloud flicker during pan/zoom by stabilizing shader noise seeds. Join pond and waterfall with one continuous curved spillway.
- Reconstruct missing animal leg IK, match travel to stride and keep planted feet steady; retain authored coat materials under continuous lighting. Vary flock sizes, routes and single birds.
- Keep star-map label positions fractional and stable while dragging, cache text measurements and stop redrawing the static backdrop. Restore a visible central star field with empty screen edges; align meteor velocity and tail in pixel space.
- Correct DPI-sensitive dragging and prevent pointer release after a drag from accidentally selecting a node. Use upper-right lighting consistently for source spheres.
- Bundle an offline Simplified Chinese UI font derived from Noto Sans SC (OFL), unify type hierarchy, remove nested navigation frames and share the full-window scene background with equal 12px gutters.
- Detect Origin App registration separately from deployed files; provide a bounded register/start action for the existing Origin session with backups and real read-only connection verification. Support compact-mode servers without requiring an optional status tool.

## 3.2.11 - 2026-10-02 - Calm skies, stable navigation and MCP compatibility

- Replace opaque cloud clusters with soft density-shaped clouds; remove detached island spikes and grade light topsoil into darker rock.
- Subdue stars toward clear screen edges, move the atmospheric light off-axis and strengthen category colours. Stabilize rotating labels with persistent positions and brief-occlusion hysteresis.
- Keep the dashboard scene and camera when changing pages, suspend hidden rendering and remove the sidebar shadow.
- Restore compact layouts for source naming and Origin MCP setup; keep errors and retry actions visible.
- Parse valid Codex TOML using the standard parser, including non-MCP array tables and multiline strings; preserve strict validation and transactional writes.
- Correct Origin next steps when the application is closed and detect Python paths containing spaces. Origin must still be running with its Bridge before connection can be confirmed.
- Retain v3.2.10 safe legacy Prompt checkout migration and clean-text-script import checks; manual sources without a trusted upstream still require reimport.

## 3.2.10 - 2026-10-02 - Scene detail and source update reliability

- Restore a denser, evenly distributed star field; simplify overlapping background gradients and dither the remaining atmosphere to reduce visible banding.
- Reserve layout space for update progress so home controls remain accessible. Source update records now have a compact, collapsible panel with filters and bounded scrolling; library children expand only on request.
- Repair farm-animal hoof deformation, smooth island surfaces and mineral transitions, connect pond outlets to waterfalls, and balance night clouds and lighting.
- Safely migrate app-managed legacy Markdown-only sparse checkouts after identity, path, size and local-change checks. Preserve custom checkout scopes.
- Stop quarantining fully scanned, clean text scripts solely because they are executable helpers; retain dangerous-content findings and review for unscanned executable files.
- Local candidate release; the public updater manifest is unchanged.

## 3.2.9 - 2026-10-02 - Sky as a fourth interface family, cartoon islands, star map refinements

- "Sky" is a fourth interface family next to Classic, Modern and Living Atlas: floating dock sidebar, capsule top bar, open page headers, rounded quiet cards, pressed/focus feedback and a short page entrance (off under reduced motion).
- Default "Sky - follows the time of day" switches between dawn, noon, golden hour and night by local time; any phase can be pinned. The hazy plum dusk is replaced by a clean deep-blue night. Old Sky Dusk/Day choices migrate once.
- Sky islands are now cartoon: procedural rounded trees, bushes, rocks, grass, flowers and mushrooms, toon lighting, procedural ground and strata with no texture seams; ponds, waterfalls, cartoon clouds; six farm animals (Quaternius, CC0). The realistic nature kit and ground textures are no longer shipped.
- Home can switch the 3D islands off (category cards instead), from the islands page or Settings; software renderers start with it off. Skinned animal parts are merged at runtime to keep draw calls low.
- Star map: soft core glow restored, dashed outer great circles, depth-driven node saturation and lightness with lit caps on front sources, cool night palette, random meteors (4-12 per session).
- Not done: the requested non-blocking security scan for one-click load and collapsed child Skills in the library were stopped by the automated safety review and await the user's decision. Public updater manifest unchanged (3.2.4).

## 3.2.8 - 2026-10-02 - Complete source updates, Sky theme and rebuilt sky islands

- Sparse-checkout sources re-reconcile their scope after every pull, so Skills added upstream (and the small directories they reference) are materialised; local edits are kept and nothing is hard-reset. Import and update share the same rules.
- "Update all sources" is a resumable run with per-source outcomes (updated, unchanged, pinned, local changes, failed, pending), check times and counts, automatic continuation within a bounded number of rounds and a stop control; tracking branches and upstream default-branch changes are shown. A UTF-8 BOM in the sync summary no longer turns partial syncs into "complete".
- GitHub sources use project-first `repo--owner` names; a previewed, resumable and reversible migration keeps categories, notes, ratings, enabled state and usage, without inventing aliases for old invocation names.
- Origin MCP install-and-connect: isolated venv, pinned origin-mcp 0.1.4, previewed and backed-up host configuration, staged verification (environment, process, MCP handshake, Origin bridge, one read-only call) bound to the app version.
- Sky islands rebuilt from bundled, licensed assets (Quaternius CC0 kits, Poly by Google gull CC-BY 3.0) with original terrain, hanging-rock geology, cloud sea, themed biomes and life animation; screen-space layout and labels; pause, low-power, reduced-motion and WebGL-loss fallbacks.
- Star map redesigned: quiet star field, restrained category colours, explicit hover/selected/neighbour/muted states, collision-free project-first labels, click to select.
- New default "Sky · Dusk / Day" theme family; hero slogan and decorative English labels removed. Public updater manifest unchanged (3.2.4).

## 3.2.7 - 2026-10-01 - Category sky islands and documented MCP imports (in progress)

- Replaces the flat island home with a locally bundled Three.js r160 scene and original procedural island models. Each island represents a user category; its area reflects Skills and Prompt-source counts, with stable layouts and an unfiled category.
- Adds map panning and zooming, category search and keyboard-accessible navigation, focus/reset controls, motion pause and a category-list fallback when the 3D scene is unavailable. Existing category-opening actions remain connected to the real library.
- Adds bounded README JSON-code-block extraction for GitHub MCP imports when root MCP configuration files are absent. Identical examples are deduplicated, conflicting same-name examples are rejected, and executable prose and credential values are not imported.
- Records code-level study of 13 open-source rendering projects, with fixed revisions and license evidence; third-party demos and installation scripts were not executed.
- Validation is pending: final automated/visual QA, signed packaging, local installation and source push have not yet been completed for this candidate. Windows 10 recipient acceptance remains pending; the public updater manifest is not advanced by these source changes.

## 3.2.6 - Clearer library, native 4K and illustrated islands

- Adds an illustrated SVG island home, with real source/folder counts, pagination, keyboard navigation and the original star view retained. The star canvas now renders at native 4K and responds to monitor scale changes.
- Distinguishes background sync from explicit local description extraction, preserves cleared manual notes, removes the unused inspector and aligns library counters.
- Resolves GitHub identity independently from directory names, prevents repeat imports into owner-prefixed duplicates, and merges byte-identical copies with metadata and folder backups.
- Groups local Skills by their actual path and paginates results. Different parents retain all their children, including same-name capabilities; cross-source and directory-link routing is rejected.
- Adds Prompt task composition and a separate callable Skill wrapper that leaves the original Prompt intact. Adds explicit Skills connection refresh for supported installed clients.
- Adds cross-process write exclusion and regression coverage for rendering, identity, parent routing and Prompt invocation.
- Aligns diagnostics with the selected user profile so writable-directory probes honor isolated/custom profiles.

## 3.2.5 - Local Skills discovery and reliable rendering

- Replaces oversized, dynamically colored shell shadows and overlapping backdrop blur with bounded, explicit RGBA shadows. Covers the sidebar, top bar, homepage controls and bottom metrics in light and dark themes.
- Adds local Skills discovery to AI Tools: existing user and project Skills, client and management filters, original document preview, path copying, and safe import into the managed library. Existing import drafts remain intact until explicitly replaced.
- Uses content SHA-256 for Git-less source snapshots, detecting equal-size edits. A stored download baseline protects local modifications; older snapshots only acquire a baseline when local and upstream content match.
- Hardens local imports against aliases into private app data and nested directory links. Original external Skill folders remain unchanged.
- Makes managed-source deletion recoverable: the source is first protected as a backup, runtime configuration is replaced atomically, and a failure restores the exact prior configuration and source before delivery is reconciled again.
- Makes cross-volume source moves stage, hash-verify, and activate a complete copy before removing the original. A failed activation leaves no final partial directory; a failed source cleanup reports both preserved locations.
- Includes browser regression scripts for shell rendering and local Skills workflows. Windows 10 recipient verification remains required before claiming machine-specific acceptance.

## 3.2.4 - One-click Git install

### Added

- Settings now shows a Git runtime card. On a machine without Git it explains what Git buys (incremental pulls instead of re-downloading a whole snapshot, local-edit detection before an overwrite, private repositories) and offers a one-click install that runs `winget install --id Git.Git` against the official Microsoft package manager. Windows builds without winget, and anyone who prefers to install it themselves, get a button that opens the official git-scm.com download page instead. When Git is present the card simply confirms the detected version.

### Security

- The app bundles no Git binary and downloads no installer itself; winget resolves the official `Git.Git` package from its own source. The install runs non-interactively with a 10-minute ceiling, and a winget success that the running process cannot yet see on PATH is reported as "restart required" rather than as either success or failure.

### Verification

- Adds `scripts/v3.2.4-git-runtime-contract.test.mjs` covering the winget argument vector and timeout, every reported outcome, the command registration, the settings card branches, and the three-locale copy. The existing Git diagnostic now shares one detection routine with the new card so the two cannot drift apart.

## 3.2.3 - Updatable GitHub snapshots and clean light themes

### Fixed

- Sources installed on a machine without a usable Git were downloaded as a GitHub ZIP snapshot, which has no `.git` metadata and therefore could never be updated by `git pull`. Those copies stayed frozen at their install-time content forever, and the sync report told the user the source simply could not auto-update. "Sync / refresh" now re-downloads each snapshot source from GitHub, and the sync report names the real result for every source.
- Every light theme painted the capability atlas atmosphere as a wide, translucent *dark* tint, so a large grey smudge sat behind the homepage headline and washed out the whole window. The light-theme aura, rings, shell, and dust now use a much lower alpha, and the Living Atlas light hero gradient was softened to match. Dark themes are unchanged.

### Security

- A snapshot refresh only ever touches folders inside the app-managed sources root that carry the app's own `.skillhub-source.json`, never a real Git clone and never a pinned source. The new copy is security-scanned before it is installed, an unchanged snapshot is detected and skipped without rewriting anything, and the existing copy is moved to a retained backup first and restored automatically if the swap fails.

### Verification

- Adds Rust coverage for the snapshot fingerprint (metadata-only rewrites are not mistaken for upstream changes) and for the reversible backup move and its pruning, plus a v3.2.3 contract suite over the refresh wiring, the safety guards, the sync report wording, and the light-theme alpha budget. Re-runs the full Rust and frontend test suites.

## 3.2.2 - Adaptive dashboard motion and GitHub MCP quick import

### Changed

- Keeps the data ball smooth at a 36 fps ambient budget only while the visible, focused homepage is active. It now measures its own render cost and automatically reduces background cadence to 28 or 20 fps under load, while drag and zoom remain at 60 fps. Other pages, hidden windows, unfocused windows, and reduced-motion mode continue to draw zero sustained frames.
- Adds GitHub MCP quick import: paste `owner/repo` or a public GitHub repository URL, choose a server from its root `.mcp.json` or `mcp.json`, then review the existing redacted change plan before applying it to Codex, Claude Code, or both.

### Security

- Quick import permits only bounded public GitHub repository identifiers, makes non-redirecting size-limited requests, and returns only supported command, argument, URL, and environment-variable names. It never starts a server, copies header or credential values, or bypasses the existing plan, confirmation, atomic write, and rollback safeguards.

### Verification

- Adds unit coverage for malformed URLs, bounded static configurations, credential-like argument rejection, and a read-only public `.mcp.json` integration check; re-runs the responsive refresh, child-copy, drag/drop, theme, MCP management, frontend, Rust, desktop, installer, recipient, signature, public-download, and updater-channel gates for the signed release.

## 3.2.1 - Homepage motion and broader Claude MCP discovery

### Fixed

- Restores the dashboard data ball's slow rotation only while the visible, focused homepage is idle. It remains stopped on other pages, when the window is not active, when hidden, and when reduced motion is requested; direct interaction still wakes it at 60 fps.
- Extends static, redacted Claude Code MCP inventory from registered SkillHub workspaces to all bounded known Claude project records and their safe project-root `.mcp.json` files. Unregistered projects remain read-only, so discovery never grants write access outside SkillHub-managed workspaces.

### Verification

- Re-runs frontend, Rust, desktop, installer, portable-recipient, signature, public-download, and update-channel gates for the signed v3.2.1 release.

## 3.2.0 - Responsive refresh and safe MCP management

### Changed

- Keeps refresh single-flight and replaces the second serial popularity snapshot with a lightweight background card merge. Navigation remains available while read-only refresh work continues, while conflicting writes share one clear busy state.
- Saves source metadata and tags as one compact background mutation with an atomic database transaction and a small response instead of rebuilding the full library twice.
- Bounds each update check to eight seconds and coalesces pointer-glow layout work into one animation frame.
- Keeps the browser-only preview fixture out of the desktop startup bundle and loads it only when the standalone preview is used.
- Paints the compact SQLite library before Agent delivery checks, then hydrates deferred runtime cards in one non-blocking compact merge without rescanning or replacing the visible Skills.
- Rotates the bounded Git update starting point across runs, reserves one complete manual-repository attempt before a configured update starts, and records cursor failures in the visible sync summary.
- Disables native WebView file-drop interception so HTML source-tree drag/drop works in the packaged app, while rejecting external file/text drops; keeps the folder selector as the accessible alternative and theme-matches its options.
- Adds exact-name copy actions to collapsed parent Skills as well as expanded child Skills, so users can invoke the parent and name the intended child capability in their task.
- Lets decorative dashboard canvases settle to zero idle redraws while preserving 60 fps interaction wake-up, and enforces a hard high-DPI canvas pixel budget.

### Agent delivery

- Generates one canonical lowercase parent route for Claude Code and Codex, adds a stable hash suffix when an unsafe or overlong source name must be normalised, repairs stale or broken delivery links, and accepts valid multiline YAML descriptions.
- Keeps the parent-first catalog: child Skills remain discoverable through their parent route instead of publishing hundreds of global child aliases. The copied child name helps users select the intended capability after invoking its parent.

### MCP configuration governance

- Adds controlled Codex and Claude Code MCP changes through `plan → redacted diff → confirmation → atomic write → static read-back`, with a one-click snapshot rollback that remains discoverable after an app restart.
- Stores rollback payloads only under private app state, protects them with the current Windows user's DPAPI key, and prunes them after seven days or at 16 snapshots / 128 MiB. No backup is placed beside a host configuration file.
- Restores every target if any host in a multi-host change fails, refuses concurrent or unsafe path changes, and fails closed if another program edits a target before apply or rollback. Claude JSONC files with comments or trailing commas remain read-only.
- Persists an encrypted `prepared → applying → committed` manifest before host writes. After an interrupted apply or rollback, restart recovery restores only content matching the recorded original or planned fingerprints; unknown external content is preserved for attention.
- Never starts an MCP server, never asks for credential values, and never reads referenced environment-variable values. Ordinary command, URL, and argument fields stay in process memory only while the user confirms the plan; the bounded confirmation journal contains only target fingerprints and redacted diffs. Existing inline values are parsed briefly to preserve the host configuration and are retained only inside the private rollback snapshot protected with the current Windows user's DPAPI key; they stay out of the UI, confirmation journal, diagnostics, and returned results.
- Treats a successful write as verified static configuration, not proof that the server is running. Restart the affected host and use its `/mcp` command to verify runtime availability.
- Keeps Codex binding enable/disable management in AI SkillHub, while Claude Code enablement remains in Claude Code's per-project `/mcp` state instead of writing a non-standard binding field.
- Bounds the in-memory confirmation cache to 15 minutes, 64 plans, and 8 MiB; applying a plan consumes it whether the operation succeeds or fails.

### Release safeguards

- Extends CI to future `codex/v3.*` branches and enforces bounded main JavaScript and CSS bundle sizes after the production build.

## 3.1.12 - Verified parent routing and transparent source updates

- Makes every generated parent route use recipient-openable absolute child paths and verifies each declared child from Claude Code, Codex/ChatGPT, legacy Codex, and Antigravity entries before reporting delivery success.
- Collapses byte-identical host packaging copies while retaining content-different same-name variants with explicit host labels; parent counts now represent capabilities instead of duplicate paths.
- Keeps the real GitHub sync result across the internal no-pull publish pass and lists dirty or non-Git sources that cannot auto-update.
- Adds an inline “create custom classification folder” option to the source import workflow and files the complete parent/child tree after import.
- Keeps deep Windows repositories updateable by enabling repository-scoped Git long paths before checkout, and clearly distinguishes Git clones from non-updateable GitHub snapshots.
- Retries the exact Git for Windows Schannel credential failure with repository-scoped OpenSSL without changing global Git settings.
- Validates complete Prompt repositories through GitHub's committed tree metadata before materializing blobs, avoiding the partial-clone `ls-tree -l` stall while preserving file-count, depth, per-file, and total-byte limits.
- Makes source deletion explicitly recoverable and adds a one-click Git retry before a reviewed snapshot is promoted.

## 3.1.11 - Reliable sync, responsive folders, and callable Prompts

### Fixed

- Repairs the Windows PowerShell 5.1 empty-array serialization path that could
  create a zero-byte managed-link state and fail the next sync with
  `InvokeMethodOnNull`.
- Generates parent routers before the final active-catalog publish, removes
  broken managed junctions, and excludes invalid historical targets from the
  callable Skill index.
- Moves each folder edit action into its card, uses a responsive no-scroll grid,
  preserves 44 px interaction targets, and keeps folder colors theme-visible.
- Adds a copy-and-paste invocation panel for Prompt repositories while preserving
  the rule that only directories with `SKILL.md` are installable Skills.
- Preserves complete bounded Prompt project workspaces on new imports and scans
  all retained project content before promotion.
- Validates Prompt Git trees before checkout and disables LFS/external smudge
  filters, so size limits apply before project blobs are materialized.
- Shows MCP configuration failures even when parsing produced no binding and
  includes all bounded redacted evidence in copied Codex Plugin Doctor reports.

### Verification

- Frontend production build and 59 behavior contracts pass.
- Rust: 140 library tests, 12 Codex doctor tests, and 8 MCP tests pass; five
  explicit network gates and one formal-artifact gate remain ignored by design.
- PowerShell 5.1 and 7 isolated sync tests cover two consecutive empty syncs,
  dirty work, pull failure, timeout, broken links, and failed atomic writes.
- Default 1280×820 and minimum 1040×680 browser simulations have no horizontal
  overflow, hidden folder names, button overlap, or theme-covered colors.

## 3.1.10 - Reviewed imports, parent folders, and compact routing

### Fixed

- Allows an explicitly reviewed source to enter local management in a forced-disabled
  state without delivering it to Codex, Claude, or another AI tool.
- Keeps documentation and test examples visible for review without treating every
  reference-only command as executable Skill instructions.
- Moves complete parent/source trees into user folders, restores parent ratings, and
  exposes rename, color, ordering, and metadata-only folder deletion.
- Replaces the visible `[ROUTER-HUB]` prefix with the compact
  `◈ 父 · N 个子项 · 能力…` summary while retaining a hidden machine marker.

## 3.1.9 - Parent ratings and actionable diagnostics

### Fixed

- Restores the five-star rating control on every parent/source card and keeps
  existing parent ratings in SQLite. Source names can now use two lines before
  truncation, with the complete name available as a tooltip.
- Replaces the misleading clickable list icon with a labeled six-dot drag grip.
  It moves the complete parent/child tree; the adjacent folder selector remains
  the accessible keyboard fallback.
- Keeps `[ROUTER-HUB]` as a hidden machine marker while showing the concise
  `父 Skill` label in Codex, Claude and AI SkillHub user-facing descriptions.
- Codex Plugin Doctor no longer hides evidence after the first eight entries and
  can copy a redacted diagnosis. MCP Connection Center repairs stale selection
  after rescans, includes host-level findings and can copy redacted config paths.

### Safety and verification

- Plugin Doctor and MCP Connection Center remain zero-write, bounded and
  secret-safe. They never execute plugins, MCP servers or repair scripts.
- Parent-rating persistence, hidden router markers, drag affordance, diagnostic
  expansion and MCP rescan selection are covered by frontend and Rust tests.

## 3.1.8 - Parent-first routing and a calmer Skill Library

### Changed

- Treats every non-empty source as one parent Skill namespace. A canonical
  `[ROUTER-HUB]` is generated even for a single-child source, fixing missing
  entries such as `/figures4papers` and `@figures4papers`.
- Isolates same-name children by parent source and removes the manual global
  child-conflict workflow. Generated parents list child functions and exact
  source paths, then select only children inside their own source.
- Publishes the same curated parent-first catalog to Codex, Claude and
  Antigravity. Legacy whole-catalog Claude junctions are migrated safely to
  managed per-entry links; user-owned folders and links are preserved.
- Removes evidence scores, raw revisions, popularity and rating clutter from
  primary Skill Library cards. Maintenance and rollback details remain in the
  source drawer.
- Displays locally generated Chinese or Korean functional summaries according
  to the selected UI language while preserving original author metadata.

### Safety and verification

- Generated router writes use temporary files and recoverable previous-file
  backups. Stale AI SkillHub dispatchers and short aliases are removed without
  modifying author repositories.
- Parent router, parent isolation, Agent allowlist, PowerShell 5.1 delivery and
  frontend product-contract tests cover the new behavior.

## 3.1.7 - Reliable partial sync and readable source names

### Fixed

- Fixes a Windows PowerShell 5.1 generic-list serialization error that occurred
  after repository updates had already completed. Partial syncs now write a
  valid `last-sync.json`, return success to the desktop bridge, and show the
  real updated/failed/skipped counts instead of a raw operation-failed dialog.
- Treats repositories with local modified or untracked files as protected
  skips, never as destructive update failures. Timed-out or diverged sources
  remain available from their local copy and are listed separately.
- Keeps real script crashes concise in the UI and directs technical details to
  the diagnostics bundle instead of exposing a long internal console transcript.
- Reserves readable space for source names at the default desktop width and
  lets metadata controls wrap within their own column. Container-driven
  fallback stacks the controls when the source card becomes narrow.

### Verification

- A real 38-repository sync completed with exit code 0 and a structured partial
  result: 30 updated, 2 failed, and 6 protected skips; 654 active Skills were
  refreshed.
- Source names remained visible without header overflow at 1920×1271,
  1536×900, and 1280×820, including the maximum-metadata source card.

## 3.1.6 - Source-tree folders, exact ownership, and truthful updates

### Fixed

- Classifies a complete source tree as one folder item. Parent Skills and every
  current or newly indexed child inherit the same folder; sourced children can
  no longer be dragged away from their parent accidentally.
- Adds an explicit source drag handle and folder selector to source cards and
  editors, a visible delete action to every folder, and theme-proof named color
  swatches in both dark and light themes.
- Prevents repositories with generic names such as `skills` from colliding.
  GitHub imports now use an owner-qualified storage identity and exact
  `sourceId` matching instead of fuzzy path containment.
- Changes the dashboard cluster from “folder/type” to “My folders”. Entries
  without a user folder are shown only under the explicit Unfiled group; no
  inferred type is presented as a user-created classification.
- Makes large sources responsive by indexing children once, removing repeated
  fuzzy source scans, initially rendering 36 child cards, and progressively
  revealing the remainder.
- Makes sync results truthful and safe. Partial failures are reported instead
  of a universal success toast, while dirty or untracked repositories are
  preserved and skipped rather than overwritten by `git pull`.
- Clarifies evidence and Git revision chips, including insufficient evidence,
  up to date, behind, locally ahead, diverged, pinned, and unknown states.

### Software update

- Publishes the signed v3.1.6 installer metadata to both release and tracked
  fallback manifests. Installed builds check three update endpoints shortly
  after startup, when network connectivity returns, and after resume.
- Keeps existing settings, folders, ratings, tags, and user data outside the
  application directory during an installer upgrade.

## 3.1.5 - Verified Codex delivery and concise Skill metadata

### Fixed

- Publishes enabled standalone Skills to the current OpenAI user scope,
  `$HOME/.agents/skills`, for ChatGPT Desktop and Codex. An existing
  `$HOME/.codex/skills` directory remains a compatibility mirror but is never
  created on a clean recipient.
- Detects desktop-only installations consistently across diagnostics and the
  delivery worker, expands redacted home paths before filesystem checks, and
  verifies a readable `SKILL.md` after every managed link is created.
- Correctly enumerates multi-item JSON allowlists under Windows PowerShell 5.1.
  A malformed or stale non-empty policy that matches no active Skill now fails
  before touching the recipient, so it can never erase known-good links.
- Resolves the delivery policy and status against the final active entry names,
  including source-qualified conflict aliases and generated parent routers,
  instead of assuming the SQLite folder name is the Host-visible name.
- Makes Skill and Source enable switches control the real delivery allowlist.
  Disabled Sources/Skills and manifests without non-empty `name` and
  `description` are no longer published to a host.
- Runs cached startup first, then refreshes host detection and repairs missing
  managed delivery in the background. Status badges now reflect recipient
  files instead of a writable or redacted path.
- Corrects invocation guidance: ChatGPT uses `@`; Codex uses `/skills` or
  `$skill-name`. Large catalogs explain the host discovery-budget limit and
  recommend parent Skills instead of promising every entry will appear in the
  initial chooser.

### Changed

- Intelligent recognition now produces at most one or two compact sentences:
  what the Skill/source does and, for a parent, which child Skills it contains.
  The duplicated “Usage” paragraph is no longer generated or displayed.
- Removes the display-only Task bundles page from primary navigation. The old
  SQLite rows remain readable for compatibility, but the feature will not
  return until users can edit a persistent bundle and publish a verified parent
  entry.

### Verification

- Clean temporary Windows recipient: desktop-only delivery, official user
  scope, no fake `.codex` directory, legacy compatibility, enabled allowlist
  and invalid-manifest exclusion all pass.
- Rust: 127 passed, 0 failed, 5 explicitly network-gated; strict Clippy and
  formatting pass. Frontend production build and delivery/metadata/folder/
  security/source-governance contracts pass.
- Real local profile: 653/653 active entries were mapped and delivered under
  `.agents/skills`; Codex finished as detected, managed, enabled and ready.

## 3.1.2 - Reliable security review and source drafts

### Fixed

- Replaced one-finding-per-script security noise with a bounded executable-file
  inventory. Large repositories no longer produce hundreds of duplicate review
  items merely because they contain `.py`, `.sh`, or `.js` files.
- Tightened multi-keyword rules to the same line and distinguishes non-executed
  documentation, test fixtures, examples, and imported GitHub workflow files
  from operational Skill instructions. Examples require explicit review;
  dangerous commands in `SKILL.md` or runtime scripts still block promotion.
- Persists the Add Source form locally across navigation and app restarts while
  excluding progress, operation IDs, errors, and security-confirmation state.
  Successful imports clear the draft; users can also clear it manually.
- Added a live regression gate for
  `Imbad0202/academic-research-skills-codex`, including the built-in codeload
  path and per-file security review.

### Security boundary

- Review-only findings never bypass isolation automatically. The source is
  promoted only after the user sees the evidence and explicitly confirms it.
- True high-risk content, path-boundary failures, scan limits, and dangerous
  operational instructions remain non-bypassable import blockers.

## 3.1.1 - Formal desktop import ACL hotfix

### Fixed

- Grants the main window the minimum Tauri event permissions required to listen
  and unlisten from real source-import progress events. v3.1.0 could otherwise
  fail before download with `Command plugin:event|listen not allowed by ACL`.
- Treats progress-event subscription as optional telemetry: if a future runtime
  or policy blocks it, source import continues without live progress instead of
  aborting the actual staging command.
- Adds a source contract that rejects broad event-default or frontend-emission
  permissions and requires the exact listen/unlisten pair used by the UI.

### Security boundary

- The frontend is not granted event emit or emit-to access. GitHub import,
  archive scanning, staging containment and promotion rules are unchanged.

## 3.1.0 - Reliable imports and read-only connection diagnostics

### Fixed

- Reworked GitHub imports around real backend stages instead of a simulated
  percentage. System Git, codeload ZIP inspection, security scanning, staging
  writes and promotion now report their actual state and remain off the UI
  thread.
- Codeload archives now skip repository symlink aliases without following or
  materializing them. Real Skill directories continue through bounded path,
  file-count, size and per-file security checks.
- Disabled anonymous per-file GitHub API fallback before it can exhaust the
  60-request public-IP quota. Network and rate-limit failures now explain the
  useful recovery path without exposing raw stacks.
- Cancellation now terminates the owned Windows process tree, removes partial
  staging and leaves formal sources untouched. A deterministic gate verifies
  prompt return rather than only checking the cancellation flag.
- Embedded the production Common Controls v6 resource in the Rust library test
  harness, so clean Windows runners can execute the complete backend suite.
- Kept atlas topbar actions inside the glass surface at 125–150% Windows DPI;
  the search field now yields width instead of pushing theme/sync controls out
  of a default-sized desktop window.

### Added

- Added an MCP Connection Center that inventories existing Codex and Claude
  Code configuration without starting servers or reading secret values.
  Logical servers and host bindings are shown separately; live Tools,
  Resources and Prompts remain explicitly “not probed”.
- Added a zero-write Codex Plugin Doctor that classifies local evidence and
  configuration faults without executing PowerShell, JavaScript, setup scripts
  or the separate desktop repair utility.
- Added a clean-Windows CI release gate with frontend behavior contracts, 115+
  Rust tests, MCP/doctor read-only integration tests, deterministic cancellation
  and a real `Imbad0202/academic-research-skills` codeload import.

### Safety boundary

- v3.1.0 does not edit MCP configuration, manage OAuth/tokens, start unknown MCP
  servers or repair plugins. Those mutations require a later signed, reversible
  design; the existing standalone Codex health tool remains untouched.

## 3.0.7 - Theme-safe editors, centered atlas, and immersive focus

### Fixed

- Mounted source and Skill editors inside the active themed application host
  instead of escaping CSS variables through a document-body portal. Every
  shipped light and dark theme now has an explicit, high-contrast drawer,
  input, placeholder and focus treatment.
- Rebuilt the atlas atmosphere from one concentric radial gradient. The
  volumetric core now shares the exact geometric center of the 384 px render
  texture instead of being biased toward its former highlight coordinate.
- Stopped describing the fast startup SQLite/cache load as a synchronization.
  Startup now says that the local index is loading; only the explicit
  synchronization path reports background sync progress.

### Added

- Added 5–20 session-stable meteors with bounded size, opacity, speed, slope
  and direction variation. Decorative dust also twinkles subtly, while drag,
  adaptive LOD and reduced-motion modes continue to suppress expensive effects.
- Added a signed, allowlisted GitHub project shortcut. Desktop builds can open
  only the official AI SkillHub project/docs paths through the opener
  capability.
- Added an immersive atlas control that animates the navigation rail and
  topbar away, expands the graph to the full workspace and remains reversible
  through the visible exit control or `Escape`.

### Validation status

- Ten-theme visual QA measured minimum drawer text contrast at 11.50:1 and
  input contrast at 11.21:1. The production build, 14 frontend governance/UI
  contracts, strict Rust formatting/Clippy, 93 Rust tests, npm production audit
  and a real Tauri desktop pass with 650 Skills all pass.

## 3.0.6 - Resilient updates, cache-first atlas, and editor polish

### Fixed

- Added bounded retries for official update checks and delayed background retry
  after a just-published GitHub release has not reached every `latest` endpoint.
  Users no longer need to restart the app to make a transient miss recover.
- Rendered Skill/source editing through a document-level portal so its fixed
  glass drawer remains on the right edge of the desktop viewport and cannot be
  trapped below the animated page or left navigation rail.
- Optically centered the visible logo artwork rather than only centering the
  transparent PNG canvas; removed the hidden second grid column that caused
  the remaining horizontal offset.
- Kept all theme names on one line at desktop and narrow-window breakpoints.

### Changed

- The capability atlas now restores a privacy-bounded cache of the previous
  real graph immediately, then crossfades to the current SQLite index. It does
  not pretend that the slower manual Git/source synchronization has completed.
- Replaced the multiple bloom islands with one directional volumetric core and
  reduced decorative shell/dust opacity. Meteor count, size, direction and
  speed vary per app session but remain stable within that session.
- Restored the right-side glass editing workflow and tightened its final
  viewport geometry to 12 px top/right/bottom with a 520 px wide maximum.

### Validation status

- Production build and five v3.0.6 UI contracts pass. Headless Chromium QA at
  1280×820 confirms a 0.21 px optical-logo offset, `cached → live` graph state,
  no absolute paths/notes in graph cache, single-line theme labels, no
  horizontal overflow, and a body-level glass drawer at z-index 101.

## 3.0.5 - Responsive imports, source-scoped routing, and visual finish

### Fixed

- Moved source preview, clone/download, security scan, promotion and Agent-link
  refresh work off the WebView event thread. The import wizard now exposes an
  accessible five-stage progress bar instead of appearing frozen.
- Raised the bounded selected-file ceiling from 1500 to 6000 while preserving
  the 80 MB archive/content ceiling, 16 MB per-file ceiling, safe path checks,
  symlink rejection and per-file security scan. A real isolated
  `pbakaus/impeccable` fallback download now passes.
- Scoped every generated parent router to explicit child `SKILL.md` paths from
  its own source. Automatic exact-name handling no longer writes a cross-source
  global dispatcher; only an explicit advanced choice can do so.
- Centered the collapsed sidebar logo and unified topbar, page-header, content
  panel and bottom event-tape widths at the default and narrow desktop windows.
- Restored natural text flow so short operational descriptions remain on one
  line and wrap only when the available width requires it.

### Changed

- Removed the non-deploying Preset/workspace distribution matrix from the
  product UI while retaining its SQLite data for backward compatibility.
- Made maintenance tools closed by default.
- Added two v3.0.2-compatible Classic Living Atlas themes without replacing the
  current Deep Space and Mist themes; standardized all theme names and sun/moon
  icons.
- Refined Spectral Gravity with fuller layered atmosphere, circular glossy
  source/parent nodes, subtle meteors, smoother inertia and unrestricted
  two-axis rotation.

### Validation status

- Production frontend build, 9 UI contract checks, strict Rust formatting and
  Clippy passed. Rust library suite completed with 93 passed, 0 failed and 2
  network gates ignored by default; the real Impeccable network gate was run
  separately and passed.
- Browser QA at 1280×820 confirmed no horizontal overflow, exact logo centering,
  aligned page axes, maintenance closed by default, distribution matrix absent,
  natural update copy, two-axis graph response and graph-only wheel handling.

## 3.0.4 - Spectral Gravity, explainable imports, and recoverable migration

### Added

- Added offline metadata recognition for GitHub sources, local folders, and
  standalone Skills. AI SkillHub reads bounded `README` / `SKILL.md` evidence
  to propose a summary, purpose, usage guide, category, and custom tags without
  executing imported code.
- Added one-click re-recognition for the existing library. User-edited notes,
  categories, tags, and ratings remain authoritative over generated metadata.
- Added a bounded per-file security scan to source staging and promotion
  reports. High-risk findings stop promotion; medium-risk findings remain in
  staging with redacted file-level evidence until the user explicitly confirms
  the review. The backend repeats the gate before any library or Agent write.
- Added an Adapter Doctor that separates desktop-app presence, local Code
  capability, PATH freshness, Skills-directory readiness, and stale directory
  residue instead of collapsing them into a single detected/not-detected flag.
- Added the recoverable v4 migration. It resumes interrupted source copies,
  validates ownership and content before atomic promotion, backs up SQLite
  before selective metadata merge, and never overwrites a newer destination.
- Added source version governance for Git-backed sources: pin the current
  commit, preview upstream file/addition/deletion differences, and restore the
  latest verified source backup with a pre-rollback snapshot and audit trail.
- Added an explainable local quality score based on up to four independent
  evidence types: personal/child rating, indexed health, recorded local use,
  and the per-file security scan. Missing evidence is excluded instead of
  becoming a zero; GitHub stars remain a separate popularity signal.
- Added an allowlist-only legacy cleanup assistant. It appears only after a
  successful v4 manifest and healthy SQLite check, moves selected old portable
  data to a recoverable backup, and never selects `release`.

### Changed

- Rebuilt the homepage visualization as Spectral Gravity. Source, parent
  router, and child Skill nodes are true screen-space circles with role-specific
  rings, rating segments, popularity emphasis, focused relationship pulses,
  and category/source color separation.
- Added adaptive LOD for large libraries, lower-cost interaction rendering,
  hidden-window pausing, reduced-motion behavior, and a static fallback after
  canvas context loss.
- Refined the operational themes around quieter neutral surfaces, consistent
  radii, clearer typography, and aligned controls. High-motion visual effects
  remain limited to the homepage.
- Shortened the localized homepage introduction. Chinese and English now use
  concise product copy while the data visualization remains the primary focus.

### Migration and privacy

- Program updates continue to replace only managed application files.
  Sources, ratings, user metadata, settings, and SQLite remain under
  `%LOCALAPPDATA%\AI SkillHub\UserData`.
- The v4 migration is copy-first and non-destructive. Legacy source bodies and
  database backups remain available until the recovered library is verified.
- The real legacy recovery restored 38 managed sources and 650 indexed Skills
  from a 38-source / 649-Skill legacy database. The extra Skill is a real
  same-source duplicate path found by the more complete current scanner, not a
  fabricated local Skill. Ratings, tags, manual metadata, and usage records
  were retained; “0 local” remains correct because the active `skills` entries
  are managed links rather than independent local sources.
- Migration scanning is process-serialized. Concurrent startup requests can no
  longer finalize a partial manifest; the verified manifest completed with
  zero failed and zero repair-needed sources.
- Generated metadata, scan reports, and adapter evidence are local data. Public
  packages continue to exclude personal sources, ratings, absolute paths,
  diagnostics, databases, and build caches.
- The desktop shell now enforces a production CSP and least-privilege
  capabilities. Release binaries are stripped and path-remapped, then scanned
  for developer paths; portable documentation is copied from a two-file
  allowlist instead of the full project docs tree.

### Validation status

- Final local release gates passed: frontend production build; 91 Rust tests
  (plus one network-only ignored unit); strict Clippy and formatting; explicit
  security-review UI/backend contracts; clean Chinese-path DataRoot startup;
  signed NSIS fresh/reinstall and public v3.0.3 → v3.0.4 upgrade; rating,
  metadata, config, and sentinel preservation; zero uninstall residue; updater
  signature verification; package privacy and path-remap checks.
- Source governance and legacy cleanup remain deliberately local and guarded:
  only Git-backed sources can be pinned/diffed/rolled back, rollback requires a
  verified backup, and cleanup requires explicit user confirmation.

## 3.0.3 - Signed automatic updates and visual-system refinement

### Added

- Added an official signed update channel backed by GitHub Releases. The
  desktop app checks automatically and offers one-click download, signature
  verification, passive replacement, and restart.
- Added a per-user NSIS installer. Program files are replaceable, while
  sources, ratings, settings, reports, and SQLite remain in
  `%LOCALAPPDATA%\AI SkillHub\UserData`.
- Added a formal release builder that signs the installer, emits `latest.json`,
  generates checksums, packages the portable fallback, and refreshes the
  developer root `AI SkillHub.exe` from the same verified build.

### Changed

- Rebuilt the default dark theme as Midnight Prism with neutral black surfaces,
  cobalt/ice hierarchy, a restrained warm signal color, dimmer navigation, and
  higher-contrast operational pages.
- Renamed Parchment to remove the product-name reference.
- Reworked the Skill universe visual grammar: sources are orbital beacons,
  parent Skills are polygonal route cores, and child Skills are lightweight
  particles. Category colors are more distinct and source-level variation is
  restrained.
- Shortened and localized the homepage introduction.
- Restricted Vite dependency discovery to the actual app entry so third-party
  demo HTML inside managed source repositories cannot affect development.

### Fixed

- Formal installers now include all required runtime PowerShell resources.
- The repository-root developer executable can no longer silently remain on an
  older version after a formal build.
- The update UI never displays raw network or installer errors to end users.

### Upgrade note

- v3.0.2 and older builds do not contain an updater, so install v3.0.3 once
  using the official setup executable. Updates after v3.0.3 are detected inside
  the app.

## 3.0.2 - Persistent data, automatic routing, and premium themes

### Added

- Added a source-level 1–5 star rating for every parent Skill. It persists even
  when the generated parent-router file has not been indexed on another
  computer.
- Added independent ChatGPT Desktop and Codex code-capability detection through
  Windows packages, Start apps, running processes, common install paths, CLI
  commands, bundled binaries, and real Codex state.
- Added the stable user-data directory
  `%LOCALAPPDATA%\AI SkillHub\UserData` and a copy-only v3.0.1 migration.
- Added automatic exact-name route ownership with source-qualified aliases and
  optional manual override.
- Added the Nocturne Graphite default theme and a Claude-inspired Parchment
  reading theme.

### Changed

- Routing Observatory copy now explains that collisions mean an exact callable
  name is shared by multiple sources, not merely that two Skills have similar
  functions.
- Parent collection routes are the recommended entry point for broad tasks;
  generated parent Skills select the smallest matching child Skill.
- Routing typography follows the global text scale, and the theme selector is a
  compact visual grid.
- AI-tool registry copy is shorter, and the sync icon uses a smaller optical
  size.
- Classic star maps use a clean grouped field instead of a center-out radial
  wash.

### Fixed

- Generated parent routers no longer appear as unassigned standalone Skills.
- Zero-only bar-chart entries are omitted; an empty state is shown when no
  real comparison exists.
- Updating or extracting AI SkillHub into a different folder no longer replaces
  imported sources, ratings, settings, or the SQLite index.
- ChatGPT Desktop-only installations are visible without creating a fake
  `.codex` directory or claiming that local Skill links are writable.

### Validation

- Verified real and simulated desktop-only OpenAI detection.
- Verified old portable data migration and parent-rating persistence after
  launching the same release from a second program folder.
- The final release must pass frontend build, Rust tests, Clippy, PowerShell
  parsing, packaged desktop QA, recipient import, public download, and checksum
  verification.

## 3.0.1 - Recipient compatibility and Claude detection

### Fixed

- GitHub source import no longer requires Git to be installed. AI SkillHub now
  prefers system Git, falls back to a bounded GitHub codeload archive, and uses
  a selective GitHub API download only as a final fallback.
- Repositories without `SKILL.md` are saved as Prompt/reference sources instead
  of failing or pretending to be installable Skills.
- Reordered AI-tool workspace refresh writes so existing preset/workspace
  policies no longer trigger a SQLite foreign-key constraint failure.
- Detects Claude Desktop installed as a Windows MSIX/Start app, Claude Code
  native binaries outside PATH, legacy Code state, and `CLAUDE_CONFIG_DIR`.
- Distinguishes Claude Desktop detection from Claude Code local-Skills
  readiness. The UI now explains that the local folder is for Claude Code and
  the Desktop Code tab, while Chat/Cowork Skills are imported in Claude.
- Release and recipient-test scripts now package the executable produced by the
  current Tauri release build instead of a potentially stale root executable.

### Changed

- Removed developer-only build guidance, desktop QA controls, dry-run/release
  executors, and snapshot/rollback history from ordinary Settings.
- Replaced those internal panels with a compact Safety & Support report that
  omits tokens, proxy values, Skill contents, database files, and absolute
  local paths.
- Non-Git GitHub imports preserve repository identity in local metadata so
  source URLs and popularity information remain available without `.git`.

### Validation

- Tested both an installable Skill repository and a Prompt-only repository in a
  fresh packaged UI with Git removed from PATH and a Chinese path containing
  spaces.
- Verified Claude Desktop-only diagnostics independently from Claude Code
  command/config detection.
- Rust tests, strict Clippy, frontend production build, MSI/NSIS build, portable
  package validation, and isolated fresh-recipient import are release gates.

## 3.0.0 - Living Atlas

### Added

- Added the Living Atlas homepage: a real-data Skill relationship globe with
  source, parent Skill, and child Skill nodes; drag, wheel zoom, hover details,
  double-click navigation, and relation/parent/type clustering.
- Mapped node size and density to real child-Skill counts, local ratings,
  GitHub popularity, source relationships, and semantic Skill categories.
- Added two Atlas themes, while preserving the original Classic dark and light
  interfaces as switchable fallbacks.
- Added a compact fixed liquid-glass Touch Bar and an animated introduction
  toggle. Hiding the introduction recenters the data globe.
- Added independent four-level text and functional-icon scaling in Settings.
- Added multi-resolution Windows icons so the title bar and taskbar remain
  sharp across common display scales.

### Changed

- Standardized product terminology on parent/child Skills.
- Reworked operational pages around a consistent content axis, radius grammar,
  higher-contrast dark/light tokens, larger navigation icons, and clearer
  hierarchy.
- Replaced the sync/refresh symbol with a continuous symmetric circular icon
  and a reduced-motion-aware loading rotation.
- Restricted high-motion particles and spatial effects to the showcase
  homepage; library, routing, settings, and safety pages favor readability.

### Fixed

- Kept the dashboard and Touch Bar fully visible at the default and minimum
  supported window sizes. Mouse-wheel input over either the globe or Touch Bar
  zooms the visualization instead of scrolling the page.
- Improved graph frame pacing, wheel smoothing, stable category/source colors,
  and visual depth in both Atlas dark and Atlas light modes.
- Restored rounded cards on Workspaces, Presets, and AI Tools after an earlier
  Atlas rule forced them to square corners.
- Reset document scroll position when changing pages so a newly opened page
  always starts at its header.

### Validation

- React/TypeScript production build passed.
- Rust formatting, 59 backend tests, and Clippy with warnings denied passed.
- Production Tauri executable passed real desktop QA in Atlas dark/light and
  Classic fallback themes, at default and minimum window sizes.
- The final release package is required to pass an isolated fresh-recipient
  import, sync, launch, SQLite ownership, and zero-orphan-router simulation.

## 2.0.4 - Portable source index and personal ratings

### Added

- Added private 1–5 star ratings for each Skill, stored in local SQLite with
  audit events and a click-again-to-clear interaction.
- Added `My rating (high to low)` sorting for source groups and their Skills,
  plus per-source average rating summaries.
- Added parent Skill rating controls directly to source-card headers. Rating
  sort now prioritizes the parent score, then rated child Skills.
- Added stable semantic source icon colors: violet for Skill, amber for Prompt,
  cyan for mixed/other material, and green for unassigned local folders.

### Fixed

- Fixed a migrated or previously empty SQLite index showing real source
  repositories as `0 Skill` on another computer. AI SkillHub now relocates
  stale source paths to the current project and rescans the source tree when
  `SKILL.md` exists.
- Stopped exposing the internal `AI-SkillHub-local-routers` storage folder as a
  normal source card.
- Stopped 269 generated router aliases and conflict dispatchers from being
  miscounted as local Skills. Existing SQLite indexes hide those legacy rows
  immediately; the next scan removes them from the persisted index.
- Updated remaining current-app fallback text from obsolete `app/` paths to
  `app-next/` paths.

### Changed

- Removed an unused Skill Library bulk metadata callback from the React surface.
- Documented the public/private boundary for ratings and portable first-run
  indexing.
- Renamed the remaining local group to `Unassigned standalone Skills` so real
  physical folders are not confused with GitHub-managed sources or internal
  router infrastructure. AI SkillHub preserves these folders until the user
  explicitly decides to remove them.

## 2.0.3 - Desktop polish and safety hardening

### Fixed

- Hid backend PowerShell/Git child processes during sync, refresh, diagnostics,
  AI tool link sync, and GitHub source staging so the desktop app no longer
  flashes a separate console window.
- Added the current app version to Settings.
- Fixed dashboard Health Issues and Advanced Release Gates so a deliberately
  locked real-rollback safety step is no longer treated as a release blocker.
- Added a repeatable zip import preview test report generator for release
  readiness checks.
- Hardened release/share helper scripts with root-boundary checks before
  recursive cleanup of temporary package folders.

## 2.0.2 - Stability and release readiness

### Fixed

- Fixed local usage charts so copy-only actions no longer appear as real Skill
  calls, and dashboard charts show all indexed rows inside adaptive scrolling
  panels.
- Fixed the Windows release executable so it opens as a normal desktop app
  without an extra console window.
- Kept AI tool re-detection isolated from Skill Library metadata, so checking
  Claude Code, Codex, or Antigravity no longer clears user notes or categories.
- Updated release and diagnostics scripts to use the real app version instead
  of stale alpha or old-version labels.
- Fixed diagnostics so an installed system WebView2 Runtime is accepted for the
  Tauri desktop app instead of requiring an obsolete packaged WebView2 DLL.

### Validation

- `pnpm build`: passed.
- `cargo test`: passed.
- `cargo clippy --all-targets -- -D warnings`: passed.
- `pnpm tauri build --no-bundle`: passed.
- Diagnostics export: passed with 0 errors and 0 warnings.
- Release package preflight: passed for `AI-SkillHub-2.0.2.zip`.
- Share-recipient test: passed.
- `pnpm audit --prod`: no known vulnerabilities.

## 2.0.1 - UI refresh and Skill Library redesign

### Added

- Added the redesigned AI SkillHub interface with a cleaner app shell, icon
  controls, glass surfaces, motion, particle dashboard background, four themes,
  and Chinese / English / Korean language switching.
- Merged source management and child Skill management into one `Skill Library`
  view. Expanding a source now shows its parent router Skill and child Skills
  directly beneath that source, with edit and enable controls kept in place.

### Changed

- Kept the existing same-name child Skill conflict selector, parent router
  rebuild flow, Agent sync flow, SQLite persistence, and GitHub heat palette
  while adopting the improved visual layout.
- Kept advanced safety and release checks, but moved them out of the daily Skill
  Library path so the normal install/manage workflow stays simpler.
- The browser title and visible product name now show `AI SkillHub`; version
  labels live in release metadata instead of the product name.

## 2.0.0 - Official release

### Fixed

- GitHub Actions frontend CI now uses Node.js 24, matching pnpm 11's runtime
  requirement and avoiding the `node:sqlite` install failure seen on Node 20.
- CI display name is now `AI SkillHub CI` instead of `V2 CI`.

### Release

- Promoted AI SkillHub from alpha builds to the official `2.0.0` release line.

## 2026-06-09 - Refresh and install stability

### Fixed

- Rebuilding parent router Skills now separates updated routers from routers
  that were already current, so repeated rebuilds show "already up to date"
  instead of a misleading skipped count.
- Router Hub rebuild results now include clear collapse controls.
- GitHub heat refresh no longer reports rate limits or temporary network
  failures as repository sync failures. These states are shown as deferred and
  keep the previous cache when available.
- Opening a source edit panel no longer compresses the Skill Library page into a
  narrow column.

### Changed

- One-click source install now refreshes shared Skills, parent router Skills,
  and Agent links as part of the install flow.
- The daily `同步 / 刷新` action now performs the expected update-and-sync flow
  directly. Higher-risk release and backup gates remain separate.
- Removed old internal migration/roadmap docs from the public docs folder.

### Validation

- `pnpm build`: passed.
- `cargo test`: 49 passed.

## 2026-06-06 - Desktop consolidation

### Added

- Added same-name child Skill conflict detection in the desktop app.
- Added the Skill Library conflict selector for duplicate child Skill names.
- Added persistent local conflict choices in SQLite table
  `skill_conflict_choices`.
- Added `app-next/SKILL_CONFLICT_SELECTOR.md` as the product rule for this
  behavior.

### Changed

- AI SkillHub is now maintained as one desktop project.
- Older prototype app implementations have been removed from the working tree.
- The root launcher is now `AI SkillHub.exe`.
- Runtime helper scripts now live under `app-next/runtime/`.
- Managed GitHub/local sources now live under `app-next/data/github_sources/`.
- Generated reports now live under `app-next/reports/`.
- Generated sync state now lives under `app-next/.skillhub-next/`.
- Public documentation was rewritten for the current desktop app.

### Removed

- Removed the old prototype executable and refreshed the current root launcher as
  `AI SkillHub.exe`.
- Removed old `app/` WebView/PowerShell implementation.
- Removed old `release/` output folder.
- Removed old v1.1 screenshots and release notes from public docs.

### Kept

- Kept `skills/` because it is the active shared Skill view used by AI tools.
  It is private and ignored by Git.

### Validation

- `pnpm build`: passed.
- `cargo test`: 41 passed.
- `pnpm tauri build --no-bundle`: passed.
- `app-next/runtime/SkillHub.ps1 -NoPull -ReportOnly`: passed.

## Historical note

The first prototype proved the runtime approach. Current development should stay
on the maintained desktop app and runtime scripts.
