[中文](README.md) | [English](README.en.md) | 日本語

# 人体デッサン台

人体クロッキーの練習に使うオンラインの人形と手です。ポーズを選び、好きな角度までカメラを回し、近づいて手足が大きく見える様子を確かめ、光源を動かして影が体に沿って変わるのを観察できます。

| | オンラインで使う | 図解ガイド |
|---|---|---|
| 日本語 | [デッサン台を開く](https://illustra9527.github.io/figure-light/ja/) | [人体クロッキーの練習方法](https://illustra9527.github.io/figure-light/ja/guide/) |
| 中文 | [打開觀察台](https://illustra9527.github.io/figure-light/) | [人體速寫怎麼練](https://illustra9527.github.io/figure-light/guide/) |
| English | [Open Figure Light](https://illustra9527.github.io/figure-light/en/) | [Read the guide](https://illustra9527.github.io/figure-light/en/guide/) |

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![WebGPU](https://img.shields.io/badge/WebGPU-005A9C?logo=webgpu&logoColor=white) ![WGSL](https://img.shields.io/badge/WGSL-005A9C?logo=webgpu&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white) ![Blender](https://img.shields.io/badge/Blender-E87D0D?logo=blender&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-5FA04E?logo=nodedotjs&logoColor=white) ![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-222222?logo=githubpages&logoColor=white)

![手のひらをカメラに近づけた人形と、右側のポーズ・カメラ・光源の設定](.github/preview.ja.webp)

無料で、登録は不要です。パソコンでもスマートフォンでも使えます。

## 内容

- **16のポーズ**：立つ、座る、しゃがむ、ひざまずく、歩く、走る、パンチ、蹴り、投球、ダンス。実際の人のモーションキャプチャをもとにしています。体型は男性と女性の2種類です。
- **12種類の手のポーズ**：開く、力を抜く、握りこぶし、指さし、つまむ、円柱を握る、ペンを持つなど。右手と左手があります。指の関節のアーチで、4本の指の並び方を確かめられます。
- **自由に動くカメラ**：左右360度、地面すれすれから真上まで。近づいても人形の大きさは変わらず、パースだけが強くなります。体の部分をクリックすると、そこに合わせます。
- **人形と箱**：同じポーズ、同じ角度のまま箱に切り替えて、頭、胸、骨盤や手のひらの向きを確かめられます。
- **ガイド線**：アイレベル、肩と腰の線、動きの線、断面線。
- **ライティング**：光源の向き、高さ、大きさを変えられます。明暗は5段階、3段階、シルエットに単純化できます。
- **明暗の調子**：明部、中間調、明暗境界線、反射光、落ち影を人形や手の上に表示できます。クイズで見分ける練習もできます。
- **タイマー**：クロッキーは30秒から5分ごとにポーズが変わります。タイマーは1分から150分まで。
- **共有**：ポーズ、角度、ライティングがURLに入るので、相手も同じ画面を開けます。
- **図解ガイド**：動きの線、箱、短縮法、アイレベル、手の練習方法と、30分の練習メニュー。

石膏、果物、静物の光と影を練習したい方は、姉妹サイトの[光と影のデッサン台](https://illustra9527.github.io/sketch-light/ja/)もどうぞ。

## ブラウザ

最新のChrome、Edge、Safari。iPhone・iPadはiOS 26以降、AndroidはAndroid 12以降のChromeが必要です。

## 使用技術

| 用途 | 技術 |
|---|---|
| 光と影の計算 | WebGPU、WGSL。反射光とやわらかい影はレイトレーシングで計算し、three.jsは使っていません |
| 画面 | TypeScript、HTML、CSS |
| 人形、手、ポーズの変換 | Blender、Python、Node.js |
| ビルドと公開 | Vite、GitHub Actions、GitHub Pages |

## 素材

| 内容 | 出典 | ライセンス |
|---|---|---|
| 人形、手 | [Blender Human Base Meshes](https://download.blender.org/demo/asset-bundles/human-base-meshes/)、手の作者は Dan Ulrich | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| ポーズ | [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/)、BVHへの変換は[Bruce Hahne（cgspeed）](https://sites.google.com/a/cgspeed.com/cgspeed/motion-capture) | 自由に使用・改変・再配布できます |

どちらも加工しています。人形と手は三角形を減らして組み直し、手は12種類のポーズにしました。ポーズは1コマだけを取り出して、手首、足、手の形を調整しました。

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
