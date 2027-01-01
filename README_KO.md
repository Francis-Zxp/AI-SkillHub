<div align="center">

<img src="docs/images/banner-ko.png" alt="AI SkillHub: AI 스킬을 한곳에서 정리" width="100%">

<p>
<a href="https://github.com/Francis-Zxp/AI-SkillHub/releases/latest"><img src="docs/images/btn-download-ko.png" height="46" alt="Windows용 최신 정식 버전 다운로드"></a>&nbsp;&nbsp;<a href="#세-단계로-시작하기"><img src="docs/images/btn-start-ko.png" height="46" alt="세 단계로 시작하기"></a>
</p>

<span>[简体中文](README.md) · [English](README_EN.md) · **한국어** · [업데이트 내역](CHANGELOG.md)</span>

[![최신 정식 버전](https://img.shields.io/github/v/release/Francis-Zxp/AI-SkillHub?label=release&color=0051e5&style=flat-square)](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest)
[![Windows 10 / 11](https://img.shields.io/badge/Windows-10%20%2F%2011-1d6fb8?labelColor=343e54&style=flat-square)](#세-단계로-시작하기)
[![Tauri 2 · React · Rust](https://img.shields.io/badge/Tauri%202-React%20%C2%B7%20Rust-256587?labelColor=343e54&style=flat-square)](app-next/README.md)
[![스킬 동기화 · Claude Code · Codex · Antigravity](https://img.shields.io/badge/Skills-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20Antigravity-6554ad?labelColor=343e54&style=flat-square)](#주요-기능)
[![GitHub Stars](https://img.shields.io/github/stars/Francis-Zxp/AI-SkillHub?label=stars&color=fbc201&style=flat-square)](https://github.com/Francis-Zxp/AI-SkillHub/stargazers)

</div>

Skills, Prompts, MCP 설정이 GitHub 저장소와 로컬 폴더, 여러 AI 도구에 흩어져 있으면 찾기 어렵습니다. Windows용 데스크톱 앱 AI SkillHub로 로컬 라이브러리 한곳에서 자료를 검색하고 소스를 업데이트하며 도구별로 스킬을 동기화할 수 있습니다.

[**최신 정식 버전 v3.4.0**](CHANGELOG.md) · AI 도구별 스킬 보기, 키워드로 스킬 찾기, 사용 횟수 확인, 중단된 업데이트 자동 복구. [문제 제보](https://github.com/Francis-Zxp/AI-SkillHub/issues)

## 네 가지 탐색 방법

<table>
<tr>
<td width="50%" valign="top">
<a href="docs/images/views/islands-ko.jpg"><img src="docs/images/thumbs/islands-ko.jpg" width="100%" alt="하늘 섬: 분류별 섬 여덟 개와 각 스킬 수"></a><br>
<strong>섬</strong><br>
섬 하나가 분류 하나이며, 스킬이 많을수록 섬이 커집니다. 섬을 누르면 그 분류가 열립니다.
</td>
<td width="50%" valign="top">
<a href="docs/images/views/starmap-ko.jpg"><img src="docs/images/thumbs/starmap-ko.jpg" width="100%" alt="짙은 파란 밤하늘의 별 지도: 스킬 팩이 밝은 별이 되고 스킬이 주위에 모입니다"></a><br>
<strong>별 지도</strong><br>
스킬 팩마다 밝은 별이 되고 그 스킬들이 주위에 모입니다. 끌어서 둘러보고 휠로 확대하세요.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/images/views/summary-ko.jpg"><img src="docs/images/thumbs/summary-ko.jpg" width="100%" alt="용도별로 묶은 원형 묶음 열두 개와 분류·개수"></a><br>
<strong>요약</strong><br>
스킬을 용도별로 묶어 개수순으로 펼쳐, 라이브러리에 무엇이 많고 적은지 한눈에 보여 줍니다.
</td>
<td width="50%" valign="top">
<a href="docs/images/views/parents-ko.jpg"><img src="docs/images/thumbs/parents-ko.jpg" width="100%" alt="부모·자식 모드: 팩마다 자기 스킬로 뻗는 연결선"></a><br>
<strong>부모·자식</strong><br>
각 팩과 그 자식 스킬 사이의 선만 그려, 팩마다 어떤 스킬을 담고 있는지 보여 줍니다.
</td>
</tr>
</table>

<sub>v3.3 한국어 화면(1600 × 1000 창, 2배 해상도)에서 찍었습니다. 라이브러리는 공개 GitHub 스킬 팩 58개, 스킬 969개이며 분류는 시연용으로 배치했습니다. 이미지를 누르면 원본이 열립니다.</sub>

## 주요 기능

<table>
<tr>
<td width="50%" valign="top">
<strong>라이브러리 구성</strong><br>
GitHub 저장소, 로컬 폴더, ZIP 파일 또는 <code>.skill</code> 패키지를 가져옵니다. 지원하는 AI 도구의 로컬 폴더에서 기존 스킬도 찾을 수 있습니다.
</td>
<td width="50%" valign="top">
<strong>필요한 스킬 찾기</strong><br>
소스와 개별 스킬을 검색하고 분류하거나 태그, 평점, 메모를 추가합니다. 군도에서 분류를 탐색하고 별 지도에서 관계를 살펴봅니다.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<strong>소스 업데이트</strong><br>
원본 Git 저장소를 확인하고 새 스킬을 동기화합니다. 소스별로 업데이트 완료, 이미 최신 상태, 실패, 건너뛰기 여부를 확인할 수 있습니다.
</td>
<td width="50%" valign="top">
<strong>여러 AI 도구 연결</strong><br>
AI SkillHub는 Claude Code, Codex, Antigravity 등 지원하는 도구를 감지합니다. 활성화한 스킬을 동기화할 도구를 직접 고를 수 있습니다.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<strong>비슷한 스킬 함께 보관</strong><br>
각 소스는 독립된 부모 진입점 아래에 자식 스킬을 모아 둡니다. 제작자가 다른 유사한 스킬을 함께 보관할 수 있습니다.
</td>
<td width="50%" valign="top">
<strong>MCP 연결 관리</strong><br>
지원하는 호스트의 설정을 읽고 변경 사항을 미리 본 뒤 연결 설정을 적용하거나 스냅샷을 복원합니다. Origin MCP에는 전용 설치 및 연결 검사 기능이 있습니다.
</td>
</tr>
</table>

## 세 단계로 시작하기

1. [최신 정식 버전](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest)에서 `AI-SkillHub-<version>-setup.exe`를 내려받아 **앱을 설치합니다**. ZIP 패키지도 선택할 수 있습니다.
2. ‘스킬’ 메뉴에서 라이브러리에 **소스를 추가합니다**. ‘AI 도구’ 메뉴에서 기존 로컬 스킬을 찾아도 됩니다.
3. **AI 도구를 선택하고** 활성화한 스킬을 동기화합니다. 소스를 열면 사용 방법을 확인할 수 있습니다.

화면 언어는 한국어, 중국어, 영어 중에서 선택할 수 있습니다. 테마, 글자 크기, 아이콘 크기, 애니메이션, 절전 모드도 조절할 수 있습니다.

> [!NOTE]
> [v3.4.0 설치 파일](docs/release-notes/v3.4.0.md)에는 Windows 게시자 서명이 없습니다. 앱에서 업데이트할 때는 Tauri 서명을 확인합니다.

## Skills, Prompts와 MCP

- **Skills**에는 에이전트가 불러올 수 있는 기능을 설명하는 `SKILL.md`가 있습니다. 같은 소스의 자식 스킬은 하나의 부모 진입점 아래에 모입니다.
- **Prompts**는 재사용할 수 있는 지시문이나 참고 자료입니다. Markdown 파일만 있는 프롬프트 저장소는 자동으로 스킬로 설치되지 않습니다. Ctrl+Shift+P로 프롬프트를 검색해 하나씩 복사하거나, AI 도구에서 `/prompt-이름`으로 호출할 수 있습니다. 소스를 추가하면 바로 쓸 수 있습니다.
- **MCP**는 AI 클라이언트를 외부 서버나 앱에 연결합니다.

> [!IMPORTANT]
> MCP 설정을 가져온 뒤에도 서버에 필요한 패키지가 빠져 있거나 서비스가 실행되지 않은 상태일 수 있습니다. 연결 검사를 지원하는 경우 앱에서 직접 확인하세요.

## 업데이트와 데이터

- **소스 업데이트**는 원본 저장소의 변경 사항을 가져옵니다. 버전이 고정된 소스, 로컬에서 수정한 소스, 원본 주소가 없는 소스는 직접 처리해야 할 수 있습니다. 업데이트 결과에 소스별 사유가 표시됩니다. 메모와 평점은 원본과 별도로 저장됩니다.
- **앱 업데이트**에는 서명된 공식 패키지를 사용합니다. 설정에서 업데이트를 확인하고 설치하거나 [최신 정식 버전](https://github.com/Francis-Zxp/AI-SkillHub/releases/latest)을 직접 내려받을 수 있습니다. 이전 버전은 [업데이트 내역](CHANGELOG.md)에서 확인하세요.
- **데이터 폴더**는 프로그램 폴더 밖에 있으며 라이브러리, 설정, 평점, 로컬 인덱스를 저장합니다.

  ```text
  %LOCALAPPDATA%\AI SkillHub\UserData\
  ```

- **소스를 검사할 때** 가져온 스크립트를 실행하지 않습니다. 변경 사항을 적용하기 전에 소스, 진단 결과, 복원 가능한 스냅샷을 확인할 수 있습니다. 공개 배포 패키지에는 개발자의 개인 라이브러리가 포함되지 않습니다.

<details>
<summary><strong>Claude Desktop 사용 방법</strong></summary>

먼저 Claude Desktop의 Code에서 로컬 Windows 환경을 초기화한 다음 AI SkillHub에서 Claude를 연결하고 스킬을 동기화합니다. 새 로컬 Code 세션을 열고 `/`를 입력해 부모 스킬을 찾습니다. Chat/Cowork의 계정 스킬과 Cloud, SSH, WSL 환경은 저장 위치가 다릅니다. [3.2.17 사용 안내](docs/release-notes/v3.2.17.md)를 참고하세요.

</details>

<details>
<summary><strong>개발</strong></summary>

**Tauri 2 · React · TypeScript · Rust · SQLite**로 개발했습니다.

현재 유지·관리하는 데스크톱 프로젝트는 [`app-next`](app-next/README.md)에 있습니다. 개발 요구 사항과 명령은 해당 문서에서, 부모와 자식 스킬의 라우팅 규칙은 [Skill Router Standard](docs/skill-router-standard.md)에서 확인할 수 있습니다.

</details>

---

제작: **FrancisZhu**.
