<div align="center">

<img src="docs/images/banner-en.png" alt="AI SkillHub: all your AI skills, in one place" width="100%">

<p>
<a href="https://github.com/Francis-Zxp/AI-SkillHub/releases/latest"><img src="docs/images/btn-download-en.png" height="46" alt="Download the latest release for Windows"></a>&nbsp;&nbsp;<a href="#start-in-three-steps"><img src="docs/images/btn-start-en.png" height="46" alt="Start in three steps"></a>
</p>

<span>[简体中文](README.md) · **English** · [한국어](README_KO.md) · [Changelog](CHANGELOG.md)</span>

[![Latest release](https://img.shields.io/github/v/release/Francis-Zxp/AI-SkillHub?label=release&color=0051e5&style=flat-square)](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest)
[![Windows 10 / 11](https://img.shields.io/badge/Windows-10%20%2F%2011-1d6fb8?labelColor=343e54&style=flat-square)](#start-in-three-steps)
[![Tauri 2 · React · Rust](https://img.shields.io/badge/Tauri%202-React%20%C2%B7%20Rust-256587?labelColor=343e54&style=flat-square)](app-next/README.md)
[![Skill sync · Claude Code · Codex · Antigravity](https://img.shields.io/badge/Skills-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20Antigravity-6554ad?labelColor=343e54&style=flat-square)](#what-you-can-do)
[![GitHub Stars](https://img.shields.io/github/stars/Francis-Zxp/AI-SkillHub?label=stars&color=fbc201&style=flat-square)](https://github.com/Francis-Zxp/AI-SkillHub/stargazers)

</div>

Skills, Prompts, and MCP settings can be hard to find across GitHub repos, local folders, and AI tools. The AI SkillHub desktop app for Windows brings them into one searchable local library where you can update sources and sync Skills by tool.

[**Latest release v3.4.0**](CHANGELOG.md) · View skills per AI tool, find them by keyword, see what you use; interrupted updates recover by themselves. [Report an issue](https://github.com/Francis-Zxp/AI-SkillHub/issues)

## Four ways to explore

<table>
<tr>
<td width="50%" valign="top">
<a href="docs/images/views/islands-en.jpg"><img src="docs/images/thumbs/islands-en.jpg" width="100%" alt="Sky islands: eight category islands, each labelled with its Skill count"></a><br>
<strong>Islands</strong><br>
Each island is a category, and the more Skills it holds, the bigger it grows. Click an island to open it.
</td>
<td width="50%" valign="top">
<a href="docs/images/views/starmap-en.jpg"><img src="docs/images/thumbs/starmap-en.jpg" width="100%" alt="The star map on a deep-blue night sky: packs are bright stars with their Skills around them"></a><br>
<strong>Star map</strong><br>
Every Skill pack is a bright star with its Skills around it. Drag to explore and scroll to zoom in.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/images/views/summary-en.jpg"><img src="docs/images/thumbs/summary-en.jpg" width="100%" alt="Twelve clusters grouped by purpose, each labelled with its category and count"></a><br>
<strong>Summary</strong><br>
Skills grouped by purpose and sorted by size, so you see at a glance what your library is heavy or light on.
</td>
<td width="50%" valign="top">
<a href="docs/images/views/parents-en.jpg"><img src="docs/images/thumbs/parents-en.jpg" width="100%" alt="Sources mode: each pack radiates links to its own Skills"></a><br>
<strong>Sources</strong><br>
Draws only the links between each pack and its own Skills, so you can see what every pack brings.
</td>
</tr>
</table>

<sub>Screenshots from the v3.3 English interface (1600 × 1000 window at 2×). The library holds 58 public GitHub Skill packs with 969 Skills; the categories are arranged for the demo. Click a thumbnail for the full image.</sub>

## What you can do

<table>
<tr>
<td width="50%" valign="top">
<strong>Build your library</strong><br>
Import GitHub repositories, local folders, ZIP files, or <code>.skill</code> packages. Find existing Skills in the local directories of supported AI tools.
</td>
<td width="50%" valign="top">
<strong>Find the right Skill</strong><br>
Search, categorize, tag, and rate sources or individual Skills, and add notes to either. Browse categories as islands or explore connections on the star map.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<strong>Update sources</strong><br>
Check upstream Git repositories and sync new Skills. See which updates succeeded, failed, or were skipped and which sources were already up to date.
</td>
<td width="50%" valign="top">
<strong>Connect multiple AI tools</strong><br>
AI SkillHub detects supported tools such as Claude Code, Codex, and Antigravity. Choose which tools receive your enabled Skills.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<strong>Keep similar Skills</strong><br>
Each source has its own parent entry and child Skills. You can keep similar Skills from different authors side by side.
</td>
<td width="50%" valign="top">
<strong>Manage MCP connections</strong><br>
Inspect supported host configurations, preview changes, apply bindings, and restore snapshots. Origin MCP has a dedicated setup flow and connection test.
</td>
</tr>
</table>

## Start in three steps

1. **Install the app** by downloading and running `AI-SkillHub-<version>-setup.exe` from the [latest release](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest). You can also download the ZIP package.
2. **Add a source** to your library under **Skills**, or find existing local Skills under **AI tools**.
3. **Choose your AI tools** and sync the enabled Skills. Open a source to read its usage instructions.

The interface is available in English, Chinese, and Korean. You can adjust the theme, text and icon sizes, animations, and power-saving mode.

> [!NOTE]
> The [v3.4.0 installer](docs/release-notes/v3.4.0.md) has no Windows publisher signature. The in-app updater verifies the Tauri signature.

## Skills, Prompts, and MCP

- **Skills** include a `SKILL.md` file describing a capability an agent can load. A parent entry groups child Skills from the same source.
- **Prompts** are reusable instructions or reference materials. AI SkillHub won’t install a Prompt repository as a Skill just because it contains Markdown files. Press Ctrl+Shift+P to search and copy a single prompt, or call it as `/prompt-name` in your AI tools; it works as soon as the source is added.
- **MCP** connects AI clients to external servers or applications.

> [!IMPORTANT]
> After you import an MCP configuration, the server may still need dependencies or may not be running. Use the in-app connection test for supported integrations.

## Updates and your data

- **Source updates** pull changes from the original repositories. Pinned versions, local edits, or missing upstream URLs may need attention. The results explain each outcome. Notes and ratings are stored separately from upstream content.
- **App updates** use signed official packages. Check for updates and install them in Settings, or download the [latest release](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest) manually. See the [changelog](CHANGELOG.md) for earlier versions.
- **Local data** includes your library, settings, ratings, and local index. AI SkillHub stores them outside the app directory.

  ```text
  %LOCALAPPDATA%\AI SkillHub\UserData\
  ```

- **Scanning** never runs scripts from imported sources. Review sources, diagnostics, and restorable snapshots before applying changes. Public packages exclude the developer’s personal library.

<details>
<summary><strong>Using Claude Desktop</strong></summary>

First initialize Code on your local Windows machine in Claude Desktop. Connect and sync Claude in AI SkillHub, then open a new local Code session and type `/` to find the parent Skill. Account Skills in Chat/Cowork and the Cloud, SSH, and WSL environments use different locations. See the [3.2.17 guide](docs/release-notes/v3.2.17.md).

</details>

<details>
<summary><strong>Development</strong></summary>

Built with **Tauri 2 · React · TypeScript · Rust · SQLite**.

The maintained desktop project is in [`app-next`](app-next/README.md). Its README covers development requirements and commands. See the [Skill Router Standard](docs/skill-router-standard.md) for parent and child routing.

</details>

---

Created by **FrancisZhu**.
