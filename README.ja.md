<p align="center"><a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <strong>日本語</strong> · <a href="README.ko.md">한국어</a></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>リセットまで、あとどれくらい使える？</strong><br>
  Mac のノッチの両側に Claude Code と Codex の残量を表示。Windows に移っても、2 台分のトークン数と API 換算額をまとめて確認できます。
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-macOS-arm64.dmg"><img src="docs/images/get-mac-ja.svg" width="151" height="42" alt="Mac 版 · Apple Silicon DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows 版 · x64 EXE"></a>
</p>

<p align="center">macOS 14+ · Apple Silicon &nbsp; | &nbsp; Windows x64 &nbsp; | &nbsp; <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.7.0">v1.7.0 · リリースノート</a></p>

<p align="center"><a href="#mac"><strong>1.7 の新機能 · Mac のスマート切替</strong></a> &nbsp; · &nbsp; <a href="#one-reset">One Reset</a> &nbsp; · &nbsp; <a href="#windows">Windows ライブバー</a> &nbsp; · &nbsp; <a href="#インストールと更新">インストールと更新</a></p>

<picture>
  <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/notch-ja.webp">
  <img src="docs/images/notch-ja.jpg" alt="Mac のノッチにポインタを重ねて使用枠とリセット時刻を確認し、クリックしてグラフを切り替える様子" width="100%">
</picture>
<p align="center"><sub>デモにはサンプルデータと Mac のイメージ画像を使用しています。一部の画像は 1.6 版です。1.7 ではメイン画面がダークテーマになりました。</sub></p>

