# Prompt 紀錄本 (Prompt History)

本文件依照專案開發規範，完整記錄每一次 Git Commit 對應的使用者原始 Prompt 及該階段實作內容，確保 Vibe Coding 歷程清晰可追溯。

---

## 使用者原始 Prompt

```text
我想整一隻遊戲好似 trainlax 咁, 主要係透過旋轉一格格嘅路軌, 令到火車可以去到車站, 但係我想隨機生成無限關卡, 可以俾小朋友一直玩, 同埋可以有唔同國家嘅火車, 唔同城市唔同場景, 背景音樂係古典音樂, 目標喺xbox 嘅edge 可以用手制玩, 又或者喺電腦用keyboard and mouse 玩都得

每一個commit , 都將對應嘅prompt 都記低, 亦都要生成計劃書嘅markdown 先開工
```

---

## Commit 紀錄

### Commit 1 — 生成開發計劃書與建立 Prompt 紀錄
- **階段說明**：在撰寫任何遊戲程式碼之前，先行建立完整開發計劃書 [`PLAN.md`](./PLAN.md) 與 Prompt 紀錄本 `PROMPTS.md`，定義遊戲核心玩法、無限隨機關卡演算法、六大國家火車與場景、古典音樂多聲部合成及 Xbox Edge 手掣／鍵盤滑鼠雙棲控制設計。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 我想整一隻遊戲好似 trainlax 咁, 主要係透過旋轉一格格嘅路軌, 令到火車可以去到車站, 但係我想隨機生成無限關卡, 可以俾小朋友一直玩, 同埋可以有唔同國家嘅火車, 唔同城市唔同場景, 背景音樂係古典音樂, 目標喺xbox 嘅edge 可以用手制玩, 又或者喺電腦用keyboard and mouse 玩都得
  >
  > 每一個commit , 都將對應嘅prompt 都記低, 亦都要生成計劃書嘅markdown 先開工

### Commit 2 — 核心路軌引擎、無限隨機生成器與六國主題資料
- **階段說明**：實作路軌旋轉幾何 (`src/core/tiles.js`)、方向與難度常數 (`src/core/constants.js`)、連通追蹤求解器與連續圓弧曲線取樣 (`src/core/solver.js`)、100% 可解無限隨機關卡生成器與智慧提示器 (`src/core/generator.js`)、六大國家火車與場景主題配置 (`src/data/themes.js`)，以及涵蓋 120 關隨機驗證與曲線連續性的單元測試 (`tests/core.test.js`)。
- **交付檔案**：`package.json`、`src/core/*`、`src/data/themes.js`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 我想整一隻遊戲好似 trainlax 咁, 主要係透過旋轉一格格嘅路軌, 令到火車可以去到車站, 但係我想隨機生成無限關卡, 可以俾小朋友一直玩, 同埋可以有唔同國家嘅火車, 唔同城市唔同場景, 背景音樂係古典音樂, 目標喺xbox 嘅edge 可以用手制玩, 又或者喺電腦用keyboard and mouse 玩都得
  >
  > 每一個commit , 都將對應嘅prompt 都記低, 亦都要生成計劃書嘅markdown 先開工

### Commit 3 — 古典音樂多聲部 Web Audio 引擎與火車音效
- **階段說明**：建立 5 首經典古典音樂雙聲部樂譜資料（巴哈《G大調小步舞曲》、薩蒂《裸體歌舞第一號》、莫札特《小星星變奏曲主題》、柴可夫斯基《花之圓舞曲》、貝多芬《歡樂頌》）與 Web Audio API 鋼琴／音樂盒合成器，並支援木質路軌旋轉音效、各國火車專屬汽笛及到站慶祝禮樂。
- **交付檔案**：`src/audio/classicalScores.js`、`src/audio/soundEngine.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 我想整一隻遊戲好似 trainlax 咁, 主要係透過旋轉一格格嘅路軌, 令到火車可以去到車站, 但係我想隨機生成無限關卡, 可以俾小朋友一直玩, 同埋可以有唔同國家嘅火車, 唔同城市唔同場景, 背景音樂係古典音樂, 目標喺xbox 嘅edge 可以用手制玩, 又或者喺電腦用keyboard and mouse 玩都得
  >
  > 每一個commit , 都將對應嘅prompt 都記低, 亦都要生成計劃書嘅markdown 先開工

### Commit 4 — 六國火車曲線行駛與城市場景 Canvas 渲染系統
- **階段說明**：實作高解析度 Canvas 2D 渲染模組，包含六大國家特色火車頭與連動車廂沿圓弧曲線平滑轉彎 (`src/render/trainRenderer.js`)、可旋轉立體木質路軌方塊與通電金光及六國地標風景繪製 (`src/render/boardRenderer.js`)，以及櫻花／雪花／蒸汽煙圈／慶祝彩紙粒子特效 (`src/render/effects.js`)。
- **交付檔案**：`src/render/effects.js`、`src/render/trainRenderer.js`、`src/render/boardRenderer.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 我想整一隻遊戲好似 trainlax 咁, 主要係透過旋轉一格格嘅路軌, 令到火車可以去到車站, 但係我想隨機生成無限關卡, 可以俾小朋友一直玩, 同埋可以有唔同國家嘅火車, 唔同城市唔同場景, 背景音樂係古典音樂, 目標喺xbox 嘅edge 可以用手制玩, 又或者喺電腦用keyboard and mouse 玩都得
  >
  > 每一個commit , 都將對應嘅prompt 都記低, 亦都要生成計劃書嘅markdown 先開工

