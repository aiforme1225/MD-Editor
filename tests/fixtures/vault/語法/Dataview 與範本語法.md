# Dataview 與範本語法

這些內容一律原文保留、不執行（鐵則 S-9、F-PLUG-4、F-PLUG-5）。

```dataview
TABLE rating FROM #讀書 SORT rating DESC
```

```dataviewjs
dv.list(dv.pages("#讀書").file.name)
```

狀態:: 進行中
行內查詢：`= this.狀態`

Templater：<% tp.date.now("YYYY-MM-DD") %>

<!-- HTML 註解 -->
<mark>內嵌 HTML</mark><br>
