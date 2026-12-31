<p align="center"><a href="README.md">简体中文</a> &nbsp;·&nbsp; <a href="README.en.md">English</a> &nbsp;·&nbsp; <a href="README.ja.md">日本語</a> &nbsp;·&nbsp; <strong>한국어</strong></p>

<h1 align="center">
  <img src="public/mark.svg" width="84" height="84" alt=""><br>
  QuotaWink
</h1>

<p align="center"><strong>AI 한도를 한눈에</strong></p>

<p align="center">Mac 노치에서 Claude Code, Codex, Gemini의 작업 진행 상황과 남은 한도, 초기화 시각을 확인하세요.</p>

<p align="center"><a href="https://github.com/ws0325/quotawink/releases/download/v2.0.2/QuotaWink-2.0.2-macOS-arm64.dmg"><img src="docs/images/get-mac-ko.svg" width="172" height="44" alt="Mac용 다운로드"></a></p>

<p align="center"><sub>macOS 14+ · Apple silicon</sub><br>
  <a href="https://github.com/ws0325/quotawink/releases/tag/v2.0.2">2.0.2 릴리스 노트</a> &nbsp;·&nbsp; <a href="docs/GUIDE.ko.md">사용 설명서</a></p>

<p align="center"><img src="docs/images/quotawink-quota-ko.png" width="640" alt="Claude Code, Codex, Gemini의 한도 사용률과 다음 초기화 시각"></p>

<p align="center"><sub>예시 데이터로 촬영한 Mac 앱 화면입니다.</sub></p>

## 어떤 작업에 내 확인이 필요할까?

Claude Code에 리팩터링을, Codex에 테스트를, Gemini에 변경 사항 검토를 맡기고 편집기로 돌아오세요. 노치 양쪽에 도구 아이콘과 현재 상태가 표시돼 승인이 필요한 순간을 바로 알 수 있습니다.

<p align="center"><img src="docs/images/quotawink-island-ko.png" width="337" alt="왼쪽은 생각 중인 Codex, 오른쪽은 생성 중인 Claude Code"></p>

**포인터를 올려 미리 보고, 클릭해서 자세히 보세요.** 세션별로 이번 작업에 걸린 시간과 토큰 수가 표시됩니다. 평균 속도는 출력 기록이 있고 작업이 진행 중일 때만 나타납니다. 핀으로 고정하면 편집기로 돌아와도 패널이 열려 있습니다.

<p align="center"><img src="docs/images/quotawink-sessions-ko.png" width="640" alt="진행 중인 작업 두 개는 평균 속도를 표시하고 완료된 작업에는 표시하지 않는 세션 목록"></p>

**노치가 없는 Mac에서도 쓸 수 있습니다.** 화면 상단 중앙에 두거나 메뉴 막대의 눈 모양 아이콘을 눌러 여세요. 실행 중에만 표시하도록 설정하면 쉴 때는 자리를 차지하지 않습니다.

## One Reset · Tibo의 초기화 공지를 한곳에서

이번 주에 남은 한도로 오늘 밤 테스트를 한 번 더 돌려도 될까요? **⌘2**로 One Reset을 열어 Codex 알림을 켜세요. Tibo가 초기화 기한을 공지하면 내 시간대에 맞춰 카운트다운이 시작됩니다.

<p align="center"><img src="docs/images/quotawink-reset-ko.jpg" width="100%" alt="지난 공개 초기화 시각과 다음 예고 기한을 함께 표시하는 One Reset"></p>

**‘내일 오전 8시까지’는 기한입니다.** 시간이 지나도 실제 초기화가 확인될 때까지는 확인 대기로 남습니다. 일괄 초기화가 확인되면 연결한 계정을 조회합니다. 내 한도가 실제로 회복됐을 때만 전후 사용률을 알려 줍니다.

원하는 출처만 켜세요. 기본값은 모두 꺼짐입니다. 공개 공지를 조회할 때 계정이나 사용량 정보를 보내지 않습니다.

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## 구독료만큼 쓰고 있을까?

한 달에 **20달러**를 내고 같은 결제 기간에 API 요금 기준으로 **60달러**만큼 썼다면 구독료의 **3배**를 사용한 셈입니다. 실제 지출은 20달러로 기록합니다. 따로 결제한 종량제 API 요금은 배수 계산에서 제외합니다.