### Commit 5 — 跨平台輸入系統、主遊戲介面與整合測試
- **階段說明**：實作 Xbox Microsoft Edge 手掣 Gamepad API 60fps 輪詢、搖桿死區與按鈕邊緣觸發、鍵盤與滑鼠/觸控統一輸入管理 (`src/input/inputManager.js`)；完成 10-foot 電視無捲軸響應式主介面 (`index.html`、`styles/main.css`、`src/main.js`)、世界鐵道護照彈窗與自動出發下一關功能；新增手掣輸入單元測試並撰寫 `README.md`。
- **交付檔案**：`src/input/inputManager.js`、`index.html`、`styles/main.css`、`src/main.js`、`README.md`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 我想整一隻遊戲好似 trainlax 咁, 主要係透過旋轉一格格嘅路軌, 令到火車可以去到車站, 但係我想隨機生成無限關卡, 可以俾小朋友一直玩, 同埋可以有唔同國家嘅火車, 唔同城市唔同場景, 背景音樂係古典音樂, 目標喺xbox 嘅edge 可以用手制玩, 又或者喺電腦用keyboard and mouse 玩都得
  >
  > 每一個commit , 都將對應嘅prompt 都記低, 亦都要生成計劃書嘅markdown 先開工

### Commit 6 — 修復火車行駛音效錯誤並最佳化車廂出站與介面細節
- **階段說明**：修復 `SoundEngine.playChugTick` 缺少 `ctx` 宣告導致火車開動時中斷主迴圈的錯誤；為 `loop()` 加入 `try/finally` 保護並從待發位置平順加速；修正 `[hidden]` CSS 規則使無中途站關卡隱藏星星進度徽章；新增內嵌 SVG favicon 消除 404；最佳化 `drawTrainOnSpline` 讓後方車廂於發車後才依序從車站月台駛出；並於 `tests/core.test.js` 補強 `SoundEngine` 單元測試。
- **交付檔案**：`src/audio/soundEngine.js`、`src/main.js`、`styles/main.css`、`index.html`、`src/render/trainRenderer.js`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 我想整一隻遊戲好似 trainlax 咁, 主要係透過旋轉一格格嘅路軌, 令到火車可以去到車站, 但係我想隨機生成無限關卡, 可以俾小朋友一直玩, 同埋可以有唔同國家嘅火車, 唔同城市唔同場景, 背景音樂係古典音樂, 目標喺xbox 嘅edge 可以用手制玩, 又或者喺電腦用keyboard and mouse 玩都得
  >
  > 每一個commit , 都將對應嘅prompt 都記低, 亦都要生成計劃書嘅markdown 先開工

---

## V2 改版使用者 Prompt

```text
畫面太兒童向, 要轉做3D 畫面, 另外, 5x5 都嫌太細, 可以整到20 x 20, 另外仲要考慮可以兩架車, 同埋分支路軌, 環迴等難度, 但你可以相信火車只要條路通, 佢一定返到屋企
```

