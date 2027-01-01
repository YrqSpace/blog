# 新建文章：双击 bat，和旧版差不多

双击工作区根目录的 `new-post.bat`，会依次问：

1. **标题**
2. **标签**（逗号分隔，回车默认 `折腾`）

然后自动生成旧版那种纸感封面 → 推到图床 → 写 `content/posts/标题/index.md` 的 front matter → 用 VS Code 打开（没装就打开记事本）。写完跑 `上传.bat` 就行。

## 安装

```powershell
py -m pip install -r tools/requirements.txt
```

需要 Pillow；装了 `jieba` 标题会按中文词换行，没装则退回逐字换行。字体优先用系统的微软雅黑粗体/常规体，找不到时退回 Noto Sans SC（可用 `TINK_FONT` 指定）。

## 封面

默认 `--style paper`：和旧 `new-post.ps1` 几乎一样的米白纸底、左侧 16px 深竖条、`Tinker Log / 折腾记录`、深色粗体大标题、赭色强调线、底部标签和日期。仍然是 1200×675 JPG，88px 起自动缩字号、最多三行；区别是中文标题用 jieba 按词换行，不会把“反馈”“脚本”这种词从中间切开。

之前那版墨蓝底反色封面还保留着，加 `--style ink` 即可：

```powershell
py tools/new-post.py --title "标题" --style ink --dry-run --cover-out preview.jpg
```

`paper` 更像旧封面，在浅色主题里最自然；`ink` 在深色主题里更融。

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
