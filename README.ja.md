[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Argus AI Usage

**どのツールが動いているか、あとどれだけ使えるか、次のリセットはいつか。** Mac のメニューバーからすぐに確認できます。複数の Mac や Windows PC の使用量をまとめて見ることもできます。

![Mac の画面上部に開いた Argus の使用枠パネル](docs/images/notch-ja.jpg)

*1.5.0 プレビュー版。Mac の背景は生成画像です。画面には実際の UI 部品とサンプルデータを使っています。*

## ダウンロード

公開中の安定版は旧名称の **AI Meter 1.4.1** です。画像は **Argus AI Usage 1.5.0 プレビュー版** のものです。ノッチ表示、4 言語のガイド、GitHub のプライベートリポジトリ経由の同期はプレビュー版で追加されました。

| デバイス | ファイル |
| --- | --- |
| **macOS 14+** | [Universal DMG](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.dmg) · [Universal ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-Universal.zip) |
| Apple Silicon · M1, M2, M3, M4… | [arm64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-arm64.zip) |
| Intel Mac | [x64 ZIP](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-macOS-x64.zip) |
| Windows | [Universal EXE](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-Universal.exe) · [x64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x64.exe) · [ARM64](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-arm64.exe) · [x86](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/AI-Meter-1.4.1-Windows-x86.exe) |

[リリースノート](https://github.com/ws0325/argus-ai-usage/releases/tag/v1.4.1) · [SHA-256](https://github.com/ws0325/argus-ai-usage/releases/download/v1.4.1/SHA256SUMS-1.4.1.txt)

Mac 版はアドホック署名で、Apple の公証は受けていません。Windows 版は未署名です。開く前に SHA-256 を確認してください。

## 作業中のツールをひと目で確認

![ポインタを重ねると表示される 2 つのツール](docs/images/hover-ja.png)

- **1 ツールにつき 1 枠。** Codex のセッションが複数あっても 1 枠にまとめます。3 つ以上が動いているときは、その中で当日のトークン数が多い 2 つを左右に表示します。最近のローカルログで判定するため、ログが途切れると処理中でも表示が消えることがあります。
- **ポインタを重ねてプレビュー、クリックで展開。** 左右の矢印キーで使用枠、トークン、API 換算額を切り替えます。使用枠の画面では **C** または ⌘ クリックでバー、リング、ドット、目盛り、起動後の実測グラフに切り替えられます。Esc で閉じます。
- **ノッチのない Mac でも。** Option を押しながらメニューバーのアイコンをクリックします。Argus が最前面なら ⌥⌘I も使えます。

## 3 種類の数字の見方

![トークンの推移と API 換算額、アカウントの使用枠](docs/images/usage-ja.png)

**サイドバーは 6 項目です。** 「概要」で最新の動きを確認し、「使用量の分析」でモデルやプロジェクト別の内訳を見られます。契約と支払いは「費用」、ログインとリセット時刻は「アカウントと使用枠」、読み込みや同期は「データ管理」にまとめました。外観、言語、通知は「設定」で変更できます。Mac では **⌘F** で予算や為替、GitHub を直接検索できます。

| 知りたいこと | 確認する場所 |
| --- | --- |
| いつ使用枠が戻る？ | **アカウントと使用枠** で、使用済みと残りの割合を切り替えられます。リセット時刻は Claude Code と Codex の公式クライアントから取得します。Orca は不要です。 |
| 今日の使用量は？ | **トークン** をモデル、プロジェクト、デバイス別に確認できます。重複する記録はスキップします。同じリクエスト ID の内訳を修正して再度読み込むと、使用量と料金を更新します。 |
| API 料金に換算すると？ | **API 換算額** は入力、出力、キャッシュに対応する単価で算出します。単価が不明な部分は集計の対象外です。実際のサブスクリプション料金は支出として別に記録します。 |

コンテキスト使用率や 5 時間枠の割合から、記録のないクラウドのトークン数は復元できません。[使用量の書き出し方](docs/claude-export.ja.txt) · [対応ツール](docs/PLATFORMS.md)

## はじめに

1. 初回は対応するローカルの履歴を自動で読み込みます。Codex のアーカイブも対象です。ログインは不要です。「設定 → 一般 → 使い方ガイド」から案内を再表示できます。日本語、英語、簡体字中国語、韓国語に対応しています。
2. 使用枠を確認する場合は、公式クライアントでログインして「アカウントと使用枠 → 連携して確認」を選択します。
3. **デバイス同期は初期設定でオフです。** 「データ管理 → デバイス同期」で OneDrive、iCloud Drive、Google Drive などの同じ非公開フォルダを選びます。[GitHub CLI](https://cli.github.com/) で異なるアカウントにログインし、初期化済みの専用プライベートリポジトリにそれぞれ書き込み権限を与えても同期できます。専用サーバーは不要です。

同期するのは日時、ツール、モデル、トークンの内訳、仮名化した識別子などです。会話、コード、認証情報、プロジェクト名、支出、使用枠は同期しません。ファイルは圧縮されますが追加の暗号化はありません。共同編集者は内容を閲覧でき、同期を停止しても Git の履歴は残ります。使用中のデータベースは同期フォルダに置かないでください。

## Mac での実測値

Apple M1 Pro、メモリ 32 GB、macOS 27.2.1 での平均値です。待機時は同じ 1,000 件のテスト用ログを使い、アカウント確認と同期を無効にして各約 6 分間測定しました。3 行目は 1.5.0 プレビュー版で実際の記録を表示し、開発ツールの使用中に約 3 分間測定した結果です。

| 状態 | CPU | メモリ | CPU 消費電力 |
| --- | ---: | ---: | ---: |
| メニューバー待機時（改善前） | 0.159% | 61.2 MiB | 1.981 mW |
| メニューバー待機時（改善後） | 0.057% | 55.8 MiB | 0.515 mW |
| メインウインドウを表示（ビルド 13） | 0.826% | 257.65 MiB | 3.769 mW |

CPU の 100% は論理コア 1 個分です。ローカルサービスと関連する WebKit プロセスを含みます。電力は [macOS の CPU エネルギーカウンタ](https://github.com/apple-oss-distributions/xnu/blob/main/doc/observability/recount.md)から算出しました。画面や GPU の消費電力は含まれず、バッテリー駆動時間には換算できません。大量のデータの読み込み、アカウントの確認、未保存の入力によって数値は変わります。[測定方法と詳細](docs/PERFORMANCE.md)

## ビルド

Node.js 24.24 で `npm ci`、`npm run check`、`npm test` を実行します。Mac は Xcode コマンドラインツールで `npm run mac`、Windows は Go と NSIS で `npm run windows` を使用します。旧版を終了してから切り替えると、既存のデータを引き継げます。

[詳しい手順（中国語）](docs/GUIDE.zh-CN.md) · [構成とテスト](docs/ARCHITECTURE.md) · [不具合の報告](https://github.com/ws0325/argus-ai-usage/issues)

[MIT](LICENSE) © 2026 ws0325。Mac の操作方法は [CodexIsland](https://github.com/ericjypark/codex-island) を参考にしました。パネル、グラフ、集計処理は独自に実装しています。[参考プロジェクトのライセンス](mac/CodexIsland-MIT.txt) · [第三者のライセンス](docs/THIRD_PARTY.md)