### Commit 7 — 更新 V2 開發計劃書（3D 寫實微縮畫面、20×20、雙車、分支與環迴）
- **階段說明**：依照「先生成計劃書 markdown 再開工」規範，在撰寫 V2 程式碼前先行更新 [`PLAN.md`](./PLAN.md) 與 `PROMPTS.md`，規劃 Three.js 寫實微縮 3D 渲染系統、最高 `20×20` 棋盤與自由鏡頭、雙列車同時調度、三向／四向分支路軌、環迴拓樸及「只要條路通一定返到屋企」智慧尋路架構。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 畫面太兒童向, 要轉做3D 畫面, 另外, 5x5 都嫌太細, 可以整到20 x 20, 另外仲要考慮可以兩架車, 同埋分支路軌, 環迴等難度, 但你可以相信火車只要條路通, 佢一定返到屋企

### Commit 8 — 打包 Three.js 並升級 20×20 雙列車、分支路軌與環迴核心引擎
- **階段說明**：將 Three.js ES 模組本地化至 `vendor/three/` 以支援零建置離線／GitHub Pages 執行；升級核心路軌支援 `TEE`（三向分支道岔）與 `FOUR_WAY`（四向全通樞紐）；將求解器升級為多列車有向狀態圖 BFS 智慧尋路（「只要條路通一定返到屋企」，自動選擇分支並完美處理環迴／掉頭線）；重寫地圖生成器為高速 O(N log N) 權重 Dijkstra，支援最高 `20×20`、雙列車、顯式環迴與分支道岔，並通過全部 9 項單元測試。
- **交付檔案**：`.gitignore`、`vendor/three/*`、`src/core/*`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 畫面太兒童向, 要轉做3D 畫面, 另外, 5x5 都嫌太細, 可以整到20 x 20, 另外仲要考慮可以兩架車, 同埋分支路軌, 環迴等難度, 但你可以相信火車只要條路通, 佢一定返到屋企

### Commit 9 — 建置 Three.js 精緻寫實微縮 3D 場景、鐵道與六國雙列車系統
- **階段說明**：將六國主題配色全面升級為建築微縮模型質感 (`src/data/themes.js`)；實作 Three.js WebGL 場景、暖陽光影與軟陰影、平滑平移／縮放／旋轉鏡頭與高效 O(1) 射線格點選取 (`src/render/scene3D.js`)；實作共享幾何體高速 3D 棋盤（支援 `20×20` 400 格流暢 60fps）、礫石木枕金屬鋼軌、`TEE` 道岔轉轍燈、`FOUR_WAY` 樞紐、面向鏡頭車站標牌與六國 3D 微縮地標 (`src/render/board3D.js`)；以及 3D 六國雙列車模型、動態煙霧與慶祝粒子 (`src/render/train3D.js`)。
- **交付檔案**：`src/data/themes.js`、`src/render/scene3D.js`、`src/render/board3D.js`、`src/render/train3D.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 畫面太兒童向, 要轉做3D 畫面, 另外, 5x5 都嫌太細, 可以整到20 x 20, 另外仲要考慮可以兩架車, 同埋分支路軌, 環迴等難度, 但你可以相信火車只要條路通, 佢一定返到屋企

### Commit 10 — 完成 3D 鏡頭與手掣控制、雙列車防撞調度與沉穩現代控制台介面
- **階段說明**：升級 `src/input/inputManager.js` 支援 Xbox 右搖桿 3D 鏡頭平移／旋轉、`LT`/`RT` 縮放及鍵盤視角控制；將 `index.html` 與 `styles/main.css` 全面改版為全螢幕 3D 舞台配半透明深石板磨砂控制台（新增 `6×6`–`20×20` 格數選擇、單／雙列車切換、逐車連通狀態與右側鏡頭工具列）；重寫 `src/main.js` 整合 Three.js 3D 互動與雙列車閉塞防撞自動避讓；移除舊版 2D 渲染檔並更新 `README.md`。
- **交付檔案**：`src/input/inputManager.js`、`index.html`、`styles/main.css`、`src/main.js`、`README.md`、`PROMPTS.md`（並移除舊版 2D 渲染器）
- **對應 Prompt**：
  > 畫面太兒童向, 要轉做3D 畫面, 另外, 5x5 都嫌太細, 可以整到20 x 20, 另外仲要考慮可以兩架車, 同埋分支路軌, 環迴等難度, 但你可以相信火車只要條路通, 佢一定返到屋企

### Commit 11 — 最佳化 3D 車站標牌水平朝向、20×20 全景構圖與發車鏡頭自動置中
- **階段說明**：改用 `camera.quaternion` 令所有 3D 車站標牌（`1 出發`/`1 屋企`/`2 出發`/`2 屋企`）於邊角依然保持水平不傾斜；微調 `20×20` 全景鏡頭距離與上下留白；於列車出發時平滑拉回全景鏡頭以完整欣賞雙車行駛。
- **交付檔案**：`src/render/board3D.js`、`src/render/scene3D.js`、`src/main.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 畫面太兒童向, 要轉做3D 畫面, 另外, 5x5 都嫌太細, 可以整到20 x 20, 另外仲要考慮可以兩架車, 同埋分支路軌, 環迴等難度, 但你可以相信火車只要條路通, 佢一定返到屋企

