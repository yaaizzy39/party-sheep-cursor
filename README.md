# Party Sheep Cursor

二本足のシープくんが、マウスポインターに付いてくる Windows アプリです。

## 遊び方

| すること | シープくんの反応 |
| --- | --- |
| ポインターを動かす | ポインターの先端を見ながら、歩いたり走ったりして付いてくる |
| ポインターをシープくんに重ねて止める | 少し歩いてどき、ポインターの先端が見えるようにする |
| 左クリック、右クリック | ポインターの先端を手でぺちっとたたく |
| ホイール | でんぐり返し |
| ドラッグ | 両手でつかまり、ポインターに遅れずぴったり付いて歩く |
| 中クリック | メェ〜と鳴く |
| シープくんの上で左右になでる | よろこんで踊る |
| ポインターを素早く振る | 目を回す |
| 放っておく | 座って、45 秒ほどで眠る |

髪の毛と体の色は、設定画面のカラーピッカーでそれぞれ自由に選べます。作った配色は「配色を保存」で残せます (24 個まで)。

設定、パーティー、表示の切り替え、終了は、タスクトレイのアイコンから選べます。

## 開発

```
npm install
npm run dev      # 開発用に起動
npm run build    # インストーラー作成 (src-tauri/target/release/bundle/nsis/)
npm test         # 行動のテスト
npm run look     # 動きの一覧をブラウザーで見る (http://127.0.0.1:5178/test/moves.html)
```

必要なもの: Node.js、Rust (`src-tauri/rust-toolchain.toml` の版)、Visual Studio の C++ ビルドツール。

| 場所 | 内容 |
| --- | --- |
| `ui/sheep.js` | 体の形と描画 |
| `ui/moves.js` | 動き。1 つの動きが 1 つの関数で、時刻 0〜1 から姿勢を返す |
| `ui/brain.js` | いつ何をするか、どこへ行くか |
| `ui/effects.js` | 紙吹雪、音符、星、吹き出しなど |
| `ui/sound.js`, `ui/voice.js` | 効果音 (その場で合成) と鳴き声 |
| `ui/coats.js` | 色 |
| `ui/space.js` | ベクトル計算とカメラ |
| `ui/overlay.*`, `ui/settings.*` | シープくんの窓と設定画面 |
| `src-tauri/src/mouse.rs` | マウスの監視 |
| `src-tauri/src/settings.rs` | 設定の保存 |
| `src-tauri/src/main.rs` | 窓、トレイメニュー、UI から呼ぶコマンド |

動きを足すには、`ui/moves.js` に関数を書いて `MOVES` に登録し、`ui/brain.js` で `play("名前")` を呼びます。
