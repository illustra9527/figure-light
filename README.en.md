[中文](README.md) | English | [日本語](README.ja.md)

# Figure Light

An online mannequin and hand for figure drawing practice. Pick a pose, circle to the angle you want, move in close to see hands and feet grow, and move the lamp to see how shadows wrap around the body.

| | Use it online | Illustrated guide |
|---|---|---|
| English | [Open Figure Light](https://illustra9527.github.io/figure-light/en/) | [How to practice figure drawing](https://illustra9527.github.io/figure-light/en/guide/) |
| 中文 | [打開觀察台](https://illustra9527.github.io/figure-light/) | [人體速寫怎麼練](https://illustra9527.github.io/figure-light/guide/) |
| 日本語 | [デッサン台を開く](https://illustra9527.github.io/figure-light/ja/) | [ガイドを読む](https://illustra9527.github.io/figure-light/ja/guide/) |

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![WebGPU](https://img.shields.io/badge/WebGPU-005A9C?logo=webgpu&logoColor=white) ![WGSL](https://img.shields.io/badge/WGSL-005A9C?logo=webgpu&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white) ![Blender](https://img.shields.io/badge/Blender-E87D0D?logo=blender&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-5FA04E?logo=nodedotjs&logoColor=white) ![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-222222?logo=githubpages&logoColor=white)

![A mannequin reaching out with its palm close to the camera, with pose, camera and light settings on the right](.github/preview.en.webp)

Free, no account needed, on computers and phones.

## What is inside

- **16 poses**: standing, seated, crouching, kneeling, walking, running, punching, kicking, pitching and dancing, taken from motion capture of real people. Male and female body types.
- **12 hand poses**: open, relaxed, fist, pointing, pinching, gripping, holding a pen and more, for the right and left hand. Knuckle arcs show how the four fingers line up.
- **A camera that goes anywhere**: 360° around, from ground level to directly above. When you move in, the figure stays the same size and only the perspective gets stronger. Click a part of the body to aim at it.
- **Figure or boxes**: switch the same pose and angle to boxes to see which way the head, chest, pelvis or palm face.
- **Guide lines**: horizon, shoulders and hips, action line, and cross contours.
- **Lighting**: change the direction, height and size of the lamp. Reduce the shading to 5 values, 3 values or a silhouette.
- **Shading labels and quiz**: mark the light, halftone, core shadow, reflected light and cast shadow on the figure or hand, or test yourself on them.
- **Timers**: gesture sessions change the pose every 30 seconds to 5 minutes, and the drawing timer runs from 1 to 150 minutes.
- **Sharing**: pose, angle and lighting are all in the link, so others see exactly the same view.
- **Illustrated guide**: how to practice the action line, boxes, foreshortening, eye level and hands, with a 30-minute plan.

To study light on plaster shapes, fruit and still life, try its sister project [Sketch Light](https://illustra9527.github.io/sketch-light/en/).

## Browsers

A current Chrome, Edge or Safari. iPhone and iPad need iOS 26 or later; Android needs version 12 or later with Chrome.

## Built with

| Part | Technology |
|---|---|
| Light and shadow | WebGPU and WGSL. Reflected light and soft shadows are ray traced, without three.js |
| Interface | TypeScript, HTML, CSS |
| Converting the mannequin, hand and poses | Blender, Python, Node.js |
| Build and hosting | Vite, GitHub Actions, GitHub Pages |

## Credits

| Content | Source | License |
|---|---|---|
| Mannequins and hand | [Blender Human Base Meshes](https://download.blender.org/demo/asset-bundles/human-base-meshes/), hand by Dan Ulrich | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Poses | [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/), BVH conversion by [Bruce Hahne (cgspeed)](https://sites.google.com/a/cgspeed.com/cgspeed/motion-capture) | Free to use, modify and redistribute |

Both were modified: the mannequins and hand have fewer triangles and were regrouped; the hand was posed in 12 ways; each pose is a single frame with adjusted wrists, feet and hands.

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
