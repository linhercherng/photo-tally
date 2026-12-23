# 逐粒點算實作計畫

目標是對每個可辨識物件給出可修改的標記，讓總數和分類小計都能從圖上核對。使用原生 JavaScript、Canvas、Node 測試與 Playwright，運行時不用連網。

## 1. 照片分析

- 在 tests/detect.test.js 建立空白圖、相接圓片、旋轉雙色膠囊及多類物件測試。先執行 node --test，確認缺少偵測功能。
- 在 src/detect.js 接收 RGBA 像素，偵測中心、尺度與類別，合併重複候選。用本機六張照片的獨立人工標記檢查配對距離，逐項排除誤判。
- 重跑 node --test，使用合成測試和本機資料驗證再提交。

## 2. 校正與統計

- 先在 tests/tally.test.js 驗證新增、刪除、分類與復原，包含無標記、跨圖加總與 CSV 特殊字元。
- 在 src/tally.js 實作，每個計數都由現存標記計算。執行 node --test，驗證後提交。

## 3. 離線介面

- 建立 tests/browser.cjs，驗證檔案匯入、切換、校正與下載。先確認頁面尚未提供這些操作。
- 實作 index.html、style.css 和 src/app.js。操作時使用圖片比例換算位置，匯出圖顯示編號與小計。
- 執行 node tests/browser.cjs，檢查桌面與窄螢幕、失敗提示與網路請求。提交介面與測試。

## 4. 交付

- 補上 README.md 的使用方法、偵測範圍與驗證條件。重跑自動測試並核對六張標記圖。
- 檢查 git diff --check 與 git ls-files，排除實拍照片、暫存檔及機密。推送新儲存庫並核對遠端 main。