---

## V3 改版使用者 Prompt

```text
整得好好, 但電車唔應該有煙, 另外, 終點同起點可以打橫, 但唔可以背對鏡頭, 另外,  大部分設定應該要用選單, 唔好乜都攤曬出嚟, 另外, 可以考慮三車, 四車嘅情況, 最多五車, 出發同終點可以再醒目少少, 分別大少少, 咁就完美
```

### Commit 12 — 更新 V3 開發計劃書（電車無煙、車站不背對鏡頭、設定收歸選單、最多五車與醒目起終點）
- **階段說明**：依照「先生成計劃書 markdown 再開工」規範，在撰寫 V3 程式碼前先行更新 [`PLAN.md`](./PLAN.md) 與 `PROMPTS.md`，規劃電力列車無煙規則、車站禁止朝北（背對鏡頭）約束、極簡主畫面與統一 `☰ 選單`、最多 5 架列車支援及高對比 3D 出發車庫／終點鐘樓總站建築。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 整得好好, 但電車唔應該有煙, 另外, 終點同起點可以打橫, 但唔可以背對鏡頭, 另外,  大部分設定應該要用選單, 唔好乜都攤曬出嚟, 另外, 可以考慮三車, 四車嘅情況, 最多五車, 出發同終點可以再醒目少少, 分別大少少, 咁就完美

### Commit 13 — 實作最多五車、車站不背對鏡頭規則與電力列車無煙設定
- **階段說明**：於 `src/data/themes.js` 加入 `emitsSmoke` 旗標（日本新幹線、瑞士冰河特快、法國 TGV、香港都會列車皆設為 `false` 電力無煙；僅英國蒸汽與美國柴油為 `true`）；於 `src/core/constants.js` 新增 5 套高對比鐵路線配色與三車／四車／五車難度模式；於 `src/core/generator.js` 支援 1–5 架列車生成並於尋路階段嚴格禁止起點與終點車站朝北（背對鏡頭），僅容許打橫（東／西）或正向鏡頭（南）；全面擴充單元測試驗證 48 關 100% 通過。
- **交付檔案**：`src/data/themes.js`、`src/core/constants.js`、`src/core/generator.js`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 整得好好, 但電車唔應該有煙, 另外, 終點同起點可以打橫, 但唔可以背對鏡頭, 另外,  大部分設定應該要用選單, 唔好乜都攤曬出嚟, 另外, 可以考慮三車, 四車嘅情況, 最多五車, 出發同終點可以再醒目少少, 分別大少少, 咁就完美

### Commit 14 — 重塑醒目 3D 出發圓拱車庫與高聳終點鐘樓、五線塗裝及電車無煙渲染
- **階段說明**：徹底拉開起點與終點站視覺差異——出發站改為工業半圓拱頂車庫＋高架信號龍門架配高對比白底彩色粗框 `▶ N 出發` 標牌；終點站改為高聳歐陸尖頂鐘樓總站＋雙層脈動光環＋旋轉金星配飽滿幹線色彩金框 `🏠 N 終點` 標牌 (`src/render/board3D.js`)；全面支援 5 條幹線發光路軌與 1–5 號列車專屬塗裝，並在 `src/render/train3D.js` 嚴格禁止電力列車產生煙霧。
- **交付檔案**：`src/render/board3D.js`、`src/render/train3D.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 整得好好, 但電車唔應該有煙, 另外, 終點同起點可以打橫, 但唔可以背對鏡頭, 另外,  大部分設定應該要用選單, 唔好乜都攤曬出嚟, 另外, 可以考慮三車, 四車嘅情況, 最多五車, 出發同終點可以再醒目少少, 分別大少少, 咁就完美

### Commit 15 — 極簡主畫面、統一選單整合、1–5 車調度與電車無煙串接
- **階段說明**：大幅精簡主畫面 HUD（僅留左上角 `☰ 選單` 與極簡資訊、右上角 1–5 號車即時狀態、底部 3 顆核心遊玩鍵與右下角微縮縮放鍵）；將所有國家場景、地圖格數（`6×6`–`20×20`）、列車數（`1–5 架車`）、6 大難度模式、古典音樂選曲與靜音、鏡頭選項及操作說明全部整併至統一 `☰ 選單`；於 `src/main.js` 嚴格依據 `theme.emitsSmoke` 控制煙霧（電力列車全程零煙霧）並更新 `README.md`。
- **交付檔案**：`index.html`、`styles/main.css`、`src/input/inputManager.js`、`src/main.js`、`README.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 整得好好, 但電車唔應該有煙, 另外, 終點同起點可以打橫, 但唔可以背對鏡頭, 另外,  大部分設定應該要用選單, 唔好乜都攤曬出嚟, 另外, 可以考慮三車, 四車嘅情況, 最多五車, 出發同終點可以再醒目少少, 分別大少少, 咁就完美

