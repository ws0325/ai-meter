<p align="center"><a href="README.md">简体中文</a> &nbsp;·&nbsp; <a href="README.en.md">English</a> &nbsp;·&nbsp; <strong>日本語</strong> &nbsp;·&nbsp; <a href="README.ko.md">한국어</a></p>

<h1 align="center">
  <img src="public/mark.svg" width="84" height="84" alt=""><br>
  QuotaWink
</h1>

<p align="center"><strong>AI の残り枠が、ひと目でわかる</strong></p>

<p align="center">Claude Code、Codex、Gemini の進み具合とリセットまでの時間を、Mac のノッチで確認できます。</p>

<p align="center"><a href="https://github.com/ws0325/quotawink/releases/download/v2.0.2/QuotaWink-2.0.2-macOS-arm64.dmg"><img src="docs/images/get-mac-ja.svg" width="218" height="44" alt="Mac 版をダウンロード"></a></p>

<p align="center"><sub>macOS 14+ · Apple silicon</sub><br>
  <a href="https://github.com/ws0325/quotawink/releases/tag/v2.0.2">2.0.2 リリースノート</a> &nbsp;·&nbsp; <a href="docs/GUIDE.ja.md">使い方</a></p>

<p align="center"><img src="docs/images/quotawink-quota-ja.png" width="640" alt="Claude Code、Codex、Gemini の使用率と次回のリセット時刻"></p>

<p align="center"><sub>Mac 版の画面。数値と時刻はサンプルです。</sub></p>

## どの作業が確認待ち？

Claude Code にリファクタリング、Codex にテスト、Gemini に差分のレビューを頼んだら、エディタに戻りましょう。ノッチの左右にツールのアイコンと状態が並ぶので、確認が必要になったらすぐに気づけます。

<p align="center"><img src="docs/images/quotawink-island-ja.png" width="337" alt="左は思考中の Codex、右は生成中の Claude Code"></p>

**ポインタを合わせてプレビュー、クリックして詳細を表示。** セッションごとに今回の経過時間とトークン数がわかります。平均速度は出力の記録がある処理中だけ表示します。ピンで固定すれば、エディタに戻ってもパネルを開いたままにできます。

<p align="center"><img src="docs/images/quotawink-sessions-ja.png" width="640" alt="実行中の 2 件は平均速度を表示し、完了した 1 件では非表示"></p>

**ノッチのない Mac でも使えます。** 画面上部の中央に置くか、メニューバーの目のアイコンから開けます。実行中だけ表示する設定なら、待機中は場所を取りません。

## One Reset · Tibo の投稿を待たずに作業を続ける

今週の残り枠で、今夜もう一度テストを回せるだろうか。**⌘2** で One Reset を開き、Codex の通知をオンにしてください。Tibo がリセットの期限を告知すると、現地時刻でカウントダウンが始まります。

<p align="center"><img src="docs/images/quotawink-reset-ja.jpg" width="100%" alt="前回の一斉リセットと次回の予告期限を同時に表示"></p>

**「明朝 8 時まで」は期限です。** 時間が過ぎても実施が確認できるまでは確認待ちのままです。一斉リセットが確認されると、接続済みのアカウントを照会します。実際に枠が回復した場合にだけ、使用率の変化をお知らせします。

初期設定はすべてオフです。公開情報の取得時にアカウントや使用量は送信しません。

[Data: codex-reset.com](https://codex-reset.com/) · [Claude Resets](https://clauderesets.com/) · [AGY Resets](https://agyresets.com/)

## サブスクでどれくらい使えた？

月額 **20 ドル** の契約で、同じ請求期間に API 料金換算で **60 ドル** 分を使ったら、契約額の **3 倍** です。実際の支出は 20 ドル。別途支払った従量制 API の料金は倍率の計算から除外します。

<p align="center"><img src="docs/images/quotawink-dashboard-ja.jpg" width="100%" alt="日ごとのツール別使用量と、API 換算額と実際の支出を分けた概要画面"></p>

棒グラフで日付を固定し、凡例でツールを選ぶと、使用量が増えた原因を絞り込めます。モデル、プロジェクト、日付ごとに明細を確認できます。単価が不明なモデルには後から価格を入力して再計算できます。

<details>
<summary>モデル別の明細と 53 週間の使用記録を見る</summary>

<p align="center"><img src="docs/images/quotawink-history-ja.jpg" width="100%" alt="モデルごとの料金とカレンダー形式の使用履歴"></p>

</details>

## アカウントは分けて、使用記録はまとめて

- **仕事用と個人用の枠を分ける。** **⌘5** でアカウントを開きます。個別ログインに対応したクライアントでは、システムのアカウントを含めて各サービス 3 件まで管理できます。ノッチには既定のアカウントを表示します。
- **複数の端末で集計する。** Mac と Windows で同じ非公開フォルダか GitHub のプライベートリポジトリを指定します。同じ記録は一度だけ集計します。
- **初期設定では Mac に保存。** 対応するローカルの使用記録はログインせずに集計できます。会話本文やコードは保存しません。任意の同期で共有するのは使用量のメタデータだけです。請求情報や認証情報は含みません。同期ファイルに追加の暗号化はないため、非公開の場所を指定してください。

## インストールと更新

**[QuotaWink 2.0.2 · Mac ↓](https://github.com/ws0325/quotawink/releases/download/v2.0.2/QuotaWink-2.0.2-macOS-arm64.dmg)** &nbsp; [SHA-256](https://github.com/ws0325/quotawink/releases/download/v2.0.2/SHA256SUMS-2.0.2.txt)

アプリケーションフォルダにドラッグして起動し、メニューバーの目のアイコンをクリックします。旧版はアイコンを右クリックし、アップデートを確認してください。

**Argus AI Usage からの更新**　これまでの記録、設定、同期フォルダをそのまま使えます。Finder に旧名が残る場合は[名前の変更手順](docs/GUIDE.ja.md#インストールと更新)をご覧ください。

**[QuotaWink 2.0.2 · Windows x64 ↓](https://github.com/ws0325/quotawink/releases/download/v2.0.2/Argus-AI-Usage-2.0.2-Windows-x64.exe)** &nbsp; [SHA-256](https://github.com/ws0325/quotawink/releases/download/v2.0.2/SHA256SUMS-2.0.2.txt)

Windows 版も QuotaWink に名称を変更しました。旧版から更新できるよう、インストーラーのファイル名とインストール先は従来のままです。履歴と設定も引き継がれます。

<sub>アプリ内更新では署名を検証します。Mac アプリはアドホック署名で、Apple の公証を受けていません。Windows インストーラには Authenticode 署名がありません。</sub>

---

[使い方](docs/GUIDE.ja.md) · [対応ツール](docs/PLATFORMS.md) · [変更履歴](CHANGELOG.md) · [過去の性能計測](docs/PERFORMANCE.md) · [ビルドとテスト](docs/ARCHITECTURE.md) · [フィードバック](https://github.com/ws0325/quotawink/issues)

[GNU AGPL v3 (AGPL-3.0-only)](LICENSE) · [Codex Island](mac/CodexIsland-MIT.txt) · [第三者のライセンス](docs/THIRD_PARTY.md)
