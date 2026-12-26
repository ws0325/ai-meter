[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Argus AI Usage

**어떤 도구가 작업 중인지, 한도가 얼마나 남았는지, 언제 초기화되는지 Mac 메뉴 막대에서 확인하세요.** 여러 대의 Mac과 Windows PC에서 사용한 토큰도 한곳에 모아 볼 수 있습니다.

![Mac 화면 상단에 펼친 Argus 한도 패널](docs/images/notch-ko.jpg)

*1.5.0 미리 보기 버전입니다. Mac 배경은 생성 이미지이며, 화면에는 실제 UI 구성 요소와 예시 데이터를 사용했습니다.*

## 다운로드

현재 공개된 안정 버전은 기존 이름을 쓰는 **AI Meter 1.4.1**입니다. 아래에서 소개하는 노치 패널, 4개 언어 사용 안내, GitHub 비공개 저장소 동기화는 **Argus AI Usage 1.5.0 미리 보기 버전**에서 추가되었습니다.

| 기기 | 파일 |
| --- | --- |
| **macOS 14+** | [Universal DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.dmg) · [Universal ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.zip) |
| Apple Silicon · M1, M2, M3, M4… | [arm64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-arm64.zip) |
| Intel Mac | [x64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-x64.zip) |
| Windows | [Universal EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-Universal.exe) · [x64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x64.exe) · [ARM64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-arm64.exe) · [x86](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x86.exe) |

[릴리스 노트](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.4.1) · [SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/SHA256SUMS-1.4.1.txt)

Mac 앱은 임시 서명을 사용하며 Apple 공증을 받지 않았습니다. Windows 설치 파일은 서명되지 않았습니다. 실행 전에 SHA-256을 확인하세요.

## 코드를 작성하면서 사용량 확인하기

![포인터를 올리면 표시되는 두 도구의 상태](docs/images/hover-ko.png)

- **도구 하나에 한 자리만 사용합니다.** Codex 세션이 여러 개여도 하나로 묶습니다. 세 개 이상이 작업 중이면 그중 오늘 토큰을 가장 많이 사용한 두 도구를 좌우에 표시합니다. 활동이 없으면 패널이 사라집니다. 최근 로컬 로그를 기준으로 판단하므로 기록이 뜸한 작업은 잠시 보이지 않을 수 있습니다.
- **포인터를 올려 미리 보고 클릭해서 펼치세요.** 좌우 방향키로 한도, 토큰, API 환산액을 전환합니다. 한도 화면에서 **C**를 누르거나 ⌘ 키를 누른 채 차트를 클릭하면 막대, 원형, 점, 눈금, 실행 이후 측정한 추이로 바뀝니다. Esc로 닫습니다.
- **노치가 없는 Mac에서도 사용합니다.** Option 키를 누른 채 메뉴 막대 아이콘을 클릭하세요. Argus가 활성화되어 있으면 ⌥⌘I도 사용할 수 있습니다.

## 한도와 사용량, 결제액 구분하기

![토큰 추이와 계정 한도, API 환산액을 보여 주는 개요](docs/images/usage-ko.png)

**사이드바는 여섯 항목으로 구성됩니다.** ‘개요’에서 실시간 활동을 확인하고 ‘사용량 분석’에서 모델별 사용량과 프로젝트 예산을 살펴보세요. 구독과 청구 내역은 ‘비용’, 로그인과 초기화 시각은 ‘계정 및 한도’에 있습니다. 가져오기와 동기화는 ‘데이터 관리’에서, 화면 모드와 언어, 알림은 ‘설정’에서 관리합니다. Mac에서는 **⌘F**로 예산, 환율, GitHub를 바로 찾을 수 있습니다.

| 궁금한 내용 | 확인할 항목 |
| --- | --- |
| 언제 한도가 초기화되나요? | **계정 및 한도**에서 사용량과 잔여량을 바꿔 볼 수 있습니다. 초기화 시각은 Claude Code와 Codex 공식 클라이언트에서 가져옵니다. Orca 없이도 확인할 수 있습니다. |
| 오늘 얼마나 사용했나요? | **토큰**을 모델, 프로젝트, 기기별로 확인하세요. 중복 기록은 건너뛰고 같은 요청 ID의 토큰 내역이 달라지면 새 값으로 교체해 비용을 다시 계산합니다. |
| API로 사용했다면 비용이 얼마인가요? | **API 환산액**은 기록된 입력, 출력, 캐시 토큰에 모델별 단가를 적용합니다. 단가가 없는 항목은 계산 범위에서 빠집니다. 실제 구독료는 지출로 따로 기록합니다. |

컨텍스트 사용률이나 5시간 한도 비율만으로 누락된 클라우드 토큰을 복원할 수 없습니다. [사용량 내보내기](docs/claude-export.ko.txt) · [지원 도구](docs/PLATFORMS.md)

## 처음 사용하기

1. 새로 시작하면 보관된 Codex 세션을 포함해 지원하는 로컬 기록을 자동으로 읽습니다. 로컬 기록을 확인하는 데 로그인은 필요 없습니다. ‘설정 → 일반 → 사용 안내’에서 안내를 다시 볼 수 있습니다. 한국어, 영어, 중국어 간체, 일본어를 지원합니다.
2. 계정 한도가 필요하면 공식 클라이언트에서 로그인한 뒤 ‘계정 및 한도 → 연결 및 확인’을 선택하세요.
3. **기기 동기화는 기본적으로 꺼져 있습니다.** ‘데이터 관리 → 기기 동기화’에서 OneDrive, iCloud Drive, Google Drive 등의 동일한 개인 폴더를 선택하세요. [GitHub CLI](https://cli.github.com/)로 각자 로그인하고 초기화한 전용 비공개 저장소에 계정마다 쓰기 권한을 주면 서로 다른 계정끼리도 동기화할 수 있습니다. 별도 서버는 필요 없습니다.

시간, 도구, 모델, 토큰 내역, 가명 처리한 식별자 등을 동기화합니다. 대화, 코드, 인증 정보, 프로젝트 이름, 청구 내역, 계정 한도는 동기화하지 않습니다. 파일은 압축되며 추가로 암호화되지 않습니다. 저장소 공동 작업자는 내용을 볼 수 있고, 연결 해제 후에도 Git 기록은 남습니다. 사용 중인 데이터베이스는 동기화 폴더 밖에 두세요.

## Mac 실측 결과

Apple M1 Pro, 메모리 32 GB, macOS 27.2.1에서 측정한 평균값입니다. 계정 확인과 동기화를 끈 채 동일한 테스트 로그 1,000개로 각각 약 6분간 대기 상태를 측정했습니다. 세 번째 행은 설치한 1.5.0 미리 보기 버전에서 실제 기록을 열고 개발 도구를 사용하는 동안 약 3분간 측정한 결과입니다.

| 상태 | CPU | 메모리 | CPU 소비 전력 |
| --- | ---: | ---: | ---: |
| 메뉴 막대 대기 중, 개선 전 | 0.159% | 61.2 MiB | 1.981 mW |
| 메뉴 막대 대기 중, 개선 후 | 0.057% | 55.8 MiB | 0.515 mW |
| 메인 창 열림, 빌드 13 | 0.826% | 257.65 MiB | 3.769 mW |

CPU 100%는 논리 코어 1개에 해당합니다. 로컬 서비스와 관련 WebKit 프로세스를 합산했습니다. 전력은 [macOS의 CPU 에너지 카운터](https://github.com/apple-oss-distributions/xnu/blob/main/doc/observability/recount.md)로 계산했습니다. 화면과 GPU 전력은 포함하지 않으므로 배터리 사용 시간으로 환산할 수 없습니다. 대량 가져오기, 계정 확인, 저장하지 않은 양식에 따라 사용량이 달라질 수 있습니다. [측정 방법 및 상세 결과](docs/PERFORMANCE.md)

## 빌드

Node.js 24.24 환경에서 `npm ci`, `npm run check`, `npm test`를 차례로 실행합니다. Mac은 Xcode 명령줄 도구와 `npm run mac`, Windows는 Go, NSIS와 `npm run windows`를 사용합니다. 기존 버전을 종료한 후 전환하면 이전 기록을 이어서 사용할 수 있습니다.

[상세 사용법(중국어)](docs/GUIDE.zh-CN.md) · [구조와 테스트](docs/ARCHITECTURE.md) · [문제 신고](https://github.com/ws0325/argus-ai-usage/issues)

[MIT](LICENSE) © 2026 ws0325. Mac 패널의 조작 방식은 [CodexIsland](https://github.com/ericjypark/codex-island)를 참고했습니다. 패널, 차트, 사용량 집계는 직접 구현했습니다. [참고 프로젝트 라이선스](mac/CodexIsland-MIT.txt) · [외부 라이선스](docs/THIRD_PARTY.md)
