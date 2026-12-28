<p align="center"><a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <strong>한국어</strong></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>고개를 살짝 들면 작업 상태와 남은 한도가 보입니다.</strong><br>
  Claude Code, Codex, Gemini를 Mac 노치에서 확인하세요. Tibo가 초기화를 예고하면 One Reset이 남은 시간을 알려 줍니다.
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/Argus-AI-Usage-1.9.0-macOS-arm64.dmg"><img src="docs/images/get-mac-ko.svg" width="151" height="42" alt="Mac · Apple Silicon DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows · x64 EXE"></a>
</p>

<p align="center">macOS 14+ · Apple Silicon &nbsp; | &nbsp; Windows x64 · 1.8.3 &nbsp; | &nbsp; <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.9.0">Mac 1.9.0 · 릴리스 노트</a></p>

<p align="center"><a href="#mac"><strong>Mac 1.9 · 실시간 세션 고정하기</strong></a> &nbsp; · &nbsp; <a href="#one-reset">One Reset</a> &nbsp; · &nbsp; <a href="#windows">Windows 실시간 표시줄</a> &nbsp; · &nbsp; <a href="#설치-및-업데이트">설치 및 업데이트</a></p>

<p align="center"><img src="docs/images/island-1.9-ko.png" width="620" alt="Claude는 생성 중, Gemini는 생각 중"></p>

<p align="center"><sub>1.9 Mac 창과 아일랜드에 예시 데이터를 표시한 화면입니다. 공지 시각은 설명용입니다.</sub></p>

## Mac

Claude에 코드 리뷰를, Codex에 테스트를 맡기고 편집기로 돌아오세요. 화면 위쪽에 **48 tok/s**가 보이면 Claude가 아직 작성 중입니다. 초록색 체크는 Codex가 끝났다는 뜻입니다. 노치를 클릭하면 작업별 시간과 토큰 수, 한도를 한눈에 볼 수 있습니다.

<p align="center"><img src="docs/images/sessions-1.9-ko.png" width="680" alt="생성 중, 생각 중, 완료 상태를 보여 주는 아일랜드"></p>

**편집기로 돌아가도 작업 진행 상황이 보입니다.** 핀을 누르면 패널이 열린 채로 유지됩니다. 편집기에서 Esc를 눌러도 닫히지 않습니다. 다른 회사의 모델이 토큰의 절반을 넘게 차지하면 ‘사용량 및 비용’에서 도구 이름 아래에 해당 모델 계열이 표시됩니다.

‘설정 → Dynamic Island’에서 자주 쓰는 도구를 한두 개 고르세요. 스마트 전환을 켜면 새로 작업을 시작한 도구가 잠시 그 자리에 나타납니다. 노치가 없는 Mac은 메뉴 막대에서 열 수 있습니다.

**⌘3**으로 실시간 세션과 최근 60초 사용량을 확인하세요. 속도는 로그에 충분한 정보가 있을 때만 표시합니다. ‘생각 중’은 실행 상태입니다. 대화 본문이나 모델의 추론 내용은 표시하거나 저장하지 않습니다.

## One Reset

**Tibo가 초기화 버튼을 누를 때까지 X를 새로 고침할 필요가 없습니다.**

**⌘2**로 One Reset을 열고 Codex 공지를 켜세요. ‘내일 오전 8시까지’라는 예고가 나오면 사이드바와 개요, One Reset에 현지 시간 기준으로 남은 시간이 표시됩니다. 남은 한도로 테스트를 한 번 더 돌릴 수 있습니다.

<p align="center"><img src="docs/images/reset-1.9-ko.jpg" width="100%" alt="Codex 공개 초기화 예고와 현지 시간 기준 카운트다운"></p>

‘8시까지’는 마감 시각입니다. 시간이 지나도 확인 대기와 실제 초기화 소식을 구분합니다. 예정 시각과 실제 시각을 모두 알면 얼마나 빨라졌거나 늦어졌는지 표시합니다. 예고가 없으면 미발표로 남겨 둡니다. 개인 한도는 ‘계정’에서 다시 확인하세요.

