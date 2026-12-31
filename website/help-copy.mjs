export const help = {
  'zh-CN': {
    home: '返回首页',
    install: '安装指南',
    privacy: '隐私说明',
    support: '帮助与反馈',
    download: '下载 Mac 版',
    check: '核对 SHA-256',
    copy: '复制校验值',
    copied: '已复制',
    release: '版本记录',
    issue: '在 GitHub 上反馈',
    guide: '使用指南',
    sections: {
      install: {
        headline: '安装 QuotaWink',
        intro: 'Mac 版需要 Apple 芯片和 macOS 14 或更高版本。Windows 版适用于 x64 电脑。请按系统选择安装包。',
        blocks: [
          {
            installer: 'windows',
            title: 'Windows x64 安装',
            body: 'EXE 为兼容旧版更新器保留了原文件名，没有 Authenticode 签名。下载下方校验清单，按文件名核对 EXE 的 SHA-256。确认一致后运行安装程序，按提示完成安装，从系统托盘打开 QuotaWink。',
          },
          {
            title: '下载 Mac 磁盘映像',
            body: 'DMG 来自项目的 GitHub 发布页。应用采用本地签名，尚未经过 Apple 公证，首次打开时可能被 macOS 拦截。来源不明时，请勿安装。',
          },
          {
            installer: 'mac',
            title: '手动核对 Mac 安装包',
            body: '在「终端」输入 shasum -a 256，按一下空格，把下载的 DMG 拖进窗口，再按回车。将结果与同一版本的 SHA-256 校验值逐字比对。若不一致，请勿打开文件。',
          },
          {
            title: '打开菜单栏面板',
            body: '打开 DMG，把 QuotaWink 拖到「应用程序」文件夹，从那里启动。点菜单栏里的眼睛图标即可打开面板。',
          },
          {
            title: '更新已安装的版本',
            body: '右键点菜单栏图标，选择「检查更新…」。应用内更新会验证签名。从旧版升级时，原有账本、设置和同步目录都能沿用。',
          },
        ],
      },
      privacy: {
        headline: '哪些数据会离开你的 Mac？',
        intro: '网站演示使用示例数据。桌面应用默认把用量记录保存在本机，连接账号和设备同步都由你选择。',
        blocks: [
          {
            title: '浏览这个网站',
            body: '本站不使用跟踪器。浏览器只在本机保存你手动选择的语言。禁用本地存储后，仍可在本次访问中切换语言。网站托管服务商可能保留访问日志。',
          },
          {
            title: '统计本机用量',
            body: '应用只读扫描支持的日志，解析时可能在内存中读到整行内容。账本保存时间、模型、Token 数等信息，不保存对话正文或代码。本机数据库依靠系统权限保护，未另行加密。',
          },
          {
            title: '查询额度和公开信息',
            body: '连接账号后，应用通过官方客户端查询额度。获取公开重置公告时，不发送账号或用量信息。检查更新、查询模型价格和汇率也会联网。',
          },
          {
            title: '开启设备同步',
            body: '同步默认关闭。开启后只交换用量元数据和匿名标识，不传账单或登录凭证。文件未额外加密，请使用私人文件夹或 GitHub 私有仓库。关闭同步不会删除远端文件。',
          },
        ],
      },
      support: {
        headline: '用量或额度没更新？',
        intro: '用量来自工具写在本机的记录，剩余额度和重置时间由官方客户端提供。两者可以分别检查。',
        blocks: [
          {
            title: '看不到 Token 记录',
            body: '在「数据」里确认已启用对应工具的日志目录。统计本机用量无需登录。日志里缺少的 Token 数，连接账号也无法补齐。',
          },
          {
            title: '额度缺失或已过期',
            body: '在「账号」里连接对应工具，按提示在官方客户端登录订阅账号，再回来点「刷新」。如果有多个账号，灵动岛只显示每个工具的默认账号。',
          },
          {
            title: 'One Reset 倒计时结束了',
            body: '公开预告的倒计时归零不会改变个人额度。公开重置确认后，应用会刷新该平台已连接的账号。自己的重置周期和提醒请看「个人额度」。',
          },
          {
            title: '提交问题',
            body: '请在 GitHub 上写明 macOS 和应用版本、操作步骤、预期结果与实际情况。反馈公开可见，请隐去邮箱、路径和密钥，勿上传原始日志、对话或账本。',
          },
        ],
      },
    },
  },
  en: {
    home: 'Back to home',
    install: 'Installation guide',
    privacy: 'Privacy',
    support: 'Help and feedback',
    download: 'Download for Mac',
    check: 'Check SHA-256',
    copy: 'Copy checksum',
    copied: 'Copied',
    release: 'Release notes',
    issue: 'Report an issue on GitHub',
    guide: 'User guide',
    sections: {
      install: {
        headline: 'Install QuotaWink',
        intro:
          'Choose the installer for your computer. You’ll need a Mac with Apple silicon running macOS 14 or later, or a Windows x64 PC.',
        blocks: [
          {
            installer: 'windows',
            title: 'Install on Windows x64',
            body: 'The EXE keeps its original filename for compatibility with older updaters and has no Authenticode signature. Check its SHA-256 against the entry for that EXE in the list below. If it matches, run the installer and open QuotaWink from the system tray.',
          },
          {
            title: 'Download the Mac disk image',
            body: 'The DMG comes from GitHub Releases. The app is ad hoc signed and Apple hasn’t notarized it. macOS may block the first launch. Only open files from a source you trust.',
          },
          {
            installer: 'mac',
            title: 'Verify the Mac download manually',
            body: 'In Terminal, type shasum -a 256 and press Space. Drag the DMG into the window and press Return. If the result doesn’t match the SHA-256 checksum for that release, don’t open the file.',
          },
          {
            title: 'Open the menu bar panel',
            body: 'Open the DMG, drag QuotaWink to Applications and launch it from there. Click the eyes in the menu bar to open the panel.',
          },
          {
            title: 'Update an existing installation',
            body: 'Right-click the menu bar icon and choose “Check for Updates…”. QuotaWink verifies the update signature. Upgrading from earlier versions keeps your ledger, settings and sync folder.',
          },
        ],
      },
      privacy: {
        headline: 'What leaves your Mac?',
        intro:
          'The website demos use sample data. The desktop app keeps usage records on your Mac by default. You choose whether to connect accounts or sync devices.',
        blocks: [
          {
            title: 'Visiting this site',
            body: 'This site uses no trackers. Your browser saves only the language you choose on this device. If you block local storage, you can still switch languages for this visit. The hosting provider may keep access logs.',
          },
          {
            title: 'Reading local usage',
            body: 'QuotaWink may read whole log lines in memory. It saves usage details such as models and token counts, and excludes chats and code. The database relies on system permissions with no extra encryption.',
          },
          {
            title: 'Checking quotas and public information',
            body: 'QuotaWink checks connected accounts through the official client. It fetches public reset notices without sending account or usage details. Updates, prices and exchange rates also use the network.',
          },
          {
            title: 'Syncing devices',
            body: 'Sync is off by default. It shares usage metadata and anonymous IDs only. Bills and credentials stay local. Use a private folder or private GitHub repository. Files have no extra encryption and remain there after sync is off.',
          },
        ],
      },
      support: {
        headline: 'Missing usage or quota?',
        intro:
          'Usage comes from logs on your Mac. The official client supplies your remaining quota and reset times. You can check each source separately.',
        blocks: [
          {
            title: 'No token counts',
            body: 'Open Data and make sure the tool’s log folder is enabled. You can track local usage without signing in. Connecting an account can’t recover token counts missing from the logs.',
          },
          {
            title: 'Missing or outdated quota',
            body: 'Open Account and connect the tool. Sign in to the official client with your subscription account if prompted, then return and choose Refresh. The island shows each tool’s default account.',
          },
          {
            title: 'The One Reset countdown ended',
            body: 'The countdown alone won’t reset your quota. QuotaWink refreshes connected accounts when a public reset is confirmed for that service. Open My quota for personal reset times and alerts.',
          },
          {
            title: 'Report a problem',
            body: 'Include your macOS and app versions, steps, expected result and actual result. GitHub issues are public. Redact emails, paths and keys. Leave out raw logs, chats and ledger files.',
          },
        ],
      },
    },
  },
  ja: {
    home: 'ホームに戻る',
    install: 'インストール手順',
    privacy: 'プライバシー',
    support: 'ヘルプとフィードバック',
    download: 'Mac 版をダウンロード',
    check: 'SHA-256 を確認',
    copy: 'チェックサムをコピー',
    copied: 'コピーしました',
    release: 'リリースノート',
    issue: 'GitHub で問題を報告',
    guide: '使い方',
    sections: {
      install: {
        headline: 'QuotaWink をインストールする',
        intro:
          'Apple シリコン搭載の Mac（macOS 14 以降）または Windows x64 PC が必要です。お使いの環境に合うインストーラを選んでください。',
        blocks: [
          {
            installer: 'windows',
            title: 'Windows x64 にインストールする',
            body: '旧版の更新機能との互換性を保つため、EXE は従来のファイル名を使用しています。Authenticode 署名はありません。下の一覧で同じ名前の EXE の SHA-256 と照合し、一致したらインストーラを実行してください。タスクトレイから QuotaWink を開けます。',
          },
          {
            title: 'Mac のディスクイメージをダウンロードする',
            body: 'DMG は GitHub Releases で配布しています。アプリはアドホック署名で、Apple の公証を受けていないため、初回起動がブロックされる場合があります。入手元が不明な場合は開かないでください。',
          },
          {
            installer: 'mac',
            title: 'Mac 版のファイルを手動で確認する',
            body: '「ターミナル」に shasum -a 256 と入力し、スペースを入れます。DMG をウインドウにドラッグして Return キーを押します。同じリリースの SHA-256 と一致しない場合は開かないでください。',
          },
          {
            title: 'メニューバーからパネルを開く',
            body: 'DMG を開き、QuotaWink を「アプリケーション」フォルダにドラッグして、そこから起動します。メニューバーの目のアイコンをクリックするとパネルが開きます。',
          },
          {
            title: 'インストール済みのアプリを更新する',
            body: 'メニューバーのアイコンを右クリックして「アップデートを確認…」を選びます。アプリ内で更新ファイルの署名を検証します。旧バージョンから更新しても、台帳、設定、同期フォルダは引き継がれます。',
          },
        ],
      },
      privacy: {
        headline: 'Mac の外に送られるデータは？',
        intro:
          'このサイトのデモにはサンプルデータを使っています。アプリは初期設定で使用記録を Mac に保存します。アカウントの接続とデバイス間の同期は任意です。',
        blocks: [
          {
            title: 'このサイトを閲覧するとき',
            body: 'このサイトではトラッカーを使いません。ブラウザがこの端末に保存するのは、手動で選んだ言語だけです。ローカルストレージを無効にしても、閲覧中は言語を切り替えられます。ホスティング事業者がアクセスログを保管する場合があります。',
          },
          {
            title: 'Mac で使用量を集計するとき',
            body: '解析時にログの行全体をメモリに読み込む場合があります。モデルやトークン数などを記録し、会話本文やコードは保存しません。データベースは OS のアクセス権で保護され、追加の暗号化はありません。',
          },
          {
            title: '使用枠や公開情報を確認するとき',
            body: '接続したアカウントの使用枠は公式クライアントから取得します。公開リセットの情報を取得するときは、アカウント情報や使用量を送信しません。アプリの更新、モデルの料金、為替レートの確認にも通信が発生します。',
          },
          {
            title: 'デバイス間で同期するとき',
            body: '同期は初期設定でオフです。使用量のメタデータと匿名 ID のみを共有し、請求情報や認証情報は含みません。追加の暗号化はありません。非公開フォルダか GitHub の非公開リポジトリを選んでください。同期をオフにしてもファイルは残ります。',
          },
        ],
      },
      support: {
        headline: '使用量や使用枠が更新されないとき',
        intro:
          '使用量は Mac 上のログから、残りの使用枠とリセット時刻は公式クライアントから取得します。それぞれの取得元を確認してください。',
        blocks: [
          {
            title: 'トークン数が表示されない',
            body: '「データ」でツールのログフォルダが有効か確認します。Mac の使用量はログインせずに集計できます。ログにないトークン数は、アカウントを接続しても復元できません。',
          },
          {
            title: '使用枠が表示されない、または情報が古い',
            body: '「アカウント」で対象のツールを接続します。必要に応じて公式クライアントで契約中のアカウントにログインし、QuotaWink に戻って「更新」を選びます。パネルには各ツールのデフォルトのアカウントだけが表示されます。',
          },
          {
            title: 'One Reset の残り時間がゼロになった',
            body: '公開予告のカウントダウンが終わっても、個人の使用枠は変わりません。公開リセットが確定すると、そのサービスに接続中のアカウントを更新します。ご自身の周期や通知は「個人の利用枠」で確認できます。',
          },
          {
            title: '問題を報告する',
            body: 'macOS とアプリのバージョン、再現手順、期待した結果と実際の動作をお知らせください。GitHub の投稿は公開されます。メールアドレス、パス、キーを伏せ、生のログや会話、台帳は添付しないでください。',
          },
        ],
      },
    },
  },
  ko: {
    home: '홈으로 돌아가기',
    install: '설치 안내',
    privacy: '개인정보 보호',
    support: '도움말 및 의견 보내기',
    download: 'Mac용 다운로드',
    check: 'SHA-256 확인',
    copy: '체크섬 복사',
    copied: '복사됨',
    release: '릴리스 노트',
    issue: 'GitHub에 문제 신고',
    guide: '사용 설명서',
    sections: {
      install: {
        headline: 'QuotaWink 설치하기',
        intro:
          'Apple Silicon을 탑재하고 macOS 14 이상을 실행하는 Mac 또는 Windows x64 PC가 필요합니다. 기기에 맞는 설치 파일을 선택하세요.',
        blocks: [
          {
            installer: 'windows',
            title: 'Windows x64에 설치하기',
            body: 'EXE는 이전 버전의 업데이트 기능과 호환되도록 기존 파일 이름을 유지하며 Authenticode 서명은 없습니다. 아래 목록에서 같은 이름의 EXE와 SHA-256 체크섬이 일치하는지 확인하세요. 일치하면 설치 파일을 실행한 뒤 시스템 트레이에서 QuotaWink를 여세요.',
          },
          {
            title: 'Mac 디스크 이미지 다운로드',
            body: 'DMG는 프로젝트의 GitHub 릴리스에서 배포합니다. 앱은 로컬 서명만 적용했고 Apple 공증을 받지 않아 macOS가 첫 실행을 차단할 수 있습니다. 출처가 불분명하면 설치하지 마세요.',
          },
          {
            installer: 'mac',
            title: 'Mac 설치 파일 직접 확인하기',
            body: '터미널에 ‘shasum -a 256’을 입력하고 스페이스 바를 누르세요. DMG를 창으로 드래그한 뒤 Return 키를 누르세요. 결과가 같은 릴리스의 SHA-256 체크섬과 다르면 열지 마세요.',
          },
          {
            title: '메뉴 막대에서 패널 열기',
            body: 'DMG를 열고 QuotaWink를 응용 프로그램 폴더로 드래그한 다음 그 폴더에서 실행하세요. 메뉴 막대의 눈 모양 아이콘을 클릭하면 패널이 열립니다.',
          },
          {
            title: '기존 앱 업데이트하기',
            body: '메뉴 막대 아이콘을 오른쪽 클릭하고 ‘업데이트 확인…’을 선택하세요. 앱에서 업데이트 파일의 서명을 검증합니다. 이전 버전에서 업데이트해도 기존 사용 기록과 설정, 동기화 폴더는 그대로 유지됩니다.',
          },
        ],
      },
      privacy: {
        headline: 'Mac 밖으로 어떤 정보가 전송되나요?',
        intro:
          '웹사이트 데모는 예시 데이터를 사용합니다. 데스크톱 앱은 기본적으로 사용 기록을 Mac에 저장합니다. 계정 연결과 기기 동기화는 선택 사항입니다.',
        blocks: [
          {
            title: '웹사이트를 방문할 때',
            body: '이 사이트는 추적 도구를 사용하지 않습니다. 브라우저는 직접 선택한 언어만 이 기기에 저장합니다. 로컬 저장소를 차단해도 이번 방문 중에는 언어를 바꿀 수 있습니다. 호스팅 업체는 접속 로그를 보관할 수 있습니다.',
          },
          {
            title: '기기 사용량을 집계할 때',
            body: '분석 중에 로그 한 줄을 통째로 메모리에 불러올 수 있습니다. 모델과 토큰 수 등은 기록하지만 대화 본문과 코드는 저장하지 않습니다. 데이터베이스는 운영체제의 접근 권한으로 보호하며 별도로 암호화하지 않습니다.',
          },
          {
            title: '한도와 공개 정보를 확인할 때',
            body: '연결한 계정의 한도는 공식 클라이언트를 통해 조회합니다. 공개 초기화 공지를 확인할 때는 계정 정보나 사용량을 보내지 않습니다. 앱 업데이트, 모델 요금, 환율을 확인할 때도 인터넷에 연결합니다.',
          },
          {
            title: '기기를 동기화할 때',
            body: '동기화는 기본적으로 꺼져 있습니다. 사용량 메타데이터와 익명 ID만 공유하며 청구 내역이나 로그인 정보는 보내지 않습니다. 파일을 별도로 암호화하지 않으므로 비공개 폴더나 GitHub 비공개 저장소를 사용하세요. 동기화를 꺼도 원격 파일은 남습니다.',
          },
        ],
      },
      support: {
        headline: '사용량이나 한도가 갱신되지 않나요?',
        intro:
          '사용량은 Mac에 남은 로그에서, 남은 한도와 초기화 시각은 공식 클라이언트에서 가져옵니다. 각각의 출처를 확인해 보세요.',
        blocks: [
          {
            title: '토큰 수가 표시되지 않아요',
            body: '‘데이터’에서 해당 도구의 로그 폴더가 활성화되어 있는지 확인하세요. 로그인하지 않아도 기기 사용량을 집계할 수 있습니다. 로그에 없는 토큰 수는 계정을 연결해도 복원할 수 없습니다.',
          },
          {
            title: '한도가 보이지 않거나 정보가 오래됐어요',
            body: '‘계정’에서 도구를 연결하세요. 로그인 안내가 나오면 공식 클라이언트에서 구독 중인 계정으로 로그인한 뒤 QuotaWink로 돌아와 ‘새로 고침’을 누르세요. 패널에는 도구별 기본 계정만 표시됩니다.',
          },
          {
            title: 'One Reset 카운트다운이 끝났어요',
            body: '공개 예고 시간이 지나도 개인 한도는 바뀌지 않습니다. 공개 초기화가 확인되면 해당 서비스에 연결된 계정의 한도를 다시 조회합니다. 내 초기화 주기와 알림은 ‘내 한도’에서 확인하세요.',
          },
          {
            title: '문제 신고하기',
            body: 'macOS와 앱 버전, 재현 방법, 예상한 결과와 실제 동작을 알려 주세요. GitHub 이슈는 공개됩니다. 이메일 주소, 파일 경로, 키는 가리고 원본 로그나 대화, 사용 기록 파일은 첨부하지 마세요.',
          },
        ],
      },
    },
  },
}
