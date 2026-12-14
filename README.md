# 烟雨江湖 · Jianghu Beyond the Mist

Open **Jianghu.html** in a desktop browser with WebGL and hardware acceleration. This file works by itself. The editable version starts from **index.html** with **three.min.js** and **world.js** in the same folder. Both versions work offline without a server or installation. A mouse and keyboard are recommended. Chinese signs use the local KaiTi or fallback fonts, so the lettering depends on the installed fonts.

## A first journey

Start in Observe and choose **Riverside Town**. Press H to hide the controls. Follow the mooring line from the covered boat to the loading steps, then zoom in on the lanterns, tiled eaves and carved bridge posts. Right-drag to pan. Press R to return and H to restore the controls.

Select Walk and click the scene. The teahouse stands to the right of the gate as you face the mountain. Look for the unfinished Go game beneath the circular bamboo painting. For a quieter view, choose Observe, **Mirror Moon Lake** and **Golden afternoon**. The Gallery folder includes unretouched views captured in the browser.

| Control | Action |
| --- | --- |
| 1 | Observe. Left-drag to orbit, right-drag to pan, wheel to zoom |
| 2 | Walk from the selected landmark's ground entrance |
| 3 | Qinggong flight from the current position |
| Click and move the mouse | Look around in Walk or Qinggong. Drag if mouse capture is unavailable |
| WASD, Shift | Move and accelerate |
| Space | Jump on foot or ascend in flight |
| Q | Descend in flight |
| Escape | Release the mouse, dismiss a menu or leave the tour |
| T | Start or leave the 12-shot, 60-second tour |
| H | Hide or restore controls |
| F, R | Toggle fullscreen, reset the current view |

Use the sliders icon to select Performance, Balanced or Fine detail. Performance shortens draw distances for small details and disables shadow maps and postprocessing. Balanced can lower resolution during sustained slow frames. Fine detail extends the range of tile and facade geometry. For best results use a discrete GPU. Software WebGL can run very slowly.

## Design and scope

All six locations share one terrain and water plane. You can cross the valley continuously. Selecting a location in Walk mode starts at its ground entrance. The summit retreats are easiest to visit in Qinggong. The riverfront shops, loading pier, lake pavilion and sect halls have the most architectural detail. Secondary buildings reuse modular components. The town has accessible ground floors. The upper stories, sealed sect doors and cave are scenery.

The renderer uses procedurally painted textures, instancing, distance-based detail, cached shadows, animated foliage, projected water reflections and layered mist. On supported hardware Balanced and Fine detail add depth-based contact shading and highlight diffusion. Distant foliage uses textured planes. Walking checks terrain, floors, walls and posts. Decorative objects, cliff meshes and railings may be passed through. Fly and Observe allow free inspection, including through geometry. No combat, quests or audio are included.

## Capture and editing

The global window.videoExport exposes the tour. Use a fixed viewport, quality and climate. The example below renders one frame at 30 fps. A capture client can iterate from 0 through 1799, saving each returned canvas before advancing. The interface does not encode a movie by itself.

```js
const api = window.videoExport;
const {frames} = api.begin(api.runs[0].id, {fps: 30});
const canvas = api.frame(792);
const still = canvas.toDataURL("image/png");
api.end();
```

Edit **world.js** for geometry, camera tracks, weather and shaders, and **index.html** for the interface. Refresh index.html to see changes. Running `node bundle.cjs` regenerates the portable HTML with no npm dependencies. Three.js r160 is bundled under the MIT license in THREE-LICENSE.txt.

## Creator's assessment

This is a subjective assessment from the rendered views and navigation checks. It is not an official benchmark result.

| Area | Score | Main limitation |
| --- | ---: | --- |
| World composition | 12/15 | Compact distances and abrupt cliff transitions |
| Architecture | 18/20 | Repeated bays on secondary buildings and limited accessible interiors |
| Environmental richness | 13/15 | The ruins and figures have less fine detail than the waterfront |
| Lighting and materials | 16/20 | Layered fog and foliage cards can be apparent at close range |
| Animation | 8/10 | Simplified people, spray and wind response |
| Exploration | 8/10 | Partial collisions and occasional camera clipping |
| Cinematic presentation | 4/5 | Twelve fixed shots with cuts |
| Technical delivery | 4/5 | No sustained desktop GPU frame-rate measurement |
| **Total** | **83/100** | |

