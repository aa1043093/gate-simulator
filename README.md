# 改札機シミュレータ

[**ブラウザで遊ぶ**](https://aa1043093.github.io/gate-simulator/)　·　[開発ガイド](docs/development.md)　·　[不具合を報告](https://github.com/aa1043093/gate-simulator/issues)

EG40・EG-7000・EG30 を切り替えて、きっぷの投入、ICタッチ、旅客の通過、駅員の対応を3Dで試せます。センサーの反応や通過判定を表示したり、改札の配置と人の流れを変えて駅を運用したりできます。

![スマートフォン横画面でのEG40の旅客操作](docs/mobile.png)

スマートフォンでは横向きにすると、左手で移動しながら右手でタッチやきっぷの受け渡しができます。初回は選択した機種のデータを読み込みます。

## 配布版

| 用途 | 入手先 |
| --- | --- |
| そのまま遊ぶ | [GitHub Pages](https://aa1043093.github.io/gate-simulator/) |
| オフラインで遊ぶ | 下記の成果物から `改札機シミュレータ.html` を開く |
| 自分のGoogleアカウントで動かす | 成果物の `gate-simulator-gas.zip` を展開して[セットアップ手順](gas/README.txt)に従う |

[GitHub Actions の main の実行一覧](https://github.com/aa1043093/gate-simulator/actions/workflows/pages.yml?query=branch%3Amain)で成功した実行を開き、**Artifacts → gate-simulator** をダウンロードすると、オフライン版とGAS版が入っています。取得にはGitHubへのログインが必要です。

## 開発を始める

Python 3.12、Node.js 24、`rsvg-convert` と日本語フォントを用意します。[OS別の準備とテスト方法](docs/development.md)も参照してください。

```sh
git clone https://github.com/aa1043093/gate-simulator.git
cd gate-simulator
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python scripts/build.py
python scripts/test.py
python -m http.server 8000 --bind 127.0.0.1 --directory dist/site
```

[http://127.0.0.1:8000/](http://127.0.0.1:8000/) で確認できます。編集した後はビルドを再実行してください。

## どこを編集するか

| 対象 | 場所 |
| --- | --- |
| 券の処理・精算、通過判定 | [tickets](src/tickets)・[sensors](src/sensors) |
| 旅客・駅員の判断と移動、駅運用 | [npc](src/npc)・[station](src/station) |
| 旅客操作、スマホ画面、監視盤 | [player](src/player)・[ui](src/ui) |
| 3D描画、機種別の外観 | [rendering](src/rendering)・[models](src/models) |
| 設定、音の再生、ログ、リプレイ | [core](src/core) |
| 外形図、音源、旅客モニタ、センサー座標 | [assets](assets) |
| 組み立てと回帰テスト | [scripts](scripts)・[tests](tests) |

変更を提案するときは [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

本作は非公式のシミュレータです。実機の動作と異なる場合があります。コード、音源、図面などの再利用については[権利に関する案内](NOTICE.md)をご確認ください。