### Commit 16 — 瀏覽器實測後微調選單組合操作體驗與深色捲軸
- **階段說明**：根據 3D 瀏覽器實測反饋微調統一選單體驗：於選單內切換地圖格數、列車數量、難度預設或點擊換關時保留目前選擇的國家場景（不重置回日本），點選國家時保持選單開啟以方便一次配搭「國家＋格數＋車數＋音樂」，並維持手掣焦點同步；同時為 `.modal-card` 套用深色極簡捲軸樣式，完成全套 1–5 車與無煙／蒸汽實測零錯誤。
- **交付檔案**：`src/main.js`、`styles/main.css`、`PROMPTS.md`
- **對應 Prompt**：
  > 整得好好, 但電車唔應該有煙, 另外, 終點同起點可以打橫, 但唔可以背對鏡頭, 另外,  大部分設定應該要用選單, 唔好乜都攤曬出嚟, 另外, 可以考慮三車, 四車嘅情況, 最多五車, 出發同終點可以再醒目少少, 分別大少少, 咁就完美

### Commit 17 — 新增 10 首古典音樂擴充計劃書 (V3.1)
- **階段說明**：遵循「先出計劃書再開工」規範，於 `PLAN.md` 規劃新增 10 首橫跨巴洛克、古典、浪漫與印象派的多聲部古典名曲（曲庫由 5 首擴充至 15 首）與自動化驗證方案，並記錄對應 Prompt 至 `PROMPTS.md`。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 加多十首古典音樂

### Commit 18 — 新增 10 首多聲部古典名曲（總曲庫擴充至 15 首）與完整驗證
- **階段說明**：於 `src/audio/classicalScores.js` 實作 10 首多聲部古典名曲（卡農、給愛麗絲、月光曲、G大調弦樂小夜曲、四季《春》、蕭邦降E大調夜曲、藍色多瑙河、G弦之歌、布拉姆斯搖籃曲、新世界交響曲《念故鄉》），將古典曲庫由 5 首擴充至 15 首；更新 `index.html` 選單標題顯示（15 首）與 `README.md`；擴充 `tests/core.test.js` 逐曲驗證全部 15 首的音高、拍號區間與 `SoundEngine` 排程，單元測試 10/10 通過並完成瀏覽器 3×5 曲目選單與切歌實測零錯誤。
- **交付檔案**：`src/audio/classicalScores.js`、`index.html`、`README.md`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 加多十首古典音樂

### Commit 19 — 路線同色化與起點屋／終點旗圖示校正計劃書 (V3.2)
- **階段說明**：遵循「先出計劃書再開工」規範，於 `PLAN.md` 規劃路線顏色全程跟隨所屬車站色彩（連通中、已貫通、終點光環與 HUD 狀態一致）及起點改用屋圖示（🏠）、終點改用旗圖示（🏁＋3D 飄揚終點旗）的設計方案，並記錄對應 Prompt 至 `PROMPTS.md`。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 路線嘅顏色最好跟車站一樣色，另外，終點用屋icon 就好誤導，起點用屋，終點用旗先啱

