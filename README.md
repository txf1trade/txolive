# 台指多空偵測（即時版）

## 在自己的電腦跑
1. 安裝 Node.js 20 以上。
2. 雙擊 `start.bat`，瀏覽器會開 http://localhost:8787 。

## 放上 Vercel
1. 建一個新的 GitHub repo，把這個資料夾的所有檔案放在最上層。
2. Vercel 選 Add New > Project，匯入該 repo，Framework Preset 選 Other，直接 Deploy。
3. 先開 `你的網址/api/quote`，看到 `"ok":true` 就是有抓到行情；若是 `"ok":false`，`error` 會寫原因。

## 資料來源
- 台指期、加權指數：期交所行情資訊網（非官方公開文件的接口，格式可能變動）
- 加權指數備援：Yahoo（可能延遲，畫面會標示）

## 調整計分
`index.html` 裡的 `R`：漲跌門檻、價差門檻、判斷分數、箱型根數、轉折幅度。
