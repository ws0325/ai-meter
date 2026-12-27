<p align="center"><a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <strong>한국어</strong></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>한도가 초기화되기 전에 얼마나 더 쓸 수 있을까요?</strong><br>
  Mac 노치 양쪽에서 Claude Code와 Codex 한도를 확인하세요. Windows로 옮겨도 두 기기의 토큰 사용량과 API 환산 비용을 한곳에서 볼 수 있습니다.
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-macOS-arm64.dmg"><img src="docs/images/get-mac-ko.svg" width="151" height="42" alt="Mac · Apple Silicon DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows · x64 EXE"></a>
</p>

<p align="center">macOS 14+ · Apple Silicon &nbsp; | &nbsp; Windows x64 &nbsp; | &nbsp; <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.7.0">v1.7.0 · 릴리스 노트</a></p>

<p align="center"><a href="#mac"><strong>1.7 새 기능 · Mac 스마트 전환</strong></a> &nbsp; · &nbsp; <a href="#one-reset">One Reset</a> &nbsp; · &nbsp; <a href="#windows">Windows 실시간 표시줄</a> &nbsp; · &nbsp; <a href="#설치-및-업데이트">설치 및 업데이트</a></p>

<picture>
  <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/notch-ko.webp">
  <img src="docs/images/notch-ko.jpg" alt="Mac 노치에 포인터를 올려 한도와 초기화 시간을 확인하고 클릭해 차트를 바꾸는 모습" width="100%">
</picture>
<p align="center"><sub>데모에는 예시 데이터와 연출한 Mac 이미지를 사용했습니다. 일부 이미지는 1.6 버전이며 1.7부터는 기본 창에 어두운 테마를 적용했습니다.</sub></p>

