<p align="center"><a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <strong>日本語</strong> · <a href="README.ko.md">한국어</a></p>

<h1 align="center"><img src="public/mark.svg" width="40" height="40" alt="" align="absmiddle"> Argus AI Usage</h1>

<p align="center">
  <strong>作業の進み具合も、残りの利用枠も、視線を上げるだけ。</strong><br>
  Mac のノッチに Claude Code、Codex、Gemini を表示。Tibo がリセットを予告すると、One Reset がカウントダウンを始めます。
</p>

<p align="center">
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-macOS-arm64.dmg"><img src="docs/images/get-mac-ja.svg" width="151" height="42" alt="Mac 版 · Apple Silicon DMG"></a>&nbsp;
  <a href="https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe"><img src="docs/images/get-windows.svg" width="123" height="42" alt="Windows 版 · x64 EXE"></a>
</p>

<p align="center">macOS 14+ · Apple Silicon &nbsp; | &nbsp; Windows x64 &nbsp; | &nbsp; <a href="https://github.com/ws0325/argus-ai-usage/releases/tag/v1.8.3">v1.8.3 · リリースノート</a></p>

<p align="center"><a href="#mac"><strong>1.8 の新機能 · Mac の新しいメイン画面</strong></a> &nbsp; · &nbsp; <a href="#one-reset">One Reset</a> &nbsp; · &nbsp; <a href="#windows">Windows ライブバー</a> &nbsp; · &nbsp; <a href="#インストールと更新">インストールと更新</a></p>

<p align="center"><img src="docs/images/island-1.8-ja.png" width="620" alt="Claude は生成中、Gemini は思考中"></p>

<p align="center"><sub>1.8 の Mac 画面をサンプルデータで表示しています。予告時刻は説明用です。</sub></p>

## Mac

Claude にレビューを、Codex にテストを任せてエディタに戻る。画面上端の **48 tok/s** は Claude がまだ生成中の合図。緑のチェックは Codex の完了を知らせます。ノッチをクリックすれば、所要時間、トークン数、利用枠を一度に確認できます。

<p align="center"><img src="docs/images/sessions-1.8-ja.png" width="680" alt="生成中、思考中、完了のセッションを表示するアイランド"></p>

**普段はお気に入りを、開くと全アカウントを。** 「アイランドとメニューバー」でツールを 1 つか 2 つ選びます。スマート切り替えでは作業を始めたツールが一時的に表示されます。展開すると各アカウントの 5 時間枠と週間枠を比較できます。ノッチがない Mac ではメニューバーから開けます。

**⌘3** で実行中のセッションと直近 60 秒の使用量を確認。速度は十分な記録がある場合にのみ表示します。「思考中」は動作状態です。会話本文や推論の内容を表示・保存することはありません。

## One Reset

**Tibo がリセットボタンを押すまで、X を何度も見に行かなくて大丈夫。**

**⌘2** で One Reset を開き、Codex の公開通知を有効にします。「明日の朝 8 時までに」と予告されると、サイドバー、概要、One Reset が現地時刻で残り時間を表示。余った利用枠でテストをもう一度回せます。

<p align="center"><img src="docs/images/reset-1.8-ja.png" width="100%" alt="Codex の公開リセット予告を現地時刻でカウントダウン"></p>

「8 時まで」は期限です。時刻が来ても、確認待ちとリセットの報告を区別します。予定と実績がそろえば前後の差を表示。予告がなければ未発表のままです。自分の利用枠は「アカウント」で再確認できます。

**自分の 5 時間枠が戻るのはいつ？** 「個人の利用枠」で周期に合わせた通知を設定できます。公開通知は提供元ごとに有効にします。Codex 用の MCP クライアントを内蔵し、問い合わせ時にアカウント情報や使用量を送信しません。

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## これだけ使って、実際にいくら払った？

<p align="center"><img src="docs/images/dashboard-1.8-ja.png" width="100%" alt="利用枠、使用量の推移、実際の支払いをまとめた Mac の概要画面"></p>

この例では、Claude Code と Codex を合わせて **958 件のリクエスト** で **約 6,378 万トークン** を使用しました。金額は中国人民元で表示しています。

| 金額 | 内訳 |
| --- | --- |
| **284.80 元** の実支出 | この期間に記録した支払いの合計。 |
| **700.10 元** の API 換算額 | 入力、出力、キャッシュなどをモデルごとの API 単価で計算した金額。 |

