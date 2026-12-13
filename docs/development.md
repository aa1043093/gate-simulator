# 開発ガイド

## 環境を用意する

CIでは Ubuntu 24.04、Python 3.12、Node.js 24 を使います。PythonとNode.jsは先に用意してください。通常のテストはNode.jsの標準モジュールのみで動きます。

macOSでHomebrewを使う場合

```sh
brew install librsvg
```

Ubuntuの場合

```sh
sudo apt-get update
sudo apt-get install -y python3-venv librsvg2-bin fonts-noto-cjk
```

リポジトリのルートで次を実行します。

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python scripts/build.py
```

## ビルドの流れ

- [build_eg40.py](../scripts/build_eg40.py) と [build_shinkansen.py](../scripts/build_shinkansen.py) が外形図から3D形状を生成します。EG-7000とEG30は幹改札の処理を共有しています。
- [common.py](../scripts/common.py) が [viewer.json](../src/viewer.json) の対応表を読み、[ビューアのテンプレート](../src/ui/viewer_3d.html)に各部品を挿入します。配列のファイルは記載順に連結され、同一スコープで動作します。関数の移動や初期化順の変更時はこの順序を確認してください。
- [音源の対応表](../assets/audio/manifest.json)が機種、イベント、WAVファイルを対応づけます。WAVはモノラル16ビットPCMです。機種共通は `common/`、幹改札共通は `shinkansen/`、専用音は機種別のフォルダに置きます。
- [build.py](../scripts/build.py) が3機種のビューアを組み立て、オフライン版、Pages版、GAS版を生成します。実行環境のフォントやSVG描画ライブラリによって、生成画像に差が出る場合があります。

| 成果物 | パス |
| --- | --- |
| 各機種のテスト対象 | `dist/viewers/` |
| Pagesへ配信する4つのHTML | `dist/site/` |
| ログイン不要の配布用ZIP（GAS版・オフライン版） | `dist/site/downloads/` |
| 3機種を埋め込んだ単体版 | `dist/改札機シミュレータ.html` |
| Google Apps Script用 | `dist/gate-simulator-gas.zip` |

## テストする

ビルド済みのHTMLに対して実行します。修正後は先に再ビルドしてください。

```sh
python scripts/test.py
python scripts/test.py --model eg7000 --suite traffic
python scripts/test.py --model eg40 --suite station --suite station-party
python scripts/test.py --help
```

全体では3機種ごとに12組の回帰テストと、共通のエラー継続テストを実行します。テスト用の乱数は再現用に固定し、`STATION_TEST_SEED` で変更できます。

### モバイル画面の任意テスト

Google Chromeが入った環境で、Playwrightを追加すると実行できます。

```sh
npm install --no-save --package-lock=false playwright
node tests/check_pages.cjs
node tests/check_gas.cjs
```

ローカル配信で3機種を切り替え、タッチ操作と画面回転を確認します。check_pages.cjs は引数で公開URLも指定できます。check_gas.cjs はGoogleドライブとGASの応答をローカルで模擬して、データ復元、読み込み失敗からの再試行、タッチ操作、設定保存を検証します。

## 公開する仕組み

[Actions](../.github/workflows/pages.yml) でブランチへのpushとmain向けのプルリクエストを検証します。 Pagesの配信元はGitHub Actionsです。mainのビルドとテストに成功すると `dist/site/` を配信します。公開サイトの更新に生成HTMLのコミットは不要です。

`v` で始まるタグをpushすると、単体HTMLとGAS版ZIPを添付したリリースの下書きを作成します。リリース自体の公開は手動です。
