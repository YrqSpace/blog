#!/usr/bin/env node
// 推送后从 GitHub Actions 访问整站，触发 EdgeOne 回源并写入边缘缓存。
// 免费版 EdgeOne 没有官方「缓存预热」按钮，这份脚本相当于用真实请求代替。
// 注意：GitHub 托管 Runner 只会命中它所在区域的边缘节点，不能代替全国/全球多点预热。

const site = new URL(process.env.WARM_SITE_URL || "https://tink.kz.ci/");
const siteOrigin = site.origin;
const concurrency = Math.min(Math.max(Number(process.env.WARM_CONCURRENCY) || 6, 1), 12);
const timeoutMs = Math.max(Number(process.env.WARM_TIMEOUT_MS) || 20000, 3000);
const retries = Math.max(Number(process.env.WARM_RETRIES) || 2, 0);
const maxUrls = Math.max(Number(process.env.WARM_MAX_URLS) || 3000, 50);
const extraPaths = String(process.env.WARM_EXTRA_PATHS || "/atom.xml,/search.xml,/404.html")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);

const queue = [];
const queued = new Set();
const results = [];
let active = 0;
let finish;
const done = new Promise((resolve) => {
  finish = resolve;
});

function enqueue(rawUrl, base = site.href) {
  if (!rawUrl || queued.size >= maxUrls) return;
  let url;
  try {
    url = new URL(rawUrl, base);
  } catch {
    return;
  }
  if (!/^https?:$/.test(url.protocol) || url.origin !== siteOrigin) return;
  url.hash = "";
  const href = url.href;
  if (queued.has(href)) return;
  queued.add(href);
  queue.push(href);
  if (active < concurrency) pump();
}

function htmlRefs(html, baseUrl) {
  const tags = /<(script|link|img|source|video|audio|track|iframe|embed)\b([^>]*)>/gi;
  const attrs = /\b(src|href|poster|data-src|srcset|data-srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  return (collector) => {
    for (const tag of html.matchAll(tags)) {
      const rawAttrs = tag[2];
      const name = tag[1].toLowerCase();
      for (const attr of rawAttrs.matchAll(attrs)) {
        const attrName = attr[1].toLowerCase();
        if (attrName === "href" && name !== "link") continue;
        const value = (attr[2] ?? attr[3] ?? attr[4] ?? "").trim();
        if (!value) continue;
        if (attrName.includes("srcset")) {
          for (const candidate of value.split(",")) {
            const first = candidate.trim().split(/\s+/)[0];
            if (first) collector(first, baseUrl);
          }
        } else {
          collector(value, baseUrl);
        }
      }
    }
  };
}

function cssRefs(css, baseUrl) {
  return (collector) => {
    for (const match of css.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"\s]+))\s*\)/gi)) {
      const value = (match[1] ?? match[2] ?? match[3] ?? "").trim();
      if (value && !value.startsWith("data:")) collector(value, baseUrl);
    }
  };
}

function jsRefs(js, baseUrl) {
  return (collector) => {
    for (const match of js.matchAll(/(?:from\s*|import\s*\(\s*|import\s*)["']([^"']+\.js(?:\?[^"']*)?)["']/g)) {
      collector(match[1], baseUrl);
    }
  };
}

async function request(url) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": "TinkerLog-Cache-Warm/1.0 (+https://github.com/YrqSpace/blog)",
          Accept: "*/*",
        },
      });
      const type = String(response.headers.get("content-type") || "").toLowerCase();
      let body = "";
      if (/text|javascript|json|xml|svg/.test(type)) {
        body = await response.text();
      } else if (response.body) {
        await response.body.cancel().catch(() => {});
      }
      return { response, body };
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function processUrl(url) {
  try {
    const { response, body } = await request(url);
    const cache = response.headers.get("eo-cache-status") || "-";
    results.push({ url, status: response.status, cache, error: "" });
    if (!response.ok) return;
    if (new URL(url).pathname === "/sitemap.xml") {
      for (const match of body.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)) {
        enqueue(match[1].trim().replace(/&amp;/g, "&"));
      }
      return;
    }
    const type = String(response.headers.get("content-type") || "").toLowerCase();
    if (type.includes("text/html")) {
      htmlRefs(body, url)(enqueue);
    } else if (type.includes("text/css") || /\.css(?:$|\?)/i.test(url)) {
      cssRefs(body, url)(enqueue);
    } else if (type.includes("javascript") || /\.m?js(?:$|\?)/i.test(url)) {
      jsRefs(body, url)(enqueue);
    }
  } catch (error) {
    results.push({ url, status: 0, cache: "-", error: String(error?.message || error) });
  }
}

function pump() {
  while (active < concurrency && queue.length) {
    const url = queue.shift();
    active += 1;
    processUrl(url).finally(() => {
      active -= 1;
      if (active === 0 && queue.length === 0) finish();
      else pump();
    });
  }
  if (active === 0 && queue.length === 0) finish();
}

async function main() {
  console.log(`Warming ${siteOrigin} with concurrency=${concurrency}`);
  enqueue("/");
  enqueue("/sitemap.xml");
  for (const path of extraPaths) enqueue(path);
  pump();

  // /sitemap.xml 最先处理；从它拿到全部 HTML 页面后再逐个抓取并发现子资源。
  const started = Date.now();
  while (true) {
    const settled = await Promise.race([done.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 4000))]);
    if (settled) break;
    if (results.length > 0 && queued.size > 0 && Date.now() - started > 8 * 60 * 1000) {
      throw new Error("Warmup timeout guard");
    }
  }
  const ok = results.filter((item) => item.status >= 200 && item.status < 400).length;
  const failed = results.filter((item) => item.status === 0 || item.status >= 400);
  const cacheCounts = {};
  for (const item of results) cacheCounts[item.cache] = (cacheCounts[item.cache] || 0) + 1;
  console.log(`Warmed ${ok}/${results.length} URLs in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log(`EdgeOne status: ${JSON.stringify(cacheCounts)}`);
  if (failed.length) {
    console.log(`Non-2xx/3xx (${failed.length}):`);
    for (const item of failed.slice(0, 30)) console.log(`  ${item.status} ${item.url} ${item.error}`);
  }
  if (ok < results.length * 0.8) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