### Commit 20 — 路線全程跟隨車站同色，並改為起點用屋 🏠、終點用旗 🏁（連 3D 飄揚終點旗）
- **階段說明**：修正 `src/core/constants.js` 5 條幹線的 `glowHex` 與新增 `solvedGlowHex` 使其與車站主色嚴格一致（1 號紅線路線改為紅色而非黃色）；於 `src/core/solver.js` 新增 `solvedPairOwnerMap` 追蹤每段已貫通路段所屬車站編號；於 `src/render/board3D.js` 加寬路軌光帶至 `0.18`，讓連通中（半透明同色）、已貫通（高飽和實心同色）、道岔指示燈與終點光環皆保持各自車站顏色，同時將起點改為溫馨斜頂起點屋＋白底彩框「屋 🏠 出發」標牌，終點改為高聳終點塔＋金桿飄揚 3D 格仔終點旗＋彩底金框「旗 🏁 終點」標牌；更新 `styles/main.css` 讓貫通後的右上角列車膠囊保留各線本色，並更新 `README.md` 與 `tests/core.test.js`（11/11 通過及 3D 瀏覽器單車與三車實機截圖驗證零錯誤）。
- **交付檔案**：`src/core/constants.js`、`src/core/solver.js`、`src/render/board3D.js`、`styles/main.css`、`README.md`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 路線嘅顏色最好跟車站一樣色，另外，終點用屋icon 就好誤導，起點用屋，終點用旗先啱

### Commit 21 — V4 俯瞰純淨 3D、音樂隨機切換與通關中文詞語小教室計劃書
- **階段說明**：遵循「先出計劃書再開工」規範，於 `PLAN.md` 規劃 V4 四大改版項目（更俯瞰 Overtop 3D 視角、移除車站浮動文字標籤並優化 3D 終點旗俯瞰可視性、15 首古典樂播完自動隨機切換、新增 60 個中文詞語庫與通關教學後再進入下一關），並記錄對應 Prompt 至 `PROMPTS.md`。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 視角可以更加overtop，然後現在有旗，可以把文字標籤拿走
  > 另外音樂播完要隨機切換
  > 在通關係，就教小朋友一個中文詞語才走下一關

### Commit 22 — 更俯瞰 Overtop 視角、移除車站文字標籤、古典樂播完隨機換曲與通關中文詞語小教室
- **階段說明**：於 `src/render/scene3D.js` 將預設鏡頭仰角提升至更俯瞰的 `68°–71°`（`1.18–1.24 rad`，上限 `1.50 rad`）並最佳化 `fitBoard()` 構圖；於 `src/render/board3D.js` 徹底移除所有車站浮動文字標牌，並放大與微傾 3D 格仔終點旗使其從高空俯瞰一目了然；於 `src/audio/soundEngine.js` 實作不重複洗牌袋機制，每首古典名曲播畢自動隨機切換下一首並透過 `onTrackChange` 同步選單；新增 `src/data/chineseWords.js` 收錄 60 個繁體中文詞語與成語（含香港粵拼、國語拼音、小朋友解釋與例句），重塑 `index.html`、`styles/main.css` 與 `src/main.js` 通關流程為「通關中文詞語小教室」（附 `🔊 朗讀` 語音與 `1.5 秒` 防誤觸閱讀條，確認學會後才進入下一關）；更新 `README.md` 與 `tests/core.test.js`（13/13 全部通過，並完成 `6×6`、`20×20` 五車俯瞰與通關詞語小教室 3D 瀏覽器實機驗證零錯誤）。
- **交付檔案**：`src/data/chineseWords.js`、`src/render/scene3D.js`、`src/render/board3D.js`、`src/audio/soundEngine.js`、`index.html`、`styles/main.css`、`src/main.js`、`README.md`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 視角可以更加overtop，然後現在有旗，可以把文字標籤拿走
  > 另外音樂播完要隨機切換
  > 在通關係，就教小朋友一個中文詞語才走下一關

### Commit 23 — V4.1 中英雙語「梅花間竹」通關學習小教室計劃書
- **階段說明**：遵循「先出計劃書再開工」規範，於 `PLAN.md` 規劃新增 60 個兒童英文單字庫（含 IPA 音標、詞性、中文解釋、英文例句及中譯）與中英「梅花間竹」交替教學及雙語朗讀方案，並記錄對應 Prompt 至 `PROMPTS.md`。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 好好，加埋學英文，梅花間竹

### Commit 24 — 新增 60 個兒童英文單字庫與中英「梅花間竹」通關雙語小教室
- **階段說明**：新增 `src/data/englishWords.js` 收錄 60 個兒童英文單字（含詞性、IPA 國際音標、繁體中文解釋、英文例句與中文翻譯）及 `pickAlternatingLesson()` 嚴格中英交替調度器；於 `index.html`、`styles/main.css` 與 `src/main.js` 實作暖金中文卡與湛藍英文卡的「梅花間竹」通關輪替、不區分大小寫例句單字高亮、自動切換粵語／英語語音朗讀，並於 `☰ 選單` 持久化顯示 `📖 中 X/60 · 🔤 英 Y/60` 學習進度；更新 `README.md` 與 `tests/core.test.js`（14/14 全部通過，並於瀏覽器連過兩關實機驗證「中文 → 英文」交替零錯誤）。
- **交付檔案**：`src/data/englishWords.js`、`index.html`、`styles/main.css`、`src/main.js`、`README.md`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 好好，加埋學英文，梅花間竹

