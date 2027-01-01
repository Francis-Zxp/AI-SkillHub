<div align="center">

<img src="docs/images/banner-zh.png" alt="AI SkillHub：在一个地方，整理你的 AI Skills" width="100%">

<p>
<a href="https://github.com/Francis-Zxp/AI-SkillHub/releases/latest"><img src="docs/images/btn-download-zh.png" height="46" alt="下载 Windows 最新正式版"></a>&nbsp;&nbsp;<a href="#三步开始"><img src="docs/images/btn-start-zh.png" height="46" alt="三步开始"></a>
</p>

<span>**简体中文** · [English](README_EN.md) · [한국어](README_KO.md) · [更新记录](CHANGELOG.md)</span>

[![最新正式版](https://img.shields.io/github/v/release/Francis-Zxp/AI-SkillHub?label=release&color=0051e5&style=flat-square)](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest)
[![Windows 10 / 11](https://img.shields.io/badge/Windows-10%20%2F%2011-1d6fb8?labelColor=343e54&style=flat-square)](#三步开始)
[![Tauri 2 · React · Rust](https://img.shields.io/badge/Tauri%202-React%20%C2%B7%20Rust-256587?labelColor=343e54&style=flat-square)](app-next/README.md)
[![技能同步 · Claude Code · Codex · Antigravity](https://img.shields.io/badge/Skills-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20Antigravity-6554ad?labelColor=343e54&style=flat-square)](#可以做什么)
[![GitHub Stars](https://img.shields.io/github/stars/Francis-Zxp/AI-SkillHub?label=stars&color=fbc201&style=flat-square)](https://github.com/Francis-Zxp/AI-SkillHub/stargazers)

</div>

Skills、Prompts 和 MCP 配置散在 GitHub 仓库、本机文件夹和不同的 AI 工具里，找起来费时。AI SkillHub 是一款 Windows 桌面应用，把这些内容收进可搜索的本地技能库，方便你更新来源、按工具同步技能。

[**最新正式版 v3.4.0**](CHANGELOG.md) · 按 AI 工具查看技能，用关键词找技能，看得到常用和没用过的；更新中断能自动恢复。 [反馈问题](https://github.com/Francis-Zxp/AI-SkillHub/issues)

## 四种看法

<table>
<tr>
<td width="50%" valign="top">
<a href="docs/images/views/islands-zh.jpg"><img src="docs/images/thumbs/islands-zh.jpg" width="100%" alt="天空岛：八座分类岛，各自标着技能数"></a><br>
<strong>群岛</strong><br>
每座岛是一个分类，技能越多，岛越大。点岛就能打开这一类。
</td>
<td width="50%" valign="top">
<a href="docs/images/views/starmap-zh.jpg"><img src="docs/images/thumbs/starmap-zh.jpg" width="100%" alt="深蓝夜空里的星图：技能包是亮星，技能围在周围，带名字标签"></a><br>
<strong>星图</strong><br>
每个技能包是一颗亮星，它的技能围在周围。拖动浏览，滚轮推近。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/images/views/summary-zh.jpg"><img src="docs/images/thumbs/summary-zh.jpg" width="100%" alt="按用途归成的十二个圆簇，各自标着类别和数量"></a><br>
<strong>归纳</strong><br>
按用途把技能归成几类、按数量排开，库里什么多、什么少，一眼就清楚。
</td>
<td width="50%" valign="top">
<a href="docs/images/views/parents-zh.jpg"><img src="docs/images/thumbs/parents-zh.jpg" width="100%" alt="父子模式下，技能包向自己的子技能放射连线"></a><br>
<strong>父子</strong><br>
只画技能包和它自己的子技能之间的连线，看清每个包带来了哪些技能。
</td>
</tr>
</table>

<sub>截图来自 v3.3 中文界面（1600 × 1000 窗口，2 倍清晰度）。技能库是 58 个公开的 GitHub 技能包、共 969 个技能，分类为演示编排。点击缩略图查看大图。</sub>

## 可以做什么

<table>
<tr>
<td width="50%" valign="top">
<strong>建立技能库</strong><br>
从 GitHub 仓库、本地文件夹、ZIP 或 <code>.skill</code> 包导入，也可以在受支持的本机 AI 工具目录中查找已有技能。
</td>
<td width="50%" valign="top">
<strong>找到合适的技能</strong><br>
搜索来源或单个技能，给它们分类、打标签、评分和写备注。用群岛浏览分类，用星图查看关系。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<strong>更新来源</strong><br>
检查上游 Git 仓库，同步新增技能。每个来源都会标明结果，如已更新、已是最新、失败或跳过。
</td>
<td width="50%" valign="top">
<strong>连接多个 AI 工具</strong><br>
AI SkillHub 会检测 Claude Code、Codex、Antigravity 等工具。选择目标工具，就能把已启用的技能同步过去。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<strong>保留相似技能</strong><br>
每个来源都有独立的父入口，管理自己的子技能。不同作者提供的相似技能可以同时保留。
</td>
<td width="50%" valign="top">
<strong>管理 MCP 连接</strong><br>
读取受支持的宿主配置，预览变更、应用绑定或恢复快照。Origin MCP 另有专用的安装和连接检测功能。
</td>
</tr>
</table>

## 三步开始

1. **下载并安装**[最新正式版](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest)中的 `AI-SkillHub-<version>-setup.exe`，也可选择 ZIP 包。
2. 在「技能」页**添加来源**，将其导入技能库，或在「AI 工具」页查找本机已有的技能。
3. **选择 AI 工具**并同步已启用的技能。打开来源即可查看使用说明。

界面支持中文、英文和韩文。可调整主题、文字大小、图标大小、动画和省电模式。

> [!NOTE]
> [v3.4.0 安装包](docs/release-notes/v3.4.0.md)没有 Windows 发布者签名。应用内更新会验证 Tauri 签名。

## Skills、Prompts 与 MCP

- **Skills（技能）** 包含 `SKILL.md`，描述智能体可以加载的能力。同一来源的子技能由一个父入口组织。
- **Prompts（提示词）** 是可复用的指令或参考资料。只有 Markdown 文件的提示词仓库不会自动安装成技能。 按 Ctrl+Shift+P 可以搜索并复制单条提示词，也可以在 AI 工具里用 `/prompt-名字` 调用；来源加入后就能用。
- **MCP** 把 AI 客户端连接到外部服务器或应用。

> [!IMPORTANT]
> 导入 MCP 配置后，服务器可能仍缺少依赖，服务也可能尚未启动。如果该集成支持连接检测，可在应用内测试连接。

## 更新与数据

- **来源更新**会从原始仓库拉取改动。固定版本、存在本地修改或缺少上游地址的来源可能需要手动处理，更新结果会逐项说明原因。备注和评分与上游内容分开保存。
- **应用更新**使用经过签名验证的官方更新包。可在设置中检查并安装，也可到[最新正式版](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest)页面手动下载。历史版本见[更新记录](CHANGELOG.md)。
- **数据目录**位于程序目录之外，存放技能库、设置、评分和本地索引。

  ```text
  %LOCALAPPDATA%\AI SkillHub\UserData\
  ```

- **扫描来源**时不会执行其中的脚本。确认更改前可审查来源、查看诊断结果，必要时可从快照恢复。公开发布包不含开发者的个人技能库。

<details>
<summary><strong>Claude 桌面端怎么用</strong></summary>

先在 Claude 桌面端的 Code 中初始化本机 Windows 环境，再到 AI SkillHub 连接 Claude 并同步技能。新建本地 Code 会话，输入 `/` 查找父 Skill。Chat/Cowork 的账户技能以及 Cloud、SSH、WSL 环境使用不同的存储位置。详见 [3.2.17 使用说明](docs/release-notes/v3.2.17.md)。

</details>

<details>
<summary><strong>开发</strong></summary>

技术栈为 **Tauri 2 · React · TypeScript · Rust · SQLite**。

当前维护的桌面工程位于 [`app-next`](app-next/README.md)，开发要求与命令见该目录的文档。父子路由规则见 [Skill Router Standard](docs/skill-router-standard.md)。

</details>

---

作者：**FrancisZhu**。