**1.6.0에서 업데이트하려면** Mac 메뉴 막대의 Argus를 마우스 오른쪽 버튼으로 클릭하고 ‘업데이트 확인…’을 선택하세요. Windows x64 버전은 기본 창에서 업데이트할 수 있습니다. 기존 Universal 또는 x86 버전은 [처음 한 번만 수동으로 전환](#설치-및-업데이트)하세요.

## Mac

‘스마트 전환’을 켜고 평소에는 노치 양쪽에 Claude Code와 Codex를 두세요. Gemini에 작업을 맡기면 한 자리가 잠시 Gemini로 바뀝니다. 작업을 마치면 8초간 체크 표시가 뜬 뒤 ‘대기 중’으로 바뀝니다. 변경 사항을 읽고 테스트를 돌리는 동안 패널이 나타났다 사라지기를 반복하지 않습니다.

**다음 리팩터링은 어느 쪽에 맡길까요?**

Codex는 5시간 한도의 <strong>86%</strong>를 썼고, 초기화까지 **2시간 24분** 남았습니다. 옆에 있는 Claude Code는 <strong>46%</strong>를 썼네요. 편집기를 떠나지 않고도 두 도구의 상황을 한눈에 볼 수 있습니다.

![노치에 포인터를 올리면 양쪽에 Codex와 Claude Code의 사용률과 초기화까지 남은 시간이 표시됩니다.](docs/images/hover-ko.png)

노치를 클릭한 다음 ‘사용’을 ‘잔여’로 바꿔 보세요. 이제 남은 한도가 <strong>14%</strong>와 <strong>54%</strong>로 표시됩니다. **C** 키로 선 그래프를 선택하면 Argus를 실행한 뒤 어느 시점에 한도가 빠르게 줄었는지도 알 수 있습니다.

- **자주 쓰는 도구를 고르세요.** <strong>⌘6</strong>을 눌러 ‘아일랜드 및 메뉴 막대’에서 일곱 가지 도구 중 한두 개를 선택하세요. ‘스마트 전환’은 실행 중인 도구를 우선 표시합니다. 선택한 도구를 계속 보려면 ‘고정만 표시’, 유휴 상태에 숨기려면 ‘실시간만 표시’를 선택하세요.
- **이번 요청만 확인하세요.** 패널을 열면 항상 ‘한도’가 먼저 보입니다. 도구 이름 옆의 상태를 클릭하면 ‘실시간 세션’에서 이번 요청의 경과 시간, 토큰 수와 측정 가능한 경우 생성 속도(tok/s)를 볼 수 있습니다. 생각 중에는 속도를 숨깁니다. 완료 후 최대 6분간 표시되며 대기 중에 ×를 눌러 숨길 수 있습니다.
- **노치가 없어도 됩니다.** 메뉴 막대 아이콘을 클릭하고 **← →** 키로 ‘한도’, ‘사용량 및 비용’, ‘실시간 세션’을 전환하세요. ‘사용량 및 비용’에서는 오늘, 이번 주, 이번 달의 토큰 수와 API 환산 비용을 함께 확인할 수 있습니다. **Esc** 키로 닫습니다.

## One Reset

**코드 리뷰를 오늘 밤에 맡길까요, 내일 아침으로 미룰까요?**

Codex 한도가 40% 남아 있는데 One Reset에 내일 아침 **8시까지** 한도가 초기화된다는 공지가 떴습니다. 내 계정도 대상이라면 오늘 밤에 중요한 변경 사항부터 검토하고 내일은 새 한도로 리팩터링을 시작할 수 있어요.

<p align="center"><img src="docs/images/one-reset-ko.png" width="650" alt="Codex의 지난번 초기화 시각과 다음 초기화 기한"></p>

‘한도 및 초기화’에서 <strong>One Reset</strong>을 여세요. Mac에서는 기본 창 오른쪽 위에 있는 <strong>One Reset</strong>을 눌러도 됩니다. Codex, Claude, Gemini 알림은 기본적으로 모두 꺼져 있습니다. 필요한 알림만 켜고 패널에서 원문을 확인하세요. MCP를 직접 설정하거나 API 키를 입력할 필요가 없습니다.

왼쪽은 지난번, 오른쪽은 다음 초기화 시각입니다. 공지에 ‘8시까지’라고 적혀 있다면 기한을 그대로 표시합니다. 예고된 시각이 없으면 ‘미공개’로 표시합니다. 실제로 한도가 회복됐는지는 ‘한도 및 초기화’에서 확인하세요.

<details>
<summary><strong>Claude와 Gemini 패널 보기</strong></summary>

<p align="center">
  <img src="docs/images/one-reset-claude-ko.png" width="48%" alt="Claude 초기화 크레딧 상태">
  <img src="docs/images/one-reset-gemini-ko.png" width="48%" alt="다음 초기화 시각이 공개되지 않은 Gemini">
</p>

직접 사용해야 하는 Claude 초기화 크레딧은 따로 표시합니다. Gemini 패널에는 Antigravity의 공개 공지가 표시됩니다. 각 사이트는 개별적으로 확인하며, 계정 정보나 사용 기록을 보내지 않습니다. 알림 설정은 이 기기에만 저장됩니다.

</details>

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## Windows

도구가 작동하면 **화면 왼쪽 아래 작업 표시줄 위**에 작은 패널이 나타납니다. 포인터를 올려 한도와 초기화 시각을 확인하거나 클릭해 최근 7일간의 토큰 수와 요청 건수를 살펴보세요. 같은 도구의 세션은 하나로 묶어 최대 두 개까지 표시합니다. 활동이 없으면 자동으로 사라집니다. 사이드바의 ‘실시간 표시줄’에서 끌 수 있습니다.

<p align="center"><img src="docs/images/live-1.6-ko.png" width="360" alt="Windows 실시간 패널에서 한도와 최근 7일 그래프를 보여 주는 예시"></p>

## 얼마나 썼고, 실제로 얼마를 냈을까요?

Mac의 SwiftUI 대시보드에서 최근 14일을 선택하세요. 위쪽에서 계정별 한도를 확인하고 아래 그래프에서 사용량이 늘어난 날을 찾을 수 있습니다.

![Claude Code와 Codex의 한도, 사용량 추이, 지출을 보여 주는 Mac 대시보드 예시](docs/images/dashboard-1.7-ko.png)

예시에서는 Claude Code와 Codex로 **요청 958건**을 보내 **약 6,378만 토큰**을 사용했습니다. 금액은 중국 위안화 기준입니다.

| 금액 | 의미 |
| --- | --- |
| **284.80위안** 실제 지출 | 이 기간에 기록한 결제액의 합계입니다. |
| **700.10위안** API 환산액 | 입력, 출력, 캐시 등으로 나눠 모델별 API 단가를 적용한 금액입니다. |

월 20달러 요금제라면 구독료를 한 달에 한 번만 기록하세요. API 환산액은 지출에 더해지지 않습니다. 사용량이 갑자기 늘었다면 프로젝트나 모델별로 살펴보세요. ‘비용 및 예산’에서 구독과 결제 내역을 기록하고 프로젝트별 월 예산을 설정하세요.

## Mac에서 코딩하고 Windows에서 테스트해도 사용량은 한곳에

두 컴퓨터의 ‘데이터 및 설정 → 기기 동기화’에서 같은 **OneDrive, iCloud Drive 또는 Google Drive** 개인 폴더를 선택하세요. [GitHub CLI](https://cli.github.com/)를 쓰면 GitHub 계정이 달라도 됩니다. 전용 비공개 저장소를 초기화하고 양쪽 계정에 읽기와 쓰기 권한을 부여하세요. 별도로 서버를 운영할 필요가 없습니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sync-ko-dark.png">
  <img src="docs/images/sync-ko.png" alt="기기 동기화 화면에서 Mac과 Windows의 사용량과 합계를 확인하는 모습" width="100%">
</picture>

전체 기간을 보면 Mac에서 336건, Windows에서 84건을 기록했습니다. 두 기기를 합쳐 총 <strong>약 4,599만 토큰</strong>을 사용했습니다.

**매달 전체 기록을 다시 가져와도 되나요?** 요청 ID가 같고 내용도 같은 기록은 건너뜁니다. 같은 ID의 토큰 수가 수정된 경우 가져오기를 확인하면 기존 기록을 바꾸고 요청 당시 단가로 API 환산액을 다시 계산합니다. 실제 결제 내역은 그대로 유지됩니다.

**OneDrive에서 동기화할 파일이 줄었습니다.** 모든 기기를 1.5.5 이상으로 업데이트하세요. 이전 기록은 묶어서 저장하고 평소에는 새 사용량만 동기화합니다. 테스트에서는 기록 23,085건이 파일 두 개에 담겼습니다.

## 오늘 설치해도 어제 쓴 토큰까지

1. **설치하고 대시보드를 여세요.** Mac에서는 DMG를 열고 Argus를 응용 프로그램 폴더로 옮깁니다. Windows에서는 EXE를 실행하고 드라이브와 폴더를 선택하면 대시보드가 별도 창으로 열립니다. 창을 닫은 후에는 트레이 아이콘을 클릭해 다시 열 수 있습니다.
2. **지난 기록을 살펴보세요.** 처음 실행하면 Claude Code, Codex와 보관된 세션, OpenCode, Gemini CLI, Qwen Code, Kimi Code, ZCode의 [지원 로그](docs/PLATFORMS.md)를 자동으로 읽습니다. 로그인 없이 로컬 기록을 볼 수 있습니다.
3. **한도를 보려면 계정을 연결하세요.** ‘한도 및 초기화’에서 공식 클라이언트로 로그인하고 ‘연결 및 확인’을 선택합니다. Mac에서 <strong>⌘F</strong>를 누르면 예산, 환율, 동기화 같은 기능을 바로 찾을 수 있습니다.

**데스크톱 앱만으로도 사용량을 집계합니다.** Windows에서는 Codex와 Claude Code의 로컬 로그를 찾습니다. ‘한도 및 초기화’에서 ‘다시 감지’를 누르면 로컬 기록과 계정 한도 확인 상태를 각각 볼 수 있습니다. 토큰을 집계하려고 CLI를 따로 설치할 필요가 없습니다.

**Gemini 사용자라면** Google 공식 [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/)에 로그인한 뒤 ‘한도 및 초기화 → Gemini · Antigravity’에서 5시간 한도와 주간 한도를 확인하세요. 기존 Gemini CLI의 토큰 기록은 별도로 집계합니다.

## 설치 및 업데이트

| 다운로드 | 1.6.0에서 업데이트 |
| --- | --- |
| [Mac · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-macOS-arm64.dmg) | macOS 14 이상. 기존 Universal 버전도 메뉴 막대에서 바로 업데이트할 수 있습니다. |
| [Windows · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe) | Intel 또는 AMD x64 PC. 기본 창에서 ‘업데이트 다운로드’를 누른 뒤 ‘지금 다시 시작’을 선택하세요. |

**1.5.0 이하 버전을 사용 중이라면** Argus를 종료하고 처음 한 번만 최신 버전을 직접 설치하세요. 이후에는 앱에서 업데이트할 수 있습니다.

**Windows에서 Universal 또는 x86 버전을 설치하셨나요?** 기존 업데이트 도구는 원래 설치 파일 이름으로 새 버전을 찾습니다. x64 PC라면 Argus를 종료한 뒤 [x64 설치 파일](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe)을 받아 같은 폴더에 한 번만 덮어 설치하세요. 장부와 설정은 그대로 유지되며 다음부터는 앱에서 업데이트할 수 있습니다.

Intel Mac, Windows ARM64, 32비트 Windows는 [1.5.6](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6)이 마지막 지원 버전입니다.

앱 내 업데이트는 서명을 확인합니다. Mac 앱은 임시 서명되었으며 Apple 공증을 받지 않았습니다. Windows 설치 파일에는 Authenticode 서명이 없습니다. 직접 다운로드할 때는 아래 SHA-256 값으로 파일을 확인하세요.

[SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/SHA256SUMS-1.7.0.txt) · [릴리스 노트](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.7.0) · [변경 기록(중국어)](CHANGELOG.md)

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

[MIT 라이선스](LICENSE) © 2026 ws0325 · [노치 상호작용 참고 자료](mac/CodexIsland-MIT.txt) · [서드 파티 고지](docs/THIRD_PARTY.md)