### Commit 25 — V4.2 共用路軌混色渲染計劃書
- **階段說明**：遵循「先出計劃書再開工」規範，於 `PLAN.md` 規劃多條路線共用路軌與道岔時的鮮明光色混合演算法（`blendLineColors`）與 `Board3DRenderer` 材質快取方案，並記錄對應 Prompt 至 `PROMPTS.md`。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 如果兩條路一齊，應該要混合顏色，而唔係一隻顏色主導

### Commit 26 — 共用路軌與道岔信號燈鮮明混色渲染（多路線交匯不再單色主導）
- **階段說明**：於 `src/core/constants.js` 新增純函式 `blendLineColors()`，以峰值正規化 RGB 混色演算法讓多條路線共用同一路段時呈現鮮明複合光色（紅＋藍＝亮紫、紅＋綠＝金黃、藍＋綠＝亮青、三線以上＝明亮星白），單線維持車站原色；於 `src/core/solver.js` 新增 `activePairOwnerMap` 區分已貫通實際路線與未貫通連通範圍，確保專屬路段維持純色、僅真正共用重疊的路段與道岔燈（`src/render/board3D.js` 搭配 `blendedGlowCache` 快取）顯示混合色；更新 `README.md` 與 `tests/core.test.js`（15/15 通過並完成無快取 3D 瀏覽器 3 車實機截圖驗證零錯誤）。
- **交付檔案**：`src/core/constants.js`、`src/core/solver.js`、`src/render/board3D.js`、`README.md`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 如果兩條路一齊，應該要混合顏色，而唔係一隻顏色主導

### Commit 27 — V5 兒童互動驚喜大升級計劃書（禮物三星、玩具箱篤一篤、晝夜探照燈與穿山隧道）
- **階段說明**：遵循「先出計劃書再開工」規範，於 `PLAN.md` 規劃 V5 三大兒童吸引力升級（1. 順路執禮物三星挑戰、2. 3D 場景與火車篤一篤玩具箱互動動畫與音效、3. 日／黃昏／夜景探照燈模式及成對 3D 穿山隧道），並記錄對應 Prompt 至 `PROMPTS.md`。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 1, 2, 3 都可以做

### Commit 28 — 穿山隧道核心尋路與生成器、選配禮物三星評分核心引擎
- **階段說明**：於 `src/core/constants.js` 新增 `TILE_TYPE.TUNNEL`、`TIME_OF_DAY_OPTIONS`、`TUNNEL_PAIR_COLORS`、`resolveTimeOfDay()` 與 `computeLevelStars()`；於 `src/data/themes.js` 為六個國家加入專屬 `giftMeta` 特色禮盒設定；於 `src/core/tiles.js` 支援 `bonusGift` 與 `tunnelPairId`；於 `src/core/solver.js` 實作雙向成對穿山隧道 BFS 尋路、`activeTunnelOwnerMap` 光色追蹤、逐節車廂地下隱藏樣條（`tunnel_hidden`）與無壓力選配禮物尋路加分；於 `src/core/generator.js` 實作嚴格不朝北成對穿山隧道生成與 100% 可收集禮物放置；擴充 `tests/core.test.js`（17/17 全部通過，涵蓋 48 個 `6×6`–`20×20` 關卡）。
- **交付檔案**：`src/core/constants.js`、`src/data/themes.js`、`src/core/tiles.js`、`src/core/solver.js`、`src/core/generator.js`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 1, 2, 3 都可以做

