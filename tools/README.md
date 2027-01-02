# 新建文章：双击 bat，封面用墨蓝版

双击工作区根目录的 `new-post.bat`，会依次问：

1. **标题**
2. **标签**（逗号分隔，回车默认 `折腾`）

然后自动生成封面 → 推到图床 → 写 `content/posts/标题/index.md` 的 front matter → 用 VS Code 打开（没装就打开记事本）。写完跑 `上传.bat` 就行。

## 安装

```powershell
py -m pip install -r tools/requirements.txt
```

需要 Pillow；装了 `jieba` 标题会按中文词换行，没装则退回逐字换行。

## 封面

默认 `--style ink`：第一次生成的那版，墨蓝底、米白大字、暖橙细线，右侧低透明度年轮，左上偏冷、右下偏暖。浅色页面上是一张稳重的深色卡片，深色页面上也不会像亮色纸封面那样跳出来，所以深浅色都更和谐。1200×675 JPG，标题自动缩字号并按中文词换行。

旧 `new-post.ps1` 的米白纸感封面没删，想怀旧可以加 `--style paper`：

```powershell
py tools/new-post.py --title "标题" --style paper --dry-run --cover-out preview.jpg
```

## 命令行用法

在 `blog/` 目录下：

```powershell
# 直接生成草稿
py tools/new-post.py --title "文章标题" --slug my-post --tags "Hugo,折腾" --description "一句话摘要"

# 加 --publish 直接写成 draft: false；同名文章加 --force 才覆盖
py tools/new-post.py --title "写完的文章" --slug done --publish

# 只看看封面，不上传、不写文章
py tools/new-post.py --title "标题" --dry-run --cover-out preview.jpg
```

不写 `--title` 也可以直接交互输入；`--date` 支持 `2027-01-01` 或 `2027-01-01 08:30`。生成后只有 front matter，正文留空。默认是 `draft: true`，文件夹名等于标题，`slug` 自动从标题的英文部分取，取不到就用日期。

## 图床

默认优先用工作区旁边的本地克隆 `../hugo-pic-bed`（也可以设 `TINK_IMAGE_DIR`）：把封面放进去、提交，再 `git push` 到 `main`，沿用本机 SSH 认证。远端没有本地克隆时会临时浅克隆一份。

路径沿用现有规则：`YYYY/MM/YYYY-MM-DD-HHmm-cover.jpg`，网址是 `https://image.tinkerlog.dpdns.org/` 加这个路径。设了 `GITHUB_TOKEN`（或 `GH_TOKEN`）则改走 GitHub Contents API，适合没有 SSH 的环境；`--api git` / `--api token` 可强制选择。

上传后会先通过 GitHub API 核对文件大小，再等 45 秒后用带随机 query 的地址访问公开域名，避免把 CDN 的 404 留给正式链接。等不了可以 `--verify-delay 0` 或 `--no-verify`；校验失败时图片已在仓库、文章不会写入，防止把坏链接写进 `cover`。

可覆盖的配置：`TINK_IMAGE_REPO`、`TINK_IMAGE_BRANCH`、`TINK_IMAGE_BASE_URL`、`TINK_IMAGE_DIR`、`--verify-delay`、`--verify-timeout`。

## FontAwesome 子集

站点不再加载 FontAwesome 全量 CSS 和字体，`hugo.yaml` 里的 `cdn.fontawesome` 指向本地 `static/fonts/fontawesome/fontawesome-subset.css`。这份 CSS 和 `*-subset.woff2` 由 `tools/subset-fontawesome.py` 生成：扫描当前模板、文章和脚本实际用到的 `fa-*` 图标，只保留对应规则、核心样式和实际用到的修饰类（目前有 `fa-spin`），再裁出 solid / brands / regular 字体。

以后文章或模板里用了新图标，在 `blog/` 目录下重跑：

```powershell
py -m pip install -r tools/requirements.txt
py tools/subset-fontawesome.py
```

然后把 `hugo.yaml` 中 `cdn.fontawesome` 的 `?v=` 版本号改一下，避免浏览器继续用旧 CSS。脚本遇到不认识的 `fa-*` 类会直接报错，不会悄悄漏图标；生成结果和 `LICENSE.txt` 一起提交。首次运行需要联网下载 FontAwesome Free 7.3.0 的原始 CSS 和字体，缓存在 `tools/.previews/fa-subset/`（本地忽略）。

## 前端脚本打包

页头小脚本由主题的 `_partials/custom-bundles.html` 在 Hugo 构建时合并并指纹化：`static/js/` 下的 `topbar.min.js`、`topbar-init.js`、`welcome.js`、`cookie-notice.js` 合成 `site-core`；`fish.js`、`holiday-eggs.js`、`tink-ad-prank.js` 合成 `site-effects`，页面加载后空闲/首次交互时才拉取。`tink-auth` 前端源码在 `assets/js/site-auth/`（`tink-auth.js` 从 `tink-auth/public/assets/` 同步，`entry.js` 是入口），由 `js.Build` 合成一个 module。更新对应脚本后按正常构建流程提交即可，不需要手动改版本号。