**내 5시간 한도는 언제 돌아올까요?** ‘내 한도’에서 계정 주기에 맞춰 미리 알림을 설정하세요. 공개 알림은 출처별로 직접 켤 수 있습니다. Codex용 MCP 클라이언트가 내장되어 있고 조회 시 개인 계정이나 사용량을 전송하지 않습니다.

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## 이번 달 구독료로 얼마나 썼을까요?

<p align="center"><img src="docs/images/dashboard-1.9-ko.jpg" width="100%" alt="계정 한도, 사용량 추세와 실제 지출을 보여 주는 새 Mac 개요 화면"></p>

**⌘1**로 ‘개요’를 열고 모델을 검색하면 합계, 차트, 상세 내역이 함께 바뀝니다. 예시 화면의 요청 958건을 API 요금으로 환산하면 약 **¥665.35**이고, 실제 지출은 **¥284.80**입니다. 환산액은 지출에 더하지 않습니다.

**⌘4**로 ‘지출’을 여세요. 월 구독료가 20달러이고 같은 결제 기간에 같은 플랫폼에서 API 요금 기준 60달러만큼 썼다면 구독 가치는 **3배**입니다. 별도의 종량제 지출은 계산에서 빠집니다. ‘단가’에서 누락된 모델과 이전 요금을 확인할 수 있으며 직접 입력한 가격이 우선합니다.

### 지난 53주 돌아보기

‘사용 기록’의 날짜 위에 포인터를 올리면 그날의 토큰 수, 환산 비용, 가장 많이 쓴 도구가 보입니다. ‘공유 카드 만들기’에서 이번 주, 이번 달 또는 최근 30일을 선택하세요. 이미지는 Mac에서 만들며 계정과 프로젝트 이름은 넣지 않습니다. 금액도 기본으로 숨깁니다.

<p align="center"><img src="docs/images/history-1.9-ko.jpg" width="100%" alt="개요의 모델별 사용 내역과 주별 사용 기록"></p>

## Mac에서 코딩하고 Windows에서 테스트해도 사용량은 한곳에