### Commit 29 — 3D 晝夜點燈與探照燈光錐、穿山隧道、旋轉禮物盒及玩具箱互動動畫
- **階段說明**：於 `src/render/scene3D.js` 實作日間／黃昏／夜景三段燈光氛圍與緩緩旋轉夜空星群；於 `src/render/train3D.js` 新增每架車頭立體 3D 探照燈光錐＋地面暖光斑、夜景車廂亮窗、逐節車廂鑽入山洞隱藏／捐出動畫、起點列車輕跳閃燈互動（電力車嚴格零煙霧）以及禮物星光／玩具箱粒子爆發；於 `src/render/board3D.js` 實作成對 3D 岩石穿山隧道（附配對亮色拱框與路線同色／混色發光口）、路軌角落旋轉 3D 各國特色禮物盒、夜景建築亮窗（小屋、五重塔、艾菲爾鐵塔、維港高樓）及 `pokeTile()` 全場景玩具箱彈跳／搖晃／風車加速／旗幟狂揮互動動畫。
- **交付檔案**：`src/render/scene3D.js`、`src/render/train3D.js`、`src/render/board3D.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 1, 2, 3 都可以做

### Commit 30 — 玩具箱趣味音效、晝夜選單切換、三星禮物通關介面整合與 3D 瀏覽器實機驗收
- **階段說明**：於 `src/audio/soundEngine.js` 新增 8 款 Web Audio 互動音效（禮物加分音、山洞回音、綿羊叫、鐘樓鐘聲、渡輪船笛、風車呼呼聲、花瓣樹葉沙沙聲與玩具彈跳音）；於 `index.html`、`styles/main.css` 與 `src/main.js` 整合右上角 `🎁 X/Y` 即時禮盒計數、過關 `⭐⭐⭐` 三星評價與累計星數、`☰ 選單` 晝夜時段切換器（日間／黃昏／夜景／自動輪替）、全場景及起點／終點／隧道點擊與手掣互動、行車中即時執禮物爆星光與穿山隧道回音（並優化暖金探照燈通透度與地下列車免撞閉塞邏輯）；更新 `README.md` 與 `tests/core.test.js`（17/17 全部通過，並完成 3D 瀏覽器夜景探照燈＋穿山隧道＋禮物收集＋三星過關雙語小教室實機驗收零錯誤）。
- **交付檔案**：`src/audio/soundEngine.js`、`index.html`、`styles/main.css`、`src/main.js`、`src/render/train3D.js`、`README.md`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 1, 2, 3 都可以做

### Commit 31 — V5.1 真實連貫穿山隧道重構計劃書（去除傳送門感）
- **階段說明**：遵循「先出計劃書再開工」規範，針對原本分離式山洞過於類似傳送門（Portal）的問題，於 `PLAN.md` 規劃改為同行相連 3–4 格的一體式連綿 3D 穿山山脈隧道（西進東出／東進西出、真實物理隧道長度與古典石砌拱門），並記錄對應 Prompt 至 `PROMPTS.md`。
- **交付檔案**：`PLAN.md`、`PROMPTS.md`
- **對應 Prompt**：
  > 你果個隧道唔得喎, 似portal 多過隧道, 唔得

### Commit 32 — 重構為連貫 3–4 格一體式 3D 穿山山脈隧道、真實物理穿行距離與古典石砌拱門
- **階段說明**：於 `src/core/generator.js` 重寫 `buildTunnelRoute()` 與 `generateLevel()`，將每組隧道改為同行連續 3–4 格的東西直穿一體式山脈（西洞口 `DIR.WEST` ＋ 中間 1–2 格連貫 `tunnel_ridge` 山脊 ＋ 東洞口 `DIR.EAST`，全程零縫隙且嚴格不朝北）；於 `src/core/solver.js` 的 `buildTrainSpline()` 改用精準物理歐氏距離計算山腹穿行長度（3 格隧道恰為 `2.0` 格、4 格隧道恰為 `3.0` 格），消除瞬間傳送感；於 `src/render/board3D.js` 新增自然斜坡刻面山脈棱柱幾何 `createMountainRidgePrismGeometry()`、重繪 `_addTunnelPortal3D()` 古典石砌拱門（石柱、斜角護土擋牆、過樑拱頂石與小巧路線發光信號燈，移除所有科幻霓虹光環），並於 `_addScenery3D()` 新增無縫重疊 `tunnel_ridge` 山脈山脊、積雪峰脊與山坡松樹；同步於 `src/main.js` 支援點擊／互動山脈山脊觸發山洞回音與震動、更新 `README.md` 並於 `tests/core.test.js` 加入 48 關全量連貫山脈斷言與精準地下距離測試（17/17 通過，並完成 3D 瀏覽器實機視覺驗收零錯誤）。
- **交付檔案**：`src/core/generator.js`、`src/core/solver.js`、`src/render/board3D.js`、`src/main.js`、`README.md`、`tests/core.test.js`、`PROMPTS.md`
- **對應 Prompt**：
  > 你果個隧道唔得喎, 似portal 多過隧道, 唔得

