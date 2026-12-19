// ==UserScript==
// @name         YouTube 净化：隐藏中文推荐视频
// @name:en      YouTube Cleaner: Hide Chinese Recommendations
// @namespace    http://tampermonkey.net/
// @version      1.4
// @description  隐藏标题或频道名含中文的 YouTube 推荐视频（首页、订阅、侧边栏相关推荐、Shorts），可选自动点击"不感兴趣"
// @description:en Hide YouTube recommendations whose title or channel name contains Chinese (home, subscriptions, related sidebar, Shorts). Optional auto "Not interested" click.
// @license      MIT
// @updateURL    https://greasyfork.tpz.works.dev/youtube_hide_chinese.user.js
// @downloadURL  https://greasyfork.tpz.works.dev/youtube_hide_chinese.user.js
// @match        https://www.youtube.com/*
// @grant        none
// @noframes
// @run-at       document-end
// ==/UserScript==

(function () {
  "use strict";

  // ========== 配置 ==========
  const CONFIG = {
    // 自动为命中的视频点击"不感兴趣"（会把反馈发给 YouTube，影响推荐算法，且页面会短暂弹出菜单）。
    // 关闭时仅在前端隐藏，不向 YouTube 发送任何反馈。
    AUTO_NOT_INTERESTED: false,

    // 是否同样处理搜索结果（默认关闭，否则没法用中文搜索）
    HIDE_SEARCH_RESULTS: false,

    // 是否显示左下角计数徽标
    SHOW_BADGE: true,

    // 额外关键词（命中同样隐藏），如 ['抖音', 'B站']
    EXTRA_KEYWORDS: [],

    // 调试模式：在控制台输出匹配过程，排查用
    DEBUG: true,
  };

  // 中文汉字检测（CJK 统一表意文字 + 扩展A + 兼容表意文字）
  const CJK_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

  // 推荐视频条目的容器选择器
  const ITEM_SELECTOR = [
    "ytd-rich-item-renderer",        // 首页 / 订阅页 / 频道页网格（含 Shorts 网格）
    "ytd-compact-video-renderer",    // 播放页侧边栏相关推荐
    "ytd-compact-playlist-renderer", // 侧边栏播放列表推荐
    "ytd-reel-item-renderer",        // Shorts 列表项
    "ytd-grid-video-renderer",       // 旧版网格
    "ytd-video-renderer",            // 搜索结果
    "yt-lockup-view-model",          // 新版 lockup 布局（搜索/频道页 A/B 测试）
  ].join(",");

  // 条目内标题 / 频道名的选择器
  const TEXT_SELECTOR = [
    "#video-title",
    "ytd-channel-name",
    "#channel-name",
    "#byline",
    ".yt-lockup-metadata-view-model__title",
    ".yt-lockup-metadata-view-model__metadata",
    ".shortsLockupViewModelHostMetadataTitle",
  ].join(",");

  let hiddenCount = 0;
  let lastScanTotal = -1;
  const processed = new WeakSet();

  // ---------- 计数徽标 ----------
  let badge = null;
  function updateBadge() {
    if (!CONFIG.SHOW_BADGE || hiddenCount === 0) return;
    if (!badge) {
      badge = document.createElement("div");
      badge.id = "ytcn-badge";
      badge.style.cssText =
        "position:fixed;left:12px;bottom:12px;z-index:99999;background:rgba(0,0,0,.7);" +
        "color:#fff;padding:4px 10px;border-radius:12px;font:12px/1.6 sans-serif;" +
        "pointer-events:none;opacity:.8;";
      document.body.appendChild(badge);
    }
    badge.textContent = `已隐藏 ${hiddenCount} 条中文推荐`;
  }

  // ---------- 判定 ----------
  // 提取条目文本：优先取标题/频道名节点，取不到就退回整卡文本（兼容 YouTube 新旧 DOM）
  function getItemText(el) {
    let text = "";
    el.querySelectorAll(TEXT_SELECTOR).forEach((n) => {
      text += " " + n.textContent;
    });
    if (!text.trim()) text = el.textContent || "";
    return text;
  }

  function shouldHide(el) {
    const text = getItemText(el);
    // 文本为空说明还没渲染完，返回 null 让调用方跳过但不标记为已处理
    if (!text.trim()) return null;
    if (CJK_RE.test(text)) {
      if (CONFIG.DEBUG) console.log("[YT中文过滤] 命中:", text.trim().slice(0, 80));
      return true;
    }
    if (CONFIG.EXTRA_KEYWORDS.some((k) => text.includes(k))) {
      if (CONFIG.DEBUG) console.log("[YT中文过滤] 关键词命中:", text.trim().slice(0, 80));
      return true;
    }
    return false;
  }

  function isHiddenByUs(el) {
    return el.closest('[data-ytcn-hidden="1"]') != null;
  }

  // ---------- 自动点击"不感兴趣"（随机延迟，模拟人工，避免触发风控） ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (min, max) => min + Math.random() * (max - min);
  const nidQueue = [];
  let nidRunning = false;

  function enqueueNotInterested(el) {
    nidQueue.push(el);
    if (!nidRunning) pumpNotInterested();
  }

  async function pumpNotInterested() {
    nidRunning = true;
    while (nidQueue.length) {
      const el = nidQueue.shift();
      if (!el.isConnected || isHiddenByUs(el)) continue;
      try {
        await clickNotInterested(el);
      } catch (e) {
        /* 忽略 */
      }
      await sleep(rand(2500, 6000)); // 每条间隔 2.5~6 秒随机，模拟人工操作节奏
    }
    nidRunning = false;
  }

  async function clickNotInterested(el) {
    const menuBtn = el.querySelector(
      'ytd-menu-renderer yt-icon-button#button, #dismissable-button yt-icon-button'
    );
    if (!menuBtn) return;

    menuBtn.click();
    await sleep(rand(700, 1500)); // 打开菜单后停留一会儿再点击

    // 在弹出的菜单里找"不感兴趣 / 不再推荐 / Not interested"
    const popup = document.querySelector("ytd-popup-container");
    if (popup) {
      const items = popup.querySelectorAll(
        "ytd-menu-service-item-renderer, yt-contextual-menu-action-renderer, tp-yt-paper-item"
      );
      for (const item of items) {
        if (/不感兴趣|不再推荐|Not\s*interested|Don.t recommend/i.test(item.textContent || "")) {
          item.click();
          await sleep(rand(400, 900));
          dismissPopup();
          return;
        }
      }
    }
    dismissPopup(); // 没找到就关闭弹窗
  }

  function dismissPopup() {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, bubbles: true })
    );
  }

  // ---------- 主处理 ----------
  function processAll() {
    let scanned = 0;
    document.querySelectorAll(ITEM_SELECTOR).forEach((el) => {
      if (processed.has(el) || isHiddenByUs(el)) return;

      // 搜索结果按配置决定
      if (!CONFIG.HIDE_SEARCH_RESULTS && el.tagName === "YTD-VIDEO-RENDERER") return;

      const verdict = shouldHide(el);
      // verdict === null 表示文本还没渲染出来，不标记，等下次 DOM 变化再检查
      if (verdict === null) return;
      processed.add(el);
      scanned++;

      if (verdict) {
        el.style.display = "none";
        el.setAttribute("data-ytcn-hidden", "1");
        hiddenCount++;
        updateBadge();
        if (CONFIG.AUTO_NOT_INTERESTED) enqueueNotInterested(el);
      }
    });
    if (CONFIG.DEBUG && scanned > 0) {
      console.log(`[YT中文过滤] 本轮扫描 ${scanned} 条，累计隐藏 ${hiddenCount} 条`);
    }
    if (CONFIG.DEBUG) {
      const total = document.querySelectorAll(ITEM_SELECTOR).length;
      if (total !== lastScanTotal) {
        console.log(
          `[YT中文过滤] 页面匹配到 ${total} 个推荐条目` +
            (total === 0 ? " —— 0 说明选择器没命中当前 DOM，请把这条日志反馈回来" : "")
        );
        lastScanTotal = total;
      }
    }
  }

  // ---------- 监听 DOM 变化（YouTube 是 SPA，内容动态加载） ----------
  let timer = null;
  const observer = new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      processAll();
    }, 200);
  });

  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("yt-navigate-finish", processAll);
  processAll();

  // 无条件输出启动日志，用于确认脚本是否在运行
  console.log(
    `[YT中文过滤] v1.4 已启动（刷新后看到这条 = 脚本在运行；DEBUG 默认开启，稳定后可改为 false）`
  );
})();