Mac에서 **⌘6**으로 ‘데이터 → 동기화’를 열거나 Windows에서 ‘데이터 및 설정 → 기기 동기화’를 여세요. 두 컴퓨터에서 같은 **OneDrive, iCloud Drive 또는 Google Drive** 개인 폴더를 선택하세요. [GitHub CLI](https://cli.github.com/)를 쓰면 GitHub 계정이 달라도 됩니다. 전용 비공개 저장소를 초기화하고 양쪽 계정에 읽기와 쓰기 권한을 부여하세요. 별도로 서버를 운영할 필요가 없습니다.

**매달 전체 기록을 다시 가져와도 되나요?** 요청 ID가 같고 내용도 같은 기록은 건너뜁니다. 같은 ID의 토큰 수가 수정된 경우 가져오기를 확인하면 기존 기록을 바꾸고 요청 당시 단가로 API 환산액을 다시 계산합니다. 실제 결제 내역은 그대로 유지됩니다.

**OneDrive에서 동기화할 파일이 줄었습니다.** 모든 기기를 1.5.5 이상으로 업데이트하세요. 이전 기록은 묶어서 저장하고 평소에는 새 사용량만 동기화합니다. 테스트에서는 기록 23,085건이 파일 두 개에 담겼습니다.

## Windows

도구가 작동하면 **화면 왼쪽 아래 작업 표시줄 위**에 작은 패널이 나타납니다. 포인터를 올려 한도와 초기화 시각을 확인하거나 클릭해 최근 7일간의 토큰 수와 요청 건수를 살펴보세요. 같은 도구의 세션은 하나로 묶어 최대 두 개까지 표시합니다. 활동이 없으면 자동으로 사라집니다. 사이드바의 ‘실시간 표시줄’에서 끌 수 있습니다.

## 오늘 설치해도 어제 쓴 토큰까지

처음 열면 이 Mac에서 찾은 도구부터 보여 줍니다. 계정을 연결하고 노치 양쪽에 표시할 도구를 고르거나 나중에 설정해도 됩니다.

<p align="center"><img src="docs/images/welcome-1.9-ko.jpg" width="720" alt="Mac에서 처음 찾은 도구와 기록 수"></p>

1. **설치하고 대시보드를 여세요.** Mac에서는 DMG를 열고 Argus를 응용 프로그램 폴더로 옮깁니다. Windows에서는 EXE를 실행하고 드라이브와 폴더를 선택하면 대시보드가 별도 창으로 열립니다. 창을 닫은 후에는 트레이 아이콘을 클릭해 다시 열 수 있습니다.
2. **지난 기록을 살펴보세요.** 처음 실행하면 Claude Code, Codex와 보관된 세션, OpenCode, Gemini CLI, Qwen Code, Kimi Code, ZCode의 [지원 로그](docs/PLATFORMS.md)를 자동으로 읽습니다. 로그인 없이 로컬 기록을 볼 수 있습니다.
3. Mac의 **⌘5** ‘계정’ 또는 Windows의 ‘한도 및 초기화’에서 공식 클라이언트를 확인하세요. **⌘F**로 Mac 기능을 검색할 수 있습니다.

**데스크톱 앱만으로도 사용량을 집계합니다.** Windows에서는 Codex와 Claude Code의 로컬 로그를 찾습니다. ‘한도 및 초기화’에서 ‘다시 감지’를 누르면 로컬 기록과 계정 한도 확인 상태를 각각 볼 수 있습니다. 토큰을 집계하려고 CLI를 따로 설치할 필요가 없습니다.

**Gemini 사용자라면** Google 공식 [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/)에 로그인한 뒤 ‘Mac 계정 / Windows 한도 및 초기화 → Gemini · Antigravity’에서 5시간 한도와 주간 한도를 확인하세요. 기존 Gemini CLI의 토큰 기록은 별도로 집계합니다. Mac에서는 요금제도 자동으로 확인합니다. 확인되지 않으면 ‘계정’에서 직접 선택하세요. 요금제를 고르기만 해서는 지출이 추가되지 않습니다.

## 설치 및 업데이트

| 다운로드 | 앱 내 업데이트 |
| --- | --- |
| [Mac 1.9.0 · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/Argus-AI-Usage-1.9.0-macOS-arm64.dmg) | macOS 14 이상. 기존 Universal 버전도 메뉴 막대에서 바로 업데이트할 수 있습니다. |
| [Windows 1.8.3 · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe) | Intel 또는 AMD x64 PC. 오른쪽 아래에서 ‘지금 업데이트’(이전 버전은 ‘업데이트 다운로드’)를 누른 뒤 ‘지금 다시 시작’을 선택하세요. |

**1.5.0 이하 버전을 사용 중이라면** Argus를 종료하고 처음 한 번만 최신 버전을 직접 설치하세요. 이후에는 앱에서 업데이트할 수 있습니다.

**Windows에서 Universal 또는 x86 버전을 설치하셨나요?** 기존 업데이트 도구는 원래 설치 파일 이름으로 새 버전을 찾습니다. x64 PC라면 Argus를 종료한 뒤 [x64 설치 파일](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe)을 받아 같은 폴더에 한 번만 덮어 설치하세요. 장부와 설정은 그대로 유지되며 다음부터는 앱에서 업데이트할 수 있습니다.

Intel Mac, Windows ARM64, 32비트 Windows는 [1.5.6](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6)이 마지막 지원 버전입니다.

앱 내 업데이트는 서명을 확인합니다. Mac 앱은 임시 서명되었으며 Apple 공증을 받지 않았습니다. Windows 설치 파일에는 Authenticode 서명이 없습니다. 직접 다운로드할 때는 아래 SHA-256 값으로 파일을 확인하세요.

[Mac SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.9.0/SHA256SUMS-1.9.0.txt) · [Windows SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/SHA256SUMS-1.8.3.txt) · [릴리스 노트](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.9.0) · [변경 기록(중국어)](CHANGELOG.md)

<details>
<summary><strong>어떤 데이터를 동기화하나요? 클라우드 세션도 포함되나요?</strong></summary>

기본적으로 데이터는 기기에 저장됩니다. 직접 동기화를 켜면 시간, 도구, 모델, 토큰 세부 내역, 중복 확인용 식별자 등 사용량 정보만 공유됩니다. 대화, 코드, 인증 정보, 프로젝트 이름, 청구 내역, 계정 한도는 동기화 파일에 들어가지 않습니다. 파일은 압축되며 추가 암호화는 적용되지 않습니다. 비공개 위치를 선택하세요. 저장소 공동 작업자는 데이터를 볼 수 있고 연결을 해제해도 Git 기록은 남습니다.

기기에서 로그가 한동안 기록되지 않으면 실행 중인 작업도 끝난 것으로 표시될 수 있습니다. Antigravity의 활동은 파일 수정 시간과 크기만으로 확인하므로 토큰 수와 생성 속도는 계산할 수 없습니다. Claude 클라우드 세션은 계정 한도를 소모할 수 있습니다. 토큰까지 집계하려면 [사용량이 포함된 기록을 내보낸 뒤](docs/claude-export.ko.txt) 가져오세요. 한도 사용률이나 컨텍스트 점유율로 누락된 토큰 수를 추정하지 않습니다.

</details>

<details>
<summary><strong>Mac에서 CPU와 메모리, 전력을 얼마나 쓰나요?</strong></summary>

**1.6.0 개발 버전 대기 상태**에서 평균 CPU 사용률은 **0.0416%**, 메모리는 **59.61 MiB**, CPU 전력은 **0.737 mW**였습니다. M1 Pro에서 테스트 로그 1,000개를 사용해 약 2분간 측정했습니다. 기본 창을 닫고 계정 확인, 동기화, 초기화 알림을 껐으며 전력은 테스트 프로세스의 CPU 사용분만 포함합니다.

**Argus AI Usage 1.5.0** · Apple M1 Pro, 메모리 32GB, macOS 27.2.1에서 측정한 평균값입니다. 메뉴 막대에서 약 6분간 대기한 상태와 코딩 중 약 3분간 메인 창을 열어 둔 상태를 측정했습니다.

| 평균 | 대기 중 | 메인 창 |
| --- | ---: | ---: |
| CPU | 0.057% | 0.826% |
| 메모리 | 55.8 MiB | 257.65 MiB |
| CPU 전력 | 0.515 mW | 3.769 mW |

대기 테스트에는 모의 로그 1,000개를 사용했고 계정 조회와 동기화는 껐습니다. 메인 창 테스트에는 실제 기록을 사용했습니다. CPU 100%는 논리 코어 하나에 해당하며 전력은 관련 프로세스의 CPU 사용분만 집계했습니다. [측정 방법과 전체 결과](docs/PERFORMANCE.md)

</details>

<details>
<summary><strong>소스에서 빌드하기</strong></summary>

Node.js 24.24에서 `npm ci`, `npm run check`, `npm test`를 차례로 실행합니다. Mac은 Xcode 명령어 도구를 설치하고 `npm run mac`을 실행하세요. Windows는 Go와 NSIS를 설치하고 `npm run windows`를 실행하세요. [구조와 테스트 안내(중국어)](docs/ARCHITECTURE.md)

</details>

[전체 사용 가이드(중국어)](docs/GUIDE.zh-CN.md) · [지원 도구와 파일 형식(중국어)](docs/PLATFORMS.md) · [문제 신고 및 기능 제안](https://github.com/ws0325/argus-ai-usage/issues)

[GNU AGPL v3 (AGPL-3.0-only)](LICENSE) © 2026 ws0325 · [노치 상호작용 참고 자료](mac/CodexIsland-MIT.txt) · [서드 파티 고지](docs/THIRD_PARTY.md)
