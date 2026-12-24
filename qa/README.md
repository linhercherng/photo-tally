# 混合藥錠實拍驗證

輸入照片皆由相機一次拍攝，保留原場景、背景、反光、局部遮擋和陰影。沒有拼貼、重新排列、去背或疊加藥粒。這份測試獨立於專案原有的圖形單元測試。

## 影像與標註

| 來源 | 本機檔名 | 張數 | 基準顆數 |
| --- | --- | ---: | ---: |
| [VAIPE Minimal](https://www.kaggle.com/datasets/anhduy091100/vaipe-minimal-dataset) 的 pills 目錄，見 [VAIPE 研究計畫](https://smarthealth.vinuni.edu.vn/resources/) | 清單中以 VAIPE_PI 開頭的檔案 | 16 | 65 |
| [白底混合錠與膠囊](https://www.pexels.com/photo/assorted-medication-pills-on-white-background-30644268/) | 30644268.jpg | 1 | 29 |
| [黃色背景與透明亮面物件](https://www.pexels.com/photo/medication-pills-and-capsules-isolated-on-yellow-background-3683102/) | 3683102.jpg | 1 | 26 |
| [強光和陰影](https://www.pexels.com/photo/close-up-shot-of-medication-pills-7904425/) | 7904425.jpg | 1 | 14 |
| [Various pills.JPG](https://commons.wikimedia.org/wiki/File:Various_pills.JPG) | w0.jpg | 1 | 10 |

保留原始檔案在本機。專案只提供來源連結、標註與測試程式。圖片未納入 Git 或 Pages。VAIPE 使用原有標註框的中心和短邊半徑，另外四張按可見部分逐顆註記。部分截斷而能定位的物件仍計入。外觀類別由人工依照片標註，沒有使用藥名或處方資訊。

[評分清單](real-photos.json) 每個條目依序是中心 x、中心 y、容許半徑、錠囊類別、色系。前三項皆除以原圖長邊。T 為錠狀、C 為膠囊狀、S 為照片上難以確定的透明或軟膠狀物。S 仍評位置與顏色。色系以同組成色判定，不分左右或深淺。灰白、粉紅、黃綠等相近色仍可能有人工判讀差異。

## 重跑

準備 Node.js、專案的 Playwright 及 Chromium。將上述原始檔依清單檔名放在同一資料夾後執行下列指令。

```sh
node qa/real-photos.cjs /path/to/photos
```

腳本在本機以 Chromium 開啟首頁，禁止 HTTP 請求，使用網頁本身的 `Photos.read`。原圖直接解碼，另外兩份分別由原圖等比例縮放長邊至 480 與 320 像素，透過 Canvas 以 JPEG 品質參數 0.45 與 0.35 各編碼一次。網頁內原有的像素上限仍適用。三種尺寸使用同一批照片，重跑結果可能隨瀏覽器版本和圖像解碼器略有不同。

以最大一對一配對計分，每顆最多抵一個標記。未配對的基準顆粒是漏標，多出的標記落在已配對的容許範圍內是重複，其餘為其他誤標。偏離中心太多的標記可能同時造成漏標和其他誤標。顏色與錠囊分開評，同一個配對可能兩項都錯。這份驗證沒有逐項判定多邊形邊數、尺寸等級或藥品身分。