**1.6.0 から更新するには**　Mac ではメニューバーの Argus を右クリックして「アップデートを確認…」を選びます。Windows x64 版はメイン画面から、旧 Universal 版や x86 版は[初回のみ手動で更新](#インストールと更新)してください。

## Mac

「スマート切替」では、普段はノッチの両側に Claude Code と Codex を表示。Gemini に作業を頼むと、片方が一時的に Gemini に切り替わります。完了のチェックマークは 8 秒後に「待機中」に変わります。差分の確認やテストの間も、パネルが何度も開いたり閉じたりしません。

**次のリファクタリングは、どちらに任せる？**

Codex は 5 時間の枠をすでに **86%** 使っていて、リセットまであと **2 時間 24 分**。隣の Claude Code はまだ **46%**。エディタを開いたまま、画面の上端で確認できます。

![ノッチの左右に Codex と Claude Code の使用率とリセットまでの時間を表示](docs/images/hover-ja.png)

クリックして「使用済み」を「残り」に切り替えると、表示は **14%** と **54%** に。**C** キーで折れ線グラフを選べば、Argus を起動してから、どの時間帯に使用量が伸びたのかもわかります。

- **よく使うツールを選ぶ。** **⌘6** で「ノッチとメニューバー」を開き、7 種類から 1 つか 2 つを選びます。「スマート切替」なら実行中のツールを優先。表示を変えたくないときは「固定のみ」、使わない間は隠したいときは「実行中のみ」を選びます。
- **今回の処理を確認。** パネルは毎回「使用枠」から開きます。ツール名の横のステータスをクリックすると、「リアルタイム」で今回の経過時間とトークン数、計測できる場合は生成速度（tok/s）を確認できます。思考中は速度を表示しません。完了後は最長 6 分間表示され、待機中は × で閉じられます。
- **ノッチのない Mac でも。** メニューバーのアイコンから開き、**← →** で「使用枠」「使用量と費用」「リアルタイム」を切り替えます。「使用量と費用」には今日、今週、今月のトークン数と API 換算額が並びます。**Esc** で閉じます。

## One Reset

**コードレビューを今夜頼むか、明日の朝まで待つか。**

Codex の使用枠がまだ 40% 残っています。One Reset を開くと「明朝 **8 時まで**にリセット」と予告が出ています。自分のアカウントも対象なら、大事な変更だけ今夜レビューに回して、明日の枠をリファクタリングに使えます。

<p align="center"><img src="docs/images/one-reset-ja.png" width="650" alt="Codex の前回のリセットと次回の予告期限"></p>

「使用枠とリセット」から **One Reset** を開きます。Mac ではメイン画面右上の **One Reset** からも開けます。Codex、Claude、Gemini の通知は初期設定ではすべてオフです。必要なものだけオンにすれば、パネルから元の投稿を開けます。MCP の設定や API キーは不要です。

左は「前回」、右は「次回」です。「8 時まで」という予告なら期限として表示し、時刻が公表されていなければ「未発表」と表示します。「使用枠とリセット」で自分の残量が回復したか確認できます。

<details>
<summary><strong>Claude と Gemini の表示例を見る</strong></summary>

<p align="center">
  <img src="docs/images/one-reset-claude-ja.png" width="48%" alt="Claude のリセットクレジットの状態">
  <img src="docs/images/one-reset-gemini-ja.png" width="48%" alt="次回のリセットが未発表の Gemini">
</p>

手動で使う Claude のリセットクレジットは別に表示します。Gemini では Antigravity の公開情報を確認できます。各サイトを個別に確認し、アカウント情報や使用履歴は送信しません。通知設定はこの端末だけに保存されます。

</details>

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## Windows

ツールが動き始めると、**画面左下のタスクバーの上** にパネルが現れます。ポインタを重ねると使用枠とリセット時刻、クリックすると過去 7 日間のトークン数やリクエスト数を確認できます。同じツールのセッションをまとめて最大 2 種類まで表示し、作業が止まると自動で隠れます。サイドバーの「ライブバー」でオフにできます。

<p align="center"><img src="docs/images/live-1.6-ja.png" width="360" alt="Windows のライブパネル。使用枠と過去 7 日間のグラフの表示例"></p>

## これだけ使って、実際にいくら払った？

Mac の SwiftUI ダッシュボードで「過去 14 日間」を選ぶと、画面上部で各アカウントの使用枠を、下のグラフで使用量が増えた日を確認できます。

![Mac 版の表示例。Claude Code と Codex の使用枠、使用量の推移と支出](docs/images/dashboard-1.7-ja.png)

この例では、Claude Code と Codex を合わせて **958 件のリクエスト** で **約 6,378 万トークン** を使用しました。金額は中国人民元で表示しています。

| 金額 | 内訳 |
| --- | --- |
| **284.80 元** の実支出 | この期間に記録した支払いの合計。 |
| **700.10 元** の API 換算額 | 入力、出力、キャッシュなどをモデルごとの API 単価で計算した金額。 |

月額 20 ドルのプランなら、支払いを月に 1 回記録するだけ。API 換算額が請求額に加算されることはありません。使用量が急に増えたら、プロジェクトやモデル別に内訳を確認できます。「費用と予算」でサブスクリプションや支払いを記録し、プロジェクトごとの月間予算を設定できます。

## Mac で書いて、Windows でテスト。使用量はまとめて確認。

「データと設定 → デバイス同期」で両方のパソコンに同じ **OneDrive、iCloud Drive、Google Drive** の非公開フォルダを指定します。[GitHub CLI](https://cli.github.com/) を使う場合は、別々のアカウントでも、初期化済みの専用プライベートリポジトリに双方の読み書き権限があれば同期できます。サーバーを用意する必要はありません。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sync-ja-dark.png">
  <img src="docs/images/sync-ja.png" alt="同期画面に Mac と Windows の内訳と合計を表示" width="100%">
</picture>

全期間の内訳は Mac が **336 件**、Windows が **84 件**。合わせて **約 4,599 万トークン** です。

**毎月、過去の分も含めて書き出される場合は？** 同じリクエスト ID で内容も一致する記録はスキップします。トークン数に訂正があれば、確認後に元の記録を更新し、リクエスト当日の単価で API 換算額を再計算します。支払いの記録はそのままです。

**OneDrive での転送を軽く。** すべての端末を 1.5.5 以降に更新してください。過去の履歴をまとめ、普段は追加分だけを同期します。テストでは 23,085 件の記録を 2 ファイルに収めました。

## インストールした日から、昨日の作業を振り返る

1. **インストールして開く。** Mac では DMG を開き、Argus を「アプリケーション」にドラッグします。Windows では EXE を起動し、ドライブとフォルダーを選びます。専用ウィンドウを閉じた後は、タスクトレイのアイコンから再び開けます。
2. **履歴を確認。** 初回は Claude Code、Codex（アーカイブを含む）、OpenCode、Gemini CLI、Qwen Code、Kimi Code、ZCode の[対応ログ](docs/PLATFORMS.md)を自動で読み込みます。ローカルの履歴を見るだけならログインは不要です。
3. **使用枠を表示。** 「使用枠とリセット」で公式クライアントからログインし、「連携して確認」を選びます。Mac では **⌘F** で予算、為替レート、同期などの機能を検索できます。

**デスクトップ版だけでも集計できます。** Windows では Codex と Claude Code のローカル使用ログを検出します。「使用枠とリセット」で再検出すると、ログの記録状況とアカウントの使用枠を個別に確認できます。トークンの集計に CLI の追加インストールは不要です。

**Gemini を使う場合**　Google 公式の [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) にログインし、「使用枠とリセット → Gemini · Antigravity」で 5 時間枠と週間枠を確認できます。旧 Gemini CLI のトークン履歴は別に集計します。

## インストールと更新

| ダウンロード | 1.6.0 からの更新 |
| --- | --- |
| [Mac 版 · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-macOS-arm64.dmg) | macOS 14 以降。Universal 版からもメニューバーで更新できます。 |
| [Windows 版 · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe) | Intel または AMD の x64 搭載機。メイン画面で「アップデートをダウンロード」、完了後に「今すぐ再起動」を選びます。 |

**1.5.0 以前をお使いの場合**　Argus を終了し、初回のみ手動で最新版をインストールしてください。次回からアプリ内で更新できます。

**Windows の Universal 版か x86 版をお使いですか？** 旧版は元のファイル名で更新を探します。x64 の PC では Argus を終了し、初回のみ [x64 版](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/Argus-AI-Usage-1.7.0-Windows-x64.exe)を同じフォルダに上書きインストールしてください。帳簿や設定はそのままに、次回からアプリ内で更新できます。

Intel Mac、Windows ARM64、32 ビット Windows の最終対応版は [1.5.6](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6) です。

アプリ内更新では署名を確認します。Mac 版はアドホック署名済みで、Apple の公証は受けていません。Windows インストーラーに Authenticode 署名はありません。手動ダウンロード時の照合には以下の SHA-256 をご利用ください。

[SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.7.0/SHA256SUMS-1.7.0.txt) · [リリースノート](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.7.0) · [変更履歴（中国語）](CHANGELOG.md)

<details>
<summary><strong>同期するデータとクラウドセッションの扱い</strong></summary>

初期設定ではデータを端末内に保存します。同期を有効にすると、時刻、ツール、モデル、トークンの内訳、重複判定用の識別子などを共有します。会話、コード、認証情報、プロジェクト名、請求情報、アカウントの使用枠は含みません。ファイルは圧縮されますが、追加の暗号化は行いません。非公開の保存先を選んでください。共同編集者はデータを閲覧でき、接続解除後も Git の履歴は残ります。

ノッチの表示はローカルログに基づくため、書き込みが長く途切れると実行中でも終了と判断することがあります。Antigravity ではファイルの更新日時とサイズのみを確認するため、トークン数や生成速度は算出できません。Claude のクラウドセッションもアカウントの使用枠を消費します。トークン数の集計には[使用量を含む記録の書き出し](docs/claude-export.ja.txt)と読み込みが必要です。使用率やコンテキストの占有率からトークン数を推定することはありません。

</details>

<details>
<summary><strong>Mac での CPU、メモリ、消費電力の実測値</strong></summary>

**1.6.0 開発版の待機時**は平均 CPU 使用率 **0.0416%**、メモリ **59.61 MiB**、CPU 消費電力 **0.737 mW**。M1 Pro で 1,000 件のテストログを使用し、メイン画面を閉じてアカウント確認、同期、リセット通知をオフにした状態で約 2 分間測定しました。電力は対象プロセスの CPU 分のみです。

**Argus AI Usage 1.5.0** · Apple M1 Pro、メモリ 32 GB、macOS 27.2.1 での平均値です。メニューバーで待機した状態を約 6 分間、コーディング中にメイン画面を開いた状態を約 3 分間測定しました。

| 平均値 | 待機時 | 表示中 |
| --- | ---: | ---: |
| CPU | 0.057% | 0.826% |
| メモリ | 55.8 MiB | 257.65 MiB |
| CPU 電力 | 0.515 mW | 3.769 mW |

待機時はテスト用ログ 1,000 件を使用し、アカウントの照会と同期を停止しました。メイン画面では実際の履歴を使っています。CPU 100% は論理コア 1 個分です。消費電力の対象は関連プロセスの CPU 使用分のみです。[測定方法と結果](docs/PERFORMANCE.md)

</details>

<details>
<summary><strong>ソースからビルドする</strong></summary>

Node.js 24.24 で `npm ci`、`npm run check`、`npm test` を順に実行します。Mac では Xcode Command Line Tools を導入して `npm run mac`、Windows では Go と NSIS を導入して `npm run windows` を実行してください。[構成とテスト（中国語）](docs/ARCHITECTURE.md)

</details>

[使い方ガイド（中国語）](docs/GUIDE.zh-CN.md) · [対応ツールと形式（中国語）](docs/PLATFORMS.md) · [不具合の報告・機能の提案](https://github.com/ws0325/argus-ai-usage/issues)

[MIT ライセンス](LICENSE) © 2026 ws0325 · [ノッチの操作に関する謝辞](mac/CodexIsland-MIT.txt) · [サードパーティ表記](docs/THIRD_PARTY.md)
