中文 | [English](README.en.md) | [日本語](README.ja.md)

# 人體構造觀察台

練人體速寫用的線上人偶和手。選一個姿勢，把鏡頭繞到想看的角度，貼近看手腳怎麼變大，再移動燈看影子怎麼跟著身體轉。

| | 線上使用 | 圖解教學 |
|---|---|---|
| 中文 | [打開觀察台](https://illustra9527.github.io/figure-light/) | [人體速寫怎麼練](https://illustra9527.github.io/figure-light/guide/) |
| English | [Open Figure Light](https://illustra9527.github.io/figure-light/en/) | [Read the guide](https://illustra9527.github.io/figure-light/en/guide/) |
| 日本語 | [デッサン台を開く](https://illustra9527.github.io/figure-light/ja/) | [ガイドを読む](https://illustra9527.github.io/figure-light/ja/guide/) |

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![WebGPU](https://img.shields.io/badge/WebGPU-005A9C?logo=webgpu&logoColor=white) ![WGSL](https://img.shields.io/badge/WGSL-005A9C?logo=webgpu&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white) ![Blender](https://img.shields.io/badge/Blender-E87D0D?logo=blender&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-5FA04E?logo=nodedotjs&logoColor=white) ![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-222222?logo=githubpages&logoColor=white)

![伸手擋的人偶，手掌離鏡頭很近，右邊是姿勢、鏡頭和燈的設定](.github/preview.webp)

免費，不用註冊，電腦和手機都能用。

## 內容

- **16 個姿勢**：站、坐、蹲、跪、走、跑、出拳、踢、投球、跳舞，取自真人的動作捕捉。男性和女性兩種身形。
- **12 個手勢**：張開、放鬆、握拳、指、捏、抓圓柱、握筆等，右手和左手都有。手有自己的指節弧線，可以看四根手指怎麼排。
- **自由移動的鏡頭**：左右 360 度，從貼地仰視到頭頂俯視。拉近時人維持一樣大，只有透視變強。點身體的部位就能對準那裡。
- **人偶和方塊**：同一個姿勢、同一個角度，一鍵換成方塊，看清楚頭、胸口、骨盆或手掌各朝哪裡。
- **輔助線**：視平線、肩線和髖線、動態線、橫切線。
- **打光**：燈的方向、高度和大小都能調。明暗可以簡化成 5 階、3 階或剪影。
- **五大調**：把亮面、灰面、明暗交界線、反光和投影標在人偶或手上，也可以用猜題練習分辨。
- **計時**：連續速寫每 30 秒到 5 分鐘自動換姿勢；計時作畫 1 到 150 分鐘。
- **分享**：姿勢、角度和打光都在網址裡，對方打開就是同一個畫面。
- **圖解教學**：動態線、方塊化、透視縮短、視平線和手怎麼練，附 30 分鐘的練習菜單。

想練石膏、水果和靜物的光影，可以用姊妹作[素描光影觀察台](https://illustra9527.github.io/sketch-light/)。

## 瀏覽器

新版 Chrome、Edge、Safari。iPhone 和 iPad 要 iOS 26 以上，Android 要 12 以上並使用 Chrome。

## 使用技術

| 用途 | 技術 |
|---|---|
| 光影計算 | WebGPU、WGSL。反光和軟影子由光線追蹤算出來，沒有用 three.js |
| 介面 | TypeScript、HTML、CSS |
| 人偶、手和姿勢的轉檔 | Blender、Python、Node.js |
| 建置和上線 | Vite、GitHub Actions、GitHub Pages |

## 素材來源

| 內容 | 來源 | 授權 |
|---|---|---|
| 人偶、手 | [Blender Human Base Meshes](https://download.blender.org/demo/asset-bundles/human-base-meshes/)，手的作者是 Dan Ulrich | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| 姿勢 | [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/)，BVH 檔由 [Bruce Hahne（cgspeed）](https://sites.google.com/a/cgspeed.com/cgspeed/motion-capture) 轉換 | 可自由使用、修改和散布 |

都有修改：人偶和手減少三角形並重新分組，手擺成 12 個手勢，姿勢只取其中一格，再調整手腕、腳掌和手勢。

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
