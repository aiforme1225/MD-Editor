<!--
  格式工具列「更多標題（Hn）」的圖示：Lucide 沒有這個圖示，照 Heading1～6 的畫法自己畫
  （左邊同樣的 H，右邊換成小寫 n），大小與線條粗細和其他按鈕一致。
-->
<script lang="ts">
  let { size = 24, strokeWidth = 2 }: { size?: number; strokeWidth?: number } = $props();
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={strokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <path d="M4 12h8" />
  <path d="M4 18V6" />
  <path d="M12 18V6" />
  <path d="M16 18v-6" />
  <path d="M16 14.5a2.5 2.5 0 0 1 5 0V18" />
</svg>