**⌘4** で使用量の分析、**⌘5** で請求と予算、**⌘6** で単価と為替レートを確認できます。月額 20 ドルの支払いは月 1 回だけ記録します。API 換算額は実際の支払いに加算されません。

## Mac で書いて、Windows でテスト。使用量はまとめて確認。

Mac では **⌘9**、Windows では「データと設定」からデバイス同期を開きます。 両方のパソコンに同じ **OneDrive、iCloud Drive、Google Drive** の非公開フォルダを指定します。[GitHub CLI](https://cli.github.com/) を使う場合は、別々のアカウントでも、初期化済みの専用プライベートリポジトリに双方の読み書き権限があれば同期できます。サーバーを用意する必要はありません。

**毎月、過去の分も含めて書き出される場合は？** 同じリクエスト ID で内容も一致する記録はスキップします。トークン数に訂正があれば、確認後に元の記録を更新し、リクエスト当日の単価で API 換算額を再計算します。支払いの記録はそのままです。

**OneDrive での転送を軽く。** すべての端末を 1.5.5 以降に更新してください。過去の履歴をまとめ、普段は追加分だけを同期します。テストでは 23,085 件の記録を 2 ファイルに収めました。

## Windows

ツールが動き始めると、**画面左下のタスクバーの上** にパネルが現れます。ポインタを重ねると使用枠とリセット時刻、クリックすると過去 7 日間のトークン数やリクエスト数を確認できます。同じツールのセッションをまとめて最大 2 種類まで表示し、作業が止まると自動で隠れます。サイドバーの「ライブバー」でオフにできます。

## インストールした日から、昨日の作業を振り返る

1. **インストールして開く。** Mac では DMG を開き、Argus を「アプリケーション」にドラッグします。Windows では EXE を起動し、ドライブとフォルダーを選びます。専用ウィンドウを閉じた後は、タスクトレイのアイコンから再び開けます。
2. **履歴を確認。** 初回は Claude Code、Codex（アーカイブを含む）、OpenCode、Gemini CLI、Qwen Code、Kimi Code、ZCode の[対応ログ](docs/PLATFORMS.md)を自動で読み込みます。ローカルの履歴を見るだけならログインは不要です。
3. Mac は **⌘7**「アカウント」、Windows は「使用枠とリセット」から公式クライアントで認証してください。Mac の機能検索は **⌘F** です。

**デスクトップ版だけでも集計できます。** Windows では Codex と Claude Code のローカル使用ログを検出します。「使用枠とリセット」で再検出すると、ログの記録状況とアカウントの使用枠を個別に確認できます。トークンの集計に CLI の追加インストールは不要です。

**Gemini を使う場合**　Google 公式の [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) にログインし、「Mac のアカウント / Windows の使用枠とリセット → Gemini · Antigravity」で 5 時間枠と週間枠を確認できます。旧 Gemini CLI のトークン履歴は別に集計します。

## インストールと更新

| ダウンロード | アプリ内更新 |
| --- | --- |
| [Mac 版 · Apple Silicon DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-macOS-arm64.dmg) | macOS 14 以降。Universal 版からもメニューバーで更新できます。 |
| [Windows 版 · x64 EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe) | Intel または AMD の x64 搭載機。右下の「今すぐ更新」（旧版では「アップデートをダウンロード」）を選び、完了後に「今すぐ再起動」を選びます。 |

**1.5.0 以前をお使いの場合**　Argus を終了し、初回のみ手動で最新版をインストールしてください。次回からアプリ内で更新できます。

**Windows の Universal 版か x86 版をお使いですか？** 旧版は元のファイル名で更新を探します。x64 の PC では Argus を終了し、初回のみ [x64 版](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/Argus-AI-Usage-1.8.3-Windows-x64.exe)を同じフォルダに上書きインストールしてください。帳簿や設定はそのままに、次回からアプリ内で更新できます。

Intel Mac、Windows ARM64、32 ビット Windows の最終対応版は [1.5.6](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.5.6) です。

アプリ内更新では署名を確認します。Mac 版はアドホック署名済みで、Apple の公証は受けていません。Windows インストーラーに Authenticode 署名はありません。手動ダウンロード時の照合には以下の SHA-256 をご利用ください。

[SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.8.3/SHA256SUMS-1.8.3.txt) · [リリースノート](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.8.3) · [変更履歴（中国語）](CHANGELOG.md)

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

[GNU AGPL v3 (AGPL-3.0-only)](LICENSE) © 2026 ws0325 · [ノッチの操作に関する謝辞](mac/CodexIsland-MIT.txt) · [サードパーティ表記](docs/THIRD_PARTY.md)
