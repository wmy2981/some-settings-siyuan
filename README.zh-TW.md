[English](README.md) | [简体中文](README.zh-CN.md) | **繁體中文** | [日本語](README.ja.md) | [Türkçe](README.tr.md) | [Português](README.pt-BR.md)

# 一些設定

> 一批**可獨立啟停**的思源增強功能：每個設定項目都能單獨啟用或停用。

歡迎回饋問題、建議新功能，請[建立 Issue](https://github.com/wmy2981/some-settings-siyuan/issues/new/choose)。

## 功能清單

分類依功能作用到的思源原生功能劃分，與設定面板裡的頁籤一一對應。

### 人工智能

* DeepSeek 餘額顯示
* 智能體按 Enter 傳送
* 隱藏智能體新會話的推薦操作
* 智能體思考標題固定在頂部
* 智能體工具呼叫顯示細節
* 智能體思考翻譯

### 編輯器

* 程式碼區塊語言不記憶
* 連結與區塊引用需 Ctrl/⌘ + 點擊才跳轉
* 外部連結跳轉前確認
* 資源檔案選單顯示檔案大小與中繼資料
* 斜線命令新建檔案到 assets
* 用懸浮視窗取代錄音提示
* 標題圖示顯示層級
* 行內程式碼複製按鈕
* 隱藏選取文字工具列

### 文件樹

* 固定首次新增的文件圖示
* 書籤開啟筆記時跳到上次位置
* 文件樹已開啟筆記強調色
* 文件樹縮排寬度（可選懸停取消縮排）
* 文件樹標題呈現行內 Markdown
* 頁籤標題呈現行內 Markdown
* 自動收起閒置頁籤
* 大綱顯示層級
* 行動端文件樹標題字型大小還原至 3.8.9
* 日記直接建立
* 新建文件到固定位置

### 外觀

* Modal 遮罩模糊
* 離開應用程式遮罩始終模糊
* Ctrl + 滾輪調整編輯器字型大小
* 桌面端命令面板精簡
* 行動端懸浮 dock 欄高斯模糊
* 行動端欄體動畫最佳化
* 行動端加大候選浮層高度
* 行動端抽屜高度按內容自適應
* 行動端常駐顯示立即同步
* 行動端下拉選單使用思源原生樣式
* 行動端長按選單補上文字
* 行動端區塊標保持顯示
* 隱藏行動端離開應用程式按鈕

### 連線

* 斷線面板立即重新連線按鈕
* 斷線後自動重新連線

### 設定

* 離開應用程式前彈出確認視窗
* 阿里雲 OSS 儲存桶使用資料
* 程式碼片段編輯區突顯
* 桌面端 F12 開關開發人員工具
* 主控台日誌檢視器

### 市集

* 市集套件自訂圖示
* 依作者封鎖市集套件
* 隱藏市集已下載頁的捐贈按鈕
* 行動端外掛設定抽屜預設全螢幕

### 外掛本身

* 詳細日誌輸出
* 顯示不可用的設定
* 設定面板搜尋
* 桌面端設定面板版面（多頁籤 / 扁平化）
* 設定項摺疊（新功能預設摺疊狀態、已有功能一鍵全部摺疊 / 展開）
* 設定面板開啟方式（跟隨思源設定 / 獨立視窗 / 非獨立彈窗）
* 清除此外掛設定
* 關於此外掛
* 外掛設定匯入匯出

## 安裝

1. **思源市集** —— 開啟 **設定 → 市集**，找到「一些設定」直接安裝；後續更新也走這裡。
2. **發行版下載** —— 從 [Releases](https://github.com/wmy2981/some-settings-siyuan/releases) 下載
   `package.zip`，解壓縮到 `<工作空間>/data/plugins/some-settings-siyuan/`，讓 `plugin.json` 直接放在這個目錄下，
   然後重新啟動思源。
3. **自行編譯** —— 取得儲存庫後 `pnpm install`，再 `pnpm run build`（需要 Node 24 以上）；建置產物裡有
   `package.zip` 與扁平的 `dist/`，將 `package.zip` 解壓縮或把 `dist/` 內容複製到同一個目錄即可。

### 開啟設定面板

開啟 **設定 → 市集 → 已下載 → 一些設定 → 設定**，這是唯一的入口 —— 外掛不在頂欄、狀態列、
停靠欄註冊任何按鈕。面板預設跟隨思源自己的「在獨立視窗中開啟設定介面」：勾選就在獨立視窗中開啟，
未勾選仍是設定對話框；也可以在「外掛本身 → 設定面板開啟方式」裡固定成獨立視窗或非獨立彈窗，不再跟隨思源的開關。

## 進階用法

* 在自己的機器上覆蓋功能宣告與介面文案，參見[使用者層級宣告補丁：`.patch.yml`](docs/patch.zh-TW.md)。
* 在其他思源外掛中透過 API 開啟、關閉或接管此外掛的設定項（用於消除相容性衝突），參見[外部外掛控制 API](docs/api.zh-TW.md)。

## 市集趨勢圖表

![市集趨勢圖表](https://siyuan-bazaar-stats-graph.sr1.cc.cd/api/chart/wmy2981/some-settings-siyuan?metrics=downloads,rating,ratings&range=all&area=true&lang=zh)

## 開發

需要 Node.js 24 以上，複製倉庫後按需執行：

```bash
pnpm install --frozen-lockfile # 安裝依賴
pnpm run dev         # 監看原始碼，把 index.js / index.css / i18n 直接寫到倉庫根目錄
pnpm run build       # 校驗功能宣告後打包出 dist/ 與 package.zip
pnpm run check       # 只校驗功能宣告與全部語言檔
pnpm run typecheck   # TypeScript 型別檢查
pnpm run lint        # ESLint
pnpm run format      # dprint 格式化（format:check 只檢查不寫入）
pnpm test            # 單元測試（vitest）
```

## 授權條款

[AGPL-3.0-or-later](./LICENSE)

隨外掛分發的第三方內容與建置期工具見[第三方聲明](./THIRD_PARTY_NOTICES.md)。
