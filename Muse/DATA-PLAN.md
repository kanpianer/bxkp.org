# Data Plan

## Context provenance
- `分类名称修改：可打开 改为 正常，不能打开 改为 失效` (verbatim user request, 2026-11-19; display labels only — internal status codes ok/warn/down unchanged)
- `去仓库查找目前空着的其他区域的链接，并将其添加到监控列表中` (verbatim user request, 2026-11-19; repo audit found footer.githubUrl unmonitored, footer.promoLinks and ok.apps as parsed-but-currently-empty areas, and one link hardcoded in src/App.tsx — all now extracted)
- `在卡片右上角添加一个 复核 按钮，点击复核按钮下拉弹出三个确认选项：正常、异常、失效，网址根据不同选项移动到对应分类` (verbatim user request, 2026-11-19; manual review overrides stored in manual_reviews, keyed by section|name|kind|url, win over probe verdicts until changed)
- `网址的监控直接监控原代码里面的网址，不用在官网上面去扒了` (verbatim user request; the monitor list comes from the repo source file, not from scraping bxkp.org pages)
- `https://github.com/kanpianer/bxkp.org/blob/main/public/data/sites.json` (user-supplied source URL; raw form used for fetching: https://raw.githubusercontent.com/kanpianer/bxkp.org/main/public/data/sites.json)
- `直接生成一个方便直观的简洁的和官网UI风格保持一致的监控监测网站，监测的结果全部体现在网站上面` (verbatim user request; UI mirrors bxkp.org's own paper/ink/cinnabar style, all results shown on the page)
- Prior biweekly checks (memory, 2026-11-17 round) used the three-way verdict 可打开 / 异常 / 不能打开 plus final-redirect-domain reporting; the artifact adopts the same three statuses and records the final URL after redirects.

## Tested sources
### GitHub raw sites.json (kanpianer/bxkp.org)
**Used by**: `runCheck` action (fetch + parse), which seeds/refreshes the monitor list
**Test command**: `curl -sL 'https://raw.githubusercontent.com/kanpianer/bxkp.org/main/public/data/sites.json'`
**Sample output**: JSON with `updatedAt: 2026-11-14` and keys sites(43 entries, each name/main_url/backup_url/tags/desc/isHidden), emby(publicServers 3 + paidServers 3), ok(resources 6), footer(backupSites 2, relatedSites 3, quickNav with 3 comma-separated URLs), popup(3 enabled videos), quickNav, faqs, cardLayout. Total 90 URL slots; 2 are email addresses (Cinegram backup `cinegramofficial@proton.me`, 小云搜索 backup `cs@yunso.net`) and are excluded from probing; footer.quickNav duplicates top-level quickNav and is deduped → ~88 probeable URLs.
**Processing**: split comma-joined URL fields, keep only http(s) entries, tag each with section （影视站点/Emby服/TVBox·OK/本站与相关站/弹窗视频/家宽导航/其他链接）, name, and kind （主链接/备用链接）.
**Coverage audit (2026-11-19)**: walked every string in sites.json for http(s) URLs and diffed against the extractor. Previously missed areas now extracted: `footer.githubUrl` (https://github.com/kanpianer/bxkp.org, shown as the footer's Github link), `footer.promoLinks` (empty array in the current file — parsed so future entries are monitored automatically), and `ok.apps` (optional in the repo's OkSection type, absent from the current file — likewise parsed). FAQs contain no URLs. One live link exists only in code: src/App.tsx hardcodes https://md.picasoft.net/LMlgl6FTRW-bTx3GgT2txQ as the 「备份网址」 target for cards without a backup_url (copied verbatim from https://raw.githubusercontent.com/kanpianer/bxkp.org/main/src/App.tsx, verified 2026-11-19); it is added as a constant target in section 其他链接. public/dtms.html is the site's admin backend （掌柜后台）, not a public link area — excluded.

### Live reachability probing (server-side fetch)
**Used by**: `runCheck` action
**Test command**: `curl -s -o /dev/null -w '%{http_code} %{time_total} final=%{url_effective}' -L -A '<browser UA>' <url>` against ppnix.com, ddys.app, qmp4.com, jiakuan.link, bxkp.org, github.com/qist/tvbox
**Sample output**: ppnix 200, ddys 200, qmp4.com connection failure (000) — consistent with the known-bad 七味 main link — jiakuan.link 200, bxkp.org 200, github 200.
**Processing**: server fetch with browser User-Agent, follow redirects, ~12s timeout, concurrency ~8. Verdict: 正常 = final 2xx/3xx; 异常 = HTTP 403/429/5xx or redirect landing on a different registrable domain; 失效 = DNS/connect failure, timeout, or 404/410. Store http code, final URL, latency ms, error text per URL per run. A user's 复核 verdict (manual_reviews) overrides the probe verdict in getStatus responses and is reported alongside the raw probe verdict as autoStatus.

### bxkp.org official UI style (repo index.html)
**Used by**: client design tokens only
**Test command**: `curl -sL 'https://raw.githubusercontent.com/kanpianer/bxkp.org/main/index.html'` and grep of its Tailwind config
**Sample output**: paper 100 `#f2eee2` background with SVG noise `paper-texture`, ink 900 `#0a0a0a` / 800 `#1f1f1f`, cinnabar `#9e2a2b` (hover `#b93a3a`, light `#e6b0aa`), font `'LXGW WenKai TC', serif, system-ui` loaded from Google Fonts, white/50 rounded-2xl section cards with 1px rgba(0,0,0,0.08) borders.
**Processing**: replicate palette, texture, font, and card language in the artifact's Tailwind theme; no text or branding copied beyond style.

## Long-term data behavior
- **Refresh policy**: `runCheck` re-fetches sites.json from GitHub raw on every run, so new/removed cards in the repo are picked up automatically; manual “立即检测” button plus a daily scheduled run keep results live. First run is seeded by post-submit action.
- **Growth**: each run appends one check_runs row and ~88 check_results rows; history view compares latest run against the previous one (newly down / recovered / changed). No pruning needed at this volume.
- **Ordering**: results grouped by section in repo order; within the page, problem entries （不能打开 → 异常） surface first under the default “只看问题” emphasis, full list keeps repo order.
- **Time semantics**: run timestamps stored as instants, rendered viewer-local (Asia/Shanghai user); sites.json `updatedAt` shown as the source-file date.

## Rejected approaches
- **Tried**: scraping bxkp.org rendered pages for card links
  **Why rejected**: user explicitly directed monitoring the source file instead; the main domain is also intermittently Cloudflare-blocked (2026-11-17 round), while the GitHub raw file is stable.
- **Tried**: treating any non-200 as simply down
  **Why rejected**: prior manual rounds distinguish 异常 (403/Cloudflare/5xx/odd redirects) from 不能打开； collapsing them would lose the signal the user already relies on.

Imagery: not needed — this is a status dashboard in the official site's typographic style; no photos or illustrations serve the monitoring workflow.
