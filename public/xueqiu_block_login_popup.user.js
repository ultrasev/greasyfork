// ==UserScript==
// @name         雪球免登录弹窗屏蔽
// @name:zh-CN   雪球免登录弹窗屏蔽
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Block xueqiu.com auto login popups and comment login prompts when not logged in
// @description:zh-CN 未登录浏览雪球时，屏蔽自动弹出的登录框、评论底部登录提示与模糊遮罩，并阻止太极强制跳转登录
// @match        https://xueqiu.com/*
// @match        https://*.xueqiu.com/*
// @run-at       document-start
// @grant        none
// @updateURL    https://greasyfork.tpz.works.dev/xueqiu_block_login_popup.user.js
// @downloadURL  https://greasyfork.tpz.works.dev/xueqiu_block_login_popup.user.js
// @license      MIT
// ==/UserScript==

(function () {
  "use strict";

  // vue-common 中的自动弹窗链路：
  // 1. mpaas 配置接口下发 autoPopLimit/autoPopExpires + taichi 规则 → 弹登录框甚至跳转登录页
  // 2. window.SNOWMAN_ANTI_CRAWL 标记匿名 → openLoginOnEnter/requireLogin 弹登录框、评论截断 8 条并加模糊遮罩
  // 3. lscache 计数器 snb-web-has-auto-pop 控制弹窗频率
  const MPAAS_RE = /^https?:\/\/open\.xueqiu\.com\/mpaas\//;

  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__xqBlocked = MPAAS_RE.test(String(url));
    return origOpen.apply(this, arguments);
  };
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    if (this.__xqBlocked) {
      this.abort();
      return;
    }
    return origSend.apply(this, arguments);
  };

  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (input) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      if (MPAAS_RE.test(url)) {
        return Promise.reject(new TypeError("blocked: " + url));
      }
      return origFetch.apply(this, arguments);
    };
  }

  try {
    Object.defineProperty(window, "SNOWMAN_ANTI_CRAWL", {
      configurable: true,
      enumerable: true,
      get: function () {
        return {};
      },
      set: function () {},
    });
  } catch (e) {}

  try {
    localStorage.setItem("lscache-snb-web-has-auto-pop", "9999");
    localStorage.removeItem("lscache-snb-web-has-auto-pop-cacheexpiration");
    localStorage.removeItem("taichi_rules");
  } catch (e) {}
})();