<p align="center"><img src="docs/images/quotawink-dashboard-ko.jpg" width="100%" alt="도구별 일일 사용량과 API 환산 금액, 실제 지출을 구분한 대시보드"></p>

막대를 클릭해 날짜를 고정하고 범례에서 도구를 선택하면 사용량이 급증한 날의 내역을 볼 수 있습니다. 모델, 프로젝트, 날짜별로도 확인하세요. 가격을 모르는 모델은 따로 표시되며 나중에 단가를 입력해 다시 계산할 수 있습니다.

<details>
<summary>모델별 내역과 53주간의 사용 기록 보기</summary>

<p align="center"><img src="docs/images/quotawink-history-ko.jpg" width="100%" alt="모델별 비용과 달력 형태의 사용 기록"></p>

</details>

## 계정별로 한도를 보고, 여러 기기의 사용량은 한곳에서

- **업무용 계정과 개인 계정 구분.** **⌘5**로 계정 화면을 여세요. 개별 로그인을 지원하는 클라이언트는 시스템 계정을 포함해 플랫폼마다 최대 세 개까지 관리할 수 있습니다. 노치에는 기본 계정이 표시됩니다.
- **여러 기기에서 사용.** Mac과 Windows에서 같은 비공개 폴더나 GitHub 비공개 저장소를 선택하세요. 같은 사용 기록은 한 번만 집계합니다.
- **기본 저장 위치는 내 기기.** 로그인 없이도 지원하는 로컬 사용 기록을 집계합니다. 대화 본문과 코드는 저장하지 않습니다. 동기화를 켜면 사용량 메타데이터만 공유하고 청구 내역과 인증 정보는 전송하지 않습니다. 파일에 별도 암호화를 적용하지 않으므로 비공개 위치를 사용하세요.

## 설치 및 업데이트

**[QuotaWink 2.0.2 · Mac ↓](https://github.com/ws0325/quotawink/releases/download/v2.0.2/QuotaWink-2.0.2-macOS-arm64.dmg)** &nbsp; [SHA-256](https://github.com/ws0325/quotawink/releases/download/v2.0.2/SHA256SUMS-2.0.2.txt)

응용 프로그램 폴더로 드래그해 실행한 뒤 메뉴 막대의 눈 모양 아이콘을 클릭하세요. 기존 버전은 아이콘을 우클릭해 업데이트를 확인하세요.

**Argus AI Usage에서 업데이트할 때**　기존 사용 기록과 설정, 동기화 폴더를 그대로 사용합니다. Finder에 이전 이름이 남아 있다면 [이름 변경 방법](docs/GUIDE.ko.md#설치-및-업데이트)을 확인하세요.

**[QuotaWink 2.0.2 · Windows x64 ↓](https://github.com/ws0325/quotawink/releases/download/v2.0.2/Argus-AI-Usage-2.0.2-Windows-x64.exe)** &nbsp; [SHA-256](https://github.com/ws0325/quotawink/releases/download/v2.0.2/SHA256SUMS-2.0.2.txt)

Windows 버전의 이름도 QuotaWink로 바뀌었습니다. 이전 버전에서 업데이트할 수 있도록 설치 파일 이름과 설치 경로는 그대로 유지합니다. 기존 기록과 설정도 이어서 사용할 수 있습니다.

<sub>앱 내 업데이트는 서명을 검증합니다. Mac 앱은 로컬 서명만 적용했으며 Apple 공증을 받지 않았습니다. Windows 설치 파일에는 Authenticode 서명이 없습니다.</sub>

---

[사용 설명서](docs/GUIDE.ko.md) · [지원 도구](docs/PLATFORMS.md) · [변경 기록](CHANGELOG.md) · [이전 성능 측정 결과](docs/PERFORMANCE.md) · [빌드 및 테스트](docs/ARCHITECTURE.md) · [의견 보내기](https://github.com/ws0325/quotawink/issues)

[GNU AGPL v3 (AGPL-3.0-only)](LICENSE) · [Codex Island](mac/CodexIsland-MIT.txt) · [타사 라이선스](docs/THIRD_PARTY.md)
