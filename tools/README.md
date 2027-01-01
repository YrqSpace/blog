# 新建文章：YAML + 封面 + 图床

`new-post.py` 用来起一篇新文章：生成 Hugo 的 YAML front matter，顺手画一张 1200×675 的封面、推到图床，再把线上地址写回 `cover`。

## 安装

```powershell
py -m pip install -r tools/requirements.txt
```

需要 Pillow；装了 `jieba` 标题会按中文词换行，没装则退回逐字换行。字体默认用系统的 `NotoSansSC-VF.ttf`，其他路径可以用环境变量 `TINK_FONT` 指定。

## 用法

在 `blog/` 目录下：

```powershell
# 生成草稿：content/posts/标题/index.md
py tools/new-post.py --title "把博客封面换成脚本生成" --slug script-cover --tags "Hugo,封面,折腾" --description "一句话摘要"

# 只看看封面，不上传、不写文章
py tools/new-post.py --title "标题" --dry-run --cover-out preview.jpg

# 写完直接发布
py tools/new-post.py --title "写完的文章" --slug done --publish
```

默认是 `draft: true`。生成后只有 front matter，正文留空。`--date` 支持 `2027-01-01` 或 `2027-01-01 08:30`，不写用当前时间。

## 封面

墨蓝底、米白标题、暖橙点缀，左上偏冷、右下偏暖。它延续了旧封面的米白/墨蓝/暖橙配色，但反过来了：浅色页面上是一张稳稳的深色卡片，深色页面上也不会变成刺眼的亮块。标题自动选字号（字多就缩小，中文尽量按词换行），右下是日期，左下是第一个标签。

## 图床

默认优先用工作区旁边的本地克隆 `../hugo-pic-bed`（也可以设 `TINK_IMAGE_DIR`）：把封面放进去、提交，再 `git push` 到 `main`，沿用本机 SSH 认证。远端没有本地克隆时会临时浅克隆一份。

路径沿用现有规则：`YYYY/MM/YYYY-MM-DD-HHmm-cover.jpg`，网址是 `https://image.tinkerlog.dpdns.org/` 加这个路径。设了 `GITHUB_TOKEN`（或 `GH_TOKEN`）则改走 GitHub Contents API，适合没有 SSH 的环境；`--api git` / `--api token` 可强制选择。

上传后会先通过 GitHub API 核对文件大小，再等 45 秒后用带随机 query 的地址访问公开域名，避免把 CDN 的 404 留给正式链接。等不了可以 `--verify-delay 0` 或 `--no-verify`；校验失败时图片已在仓库、文章不会写入，防止把坏链接写进 `cover`。

可覆盖的配置：`TINK_IMAGE_REPO`、`TINK_IMAGE_BRANCH`、`TINK_IMAGE_BASE_URL`、`TINK_IMAGE_DIR`、`--verify-delay`、`--verify-timeout`。
