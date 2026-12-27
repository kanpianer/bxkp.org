// Actions for the bxkp.org website monitor.
//
// The monitor list comes straight from the site's own source file
// (public/data/sites.json in the kanpianer/bxkp.org GitHub repo), never from
// scraping bxkp.org pages. Each run re-fetches that file, probes every
// http(s) URL in it server-side, and stores a three-way verdict per URL:
// ok （正常）, warn （异常： 拦截/限流/服务器错误/跨域名跳转）, down （失效）.
// Users can override a URL's verdict via the card's 复核 control; overrides
// live in manual_reviews, keyed by target identity, and win over probe
// results in getStatus until the user picks a different verdict.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import * as schema from "./schema";

const SITES_JSON_URL =
  "https://raw.githubusercontent.com/kanpianer/bxkp.org/main/public/data/sites.json";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PROBE_TIMEOUT_MS = 12_000;
const STALE_RUN_MS = 15 * 60_000;

// ---------------------------------------------------------------------------
// Target extraction from sites.json
// ---------------------------------------------------------------------------

interface Target {
  section: string;
  name: string;
  kind: "main" | "backup";
  url: string;
  tags: string[];
  desc: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function strList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string");
}

function isHttpUrl(v: string): boolean {
  return v.startsWith("http://") || v.startsWith("https://");
}

/** Split a possibly comma-joined URL field into individual URLs. */
function splitUrls(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => isHttpUrl(s));
}

function extractTargets(data: unknown): Target[] {
  const targets: Target[] = [];
  const seen = new Set<string>();
  const push = (t: Target) => {
    const key = `${t.section}|${t.name}|${t.url}`;
    if (seen.has(key)) return;
    seen.add(key);
    targets.push(t);
  };
  if (!isRecord(data)) return targets;

  // Main site cards: main_url + backup_url (backup may be an email — skipped).
  if (Array.isArray(data.sites)) {
    for (const raw of data.sites) {
      if (!isRecord(raw)) continue;
      const name = str(raw.name);
      if (!name) continue;
      const tags = strList(raw.tags);
      const desc = str(raw.desc);
      const main = str(raw.main_url).trim();
      if (isHttpUrl(main)) {
        push({ section: "影视站点", name, kind: "main", url: main, tags, desc });
      }
      const backup = str(raw.backup_url).trim();
      if (isHttpUrl(backup)) {
        push({ section: "影视站点", name, kind: "backup", url: backup, tags, desc });
      }
    }
  }

  // Emby / Jellyfin servers from the popup section data.
  if (isRecord(data.emby)) {
    const groups: Array<[unknown, string]> = [
      [data.emby.publicServers, str(data.emby.publicLabel) || "公益服"],
      [data.emby.paidServers, str(data.emby.paidLabel) || "付费服"],
    ];
    for (const [list, label] of groups) {
      if (!Array.isArray(list)) continue;
      for (const raw of list) {
        if (!isRecord(raw)) continue;
        const name = str(raw.name);
        const url = str(raw.url).trim();
        if (name && isHttpUrl(url)) {
          push({ section: "Emby 服", name, kind: "main", url, tags: [label], desc: "" });
        }
      }
    }
  }

  // TVBox / OK / Nuvio resources, plus the section's app list when present
  // (the repo's OkSection type carries an optional `apps` list).
  if (isRecord(data.ok)) {
    if (Array.isArray(data.ok.resources)) {
      for (const raw of data.ok.resources) {
        if (!isRecord(raw)) continue;
        const name = str(raw.name);
        const url = str(raw.url).trim();
        if (name && isHttpUrl(url)) {
          push({ section: "TVBox · OK 影视", name, kind: "main", url, tags: [], desc: "" });
        }
      }
    }
    if (Array.isArray(data.ok.apps)) {
      for (const raw of data.ok.apps) {
        if (!isRecord(raw)) continue;
        const name = str(raw.name);
        const url = str(raw.url).trim();
        if (name && isHttpUrl(url)) {
          push({ section: "TVBox · OK 影视", name, kind: "main", url, tags: ["应用"], desc: "" });
        }
      }
    }
  }

  // 家宽导航 quick-nav mirrors (comma-joined in the source).
  if (isRecord(data.quickNav)) {
    const name = str(data.quickNav.text) || "家宽导航";
    splitUrls(str(data.quickNav.url)).forEach((url, i) => {
      push({
        section: "家宽导航",
        name,
        kind: i === 0 ? "main" : "backup",
        url,
        tags: [],
        desc: "",
      });
    });
  }

  // Footer: the site's own mirrors and related sites.
  if (isRecord(data.footer)) {
    if (Array.isArray(data.footer.backupSites)) {
      for (const raw of data.footer.backupSites) {
        if (!isRecord(raw)) continue;
        const name = str(raw.name);
        const url = str(raw.url).trim();
        if (name && isHttpUrl(url)) {
          push({ section: "本站与相关站", name, kind: "main", url, tags: ["本站镜像"], desc: "" });
        }
      }
    }
    if (Array.isArray(data.footer.relatedSites)) {
      for (const raw of data.footer.relatedSites) {
        if (!isRecord(raw)) continue;
        const name = str(raw.displayText) || str(raw.name);
        const url = str(raw.url).trim();
        if (name && isHttpUrl(url)) {
          push({ section: "本站与相关站", name, kind: "main", url, tags: ["相关站"], desc: "" });
        }
      }
    }
    // Footer promo links (an empty array in the current source file; parsed
    // so entries are monitored automatically once the repo fills them in).
    if (Array.isArray(data.footer.promoLinks)) {
      for (const raw of data.footer.promoLinks) {
        if (!isRecord(raw)) continue;
        const name = str(raw.title) || str(raw.name);
        const url = str(raw.url).trim();
        if (name && isHttpUrl(url)) {
          push({ section: "本站与相关站", name, kind: "main", url, tags: ["推广链接"], desc: str(raw.description) });
        }
      }
    }
    // The footer's GitHub repository link.
    const githubUrl = str(data.footer.githubUrl).trim();
    if (isHttpUrl(githubUrl)) {
      push({ section: "本站与相关站", name: "GitHub 仓库", kind: "main", url: githubUrl, tags: ["页脚"], desc: "" });
    }
  }

  // Popup videos (only enabled ones are live on the site).
  if (isRecord(data.popup) && Array.isArray(data.popup.videos)) {
    for (const raw of data.popup.videos) {
      if (!isRecord(raw)) continue;
      if (raw.enabled === false) continue;
      const name = str(raw.title);
      const url = str(raw.content).trim();
      if (name && isHttpUrl(url)) {
        push({ section: "弹窗视频", name, kind: "main", url, tags: [], desc: "" });
      }
    }
  }

  // Backup-records link hardcoded in the site's src/App.tsx: every site card
  // without its own backup_url links its 「备份网址」 button to this page, so
  // it is part of the site's live link surface even though it is not in
  // sites.json. Copied verbatim from src/App.tsx (verified 2026-11-19).
  push({
    section: "其他链接",
    name: "站点备份与提交记录",
    kind: "main",
    url: "https://md.picasoft.net/LMlgl6FTRW-bTx3GgT2txQ",
    tags: [],
    desc: "官网卡片「备份网址」按钮指向的备份与提交记录页",
  });

  return targets;
}

// ---------------------------------------------------------------------------
// Probing
// ---------------------------------------------------------------------------

const TWO_LEVEL_TLDS = new Set([
  "com.cn", "net.cn", "org.cn", "gov.cn", "co.uk", "org.uk", "com.tw",
  "com.hk", "co.jp", "com.au", "co.kr", "com.br", "co.in",
]);

function registrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const lastTwo = parts.slice(-2).join(".");
  if (TWO_LEVEL_TLDS.has(lastTwo)) return parts.slice(-3).join(".");
  return lastTwo;
}

interface ProbeOutcome {
  status: "ok" | "warn" | "down";
  httpCode: number | null;
  finalUrl: string | null;
  redirected: boolean;
  crossDomain: boolean;
  latencyMs: number;
  error: string | null;
  note: string | null;
}

async function probeOne(url: string): Promise<ProbeOutcome> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - started;
    const finalUrl = res.url || url;
    try {
      await res.body?.cancel();
    } catch {
      // Body already consumed or unreadable; the headers are what we need.
    }
    let crossDomain = false;
    let finalHost = "";
    try {
      const origHost = new URL(url).hostname;
      finalHost = new URL(finalUrl).hostname;
      crossDomain =
        registrableDomain(origHost) !== registrableDomain(finalHost);
    } catch {
      crossDomain = false;
    }
    const redirected = finalUrl !== url;
    const code = res.status;
    let status: ProbeOutcome["status"];
    let note: string | null = null;
    if (code >= 200 && code < 400) {
      if (crossDomain) {
        status = "warn";
        note = `已跳转到其他域名 ${finalHost}`;
      } else {
        status = "ok";
      }
    } else if (code === 404 || code === 410) {
      status = "down";
      note = `页面不存在（HTTP ${code}）`;
    } else if (code === 403) {
      status = "warn";
      note = "访问被拒绝（HTTP 403，可能有防护拦截）";
    } else if (code === 429) {
      status = "warn";
      note = "请求被限流（HTTP 429）";
    } else if (code >= 500) {
      status = "warn";
      note = `服务器错误（HTTP ${code}）`;
    } else {
      status = "warn";
      note = `HTTP ${code}`;
    }
    return {
      status,
      httpCode: code,
      finalUrl,
      redirected,
      crossDomain,
      latencyMs,
      error: null,
      note,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const raw = err instanceof Error ? err.message : String(err);
    const isTimeout =
      (err instanceof Error && err.name === "TimeoutError") ||
      /timeout|timed out|aborted/i.test(raw);
    let friendly: string;
    if (isTimeout) {
      friendly = `连接超时（${PROBE_TIMEOUT_MS / 1000} 秒无响应）`;
    } else if (/ECONNRESET|socket connection was closed/i.test(raw)) {
      friendly = "连接被对方重置";
    } else if (/ENOTFOUND|getaddrinfo|dns/i.test(raw)) {
      friendly = "域名解析失败";
    } else if (/ECONNREFUSED/i.test(raw)) {
      friendly = "连接被拒绝";
    } else if (/certificate|tls|ssl/i.test(raw)) {
      friendly = "TLS 证书或加密连接错误";
    } else if (/redirect/i.test(raw)) {
      friendly = "重定向次数过多";
    } else {
      friendly = raw.split(":")[0]?.slice(0, 120) || "连接失败";
    }
    return {
      status: "down",
      httpCode: null,
      finalUrl: null,
      redirected: false,
      crossDomain: false,
      latencyMs,
      error: friendly,
      note: null,
    };
  }
}

async function probeAll(
  targets: Target[],
  concurrency = 10,
): Promise<ProbeOutcome[]> {
  const outcomes: ProbeOutcome[] = new Array<ProbeOutcome>(targets.length);
  let next = 0;
  async function worker() {
    while (next < targets.length) {
      const idx = next;
      next += 1;
      const t = targets[idx];
      if (t) outcomes[idx] = await probeOne(t.url);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, targets.length) }, worker),
  );
  return outcomes;
}

// ---------------------------------------------------------------------------
// Run lifecycle helpers
// ---------------------------------------------------------------------------

type Db = ReturnType<Ctx["db"]>;

async function fetchSource(): Promise<{ updatedAt: string | null; targets: Target[] }> {
  const res = await fetch(SITES_JSON_URL, {
    headers: { "User-Agent": BROWSER_UA },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`源文件获取失败（HTTP ${res.status}）`);
  const data: unknown = await res.json();
  const updatedAt =
    isRecord(data) && typeof data.updatedAt === "string" ? data.updatedAt : null;
  return { updatedAt, targets: extractTargets(data) };
}

async function createRun(
  db: Db,
  sourceUpdatedAt: string | null,
  sourceError: string | null,
): Promise<number> {
  const inserted = await db
    .insert(schema.checkRuns)
    .values({ startedAt: new Date(), sourceUpdatedAt, sourceError })
    .returning({ id: schema.checkRuns.id });
  const row = inserted[0];
  if (!row) throw new Error("创建检测记录失败");
  return row.id;
}

async function storeResults(
  db: Db,
  runId: number,
  targets: Target[],
  outcomes: ProbeOutcome[],
) {
  if (targets.length === 0) return;
  await db.insert(schema.checkResults).values(
    targets.map((t, i) => {
      const o = outcomes[i];
      return {
        runId,
        section: t.section,
        name: t.name,
        kind: t.kind,
        url: t.url,
        status: o ? o.status : "down",
        httpCode: o ? o.httpCode : null,
        finalUrl: o ? o.finalUrl : null,
        redirected: o ? o.redirected : false,
        crossDomain: o ? o.crossDomain : false,
        latencyMs: o ? o.latencyMs : null,
        error: o ? o.error : "未取得检测结果",
        note: o ? o.note : null,
        tags: JSON.stringify(t.tags),
        desc: t.desc || null,
      };
    }),
  );
}

async function finishRun(db: Db, runId: number) {
  const rows = await db
    .select({ status: schema.checkResults.status })
    .from(schema.checkResults)
    .where(eq(schema.checkResults.runId, runId));
  const counts = { ok: 0, warn: 0, down: 0 };
  for (const r of rows) counts[r.status] += 1;
  await db
    .update(schema.checkRuns)
    .set({
      finishedAt: new Date(),
      total: rows.length,
      okCount: counts.ok,
      warnCount: counts.warn,
      downCount: counts.down,
    })
    .where(eq(schema.checkRuns.id, runId));
  return { total: rows.length, ...counts };
}

/** A fresh unfinished run means a check is already in flight. */
async function freshRunningRunId(db: Db): Promise<number | null> {
  const rows = await db
    .select()
    .from(schema.checkRuns)
    .orderBy(desc(schema.checkRuns.id))
    .limit(1);
  const latest = rows[0];
  if (!latest || latest.finishedAt) return null;
  if (Date.now() - latest.startedAt.getTime() > STALE_RUN_MS) return null;
  return latest.id;
}

/** Full check in one call: fetch source, probe everything, store, finish. */
async function executeFullCheck(
  ctx: Ctx,
): Promise<{ runId: number; alreadyRunning: boolean; total: number; ok: number; warn: number; down: number }> {
  const db = ctx.db<typeof schema>();
  const runningId = await freshRunningRunId(db);
  if (runningId !== null) {
    return { runId: runningId, alreadyRunning: true, total: 0, ok: 0, warn: 0, down: 0 };
  }
  let updatedAt: string | null = null;
  let targets: Target[] = [];
  let sourceError: string | null = null;
  try {
    const src = await fetchSource();
    updatedAt = src.updatedAt;
    targets = src.targets;
    if (targets.length === 0) sourceError = "源文件中没有解析到可检测的网址";
  } catch (err) {
    sourceError = err instanceof Error ? err.message : String(err);
  }
  const runId = await createRun(db, updatedAt, sourceError);
  if (targets.length > 0) {
    const outcomes = await probeAll(targets);
    await storeResults(db, runId, targets, outcomes);
  }
  const summary = await finishRun(db, runId);
  ctx.invalidateQueries();
  return {
    runId,
    alreadyRunning: false,
    total: summary.total,
    ok: summary.ok,
    warn: summary.warn,
    down: summary.down,
  };
}

// ---------------------------------------------------------------------------
// Shared response shapes
// ---------------------------------------------------------------------------

const statusEnum = z.enum(["ok", "warn", "down"]);

const resultItem = z.object({
  id: z.number(),
  section: z.string(),
  name: z.string(),
  kind: z.enum(["main", "backup"]),
  url: z.string(),
  // Effective status: the user's manual review verdict when one exists,
  // otherwise the probe verdict (kept separately as autoStatus).
  status: statusEnum,
  autoStatus: statusEnum,
  reviewed: z.boolean(),
  httpCode: z.number().nullable(),
  finalUrl: z.string().nullable(),
  redirected: z.boolean(),
  crossDomain: z.boolean(),
  latencyMs: z.number().nullable(),
  error: z.string().nullable(),
  note: z.string().nullable(),
  tags: z.array(z.string()),
  desc: z.string(),
});

const runSummary = z.object({
  id: z.number(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  sourceUpdatedAt: z.string().nullable(),
  sourceError: z.string().nullable(),
  total: z.number(),
  okCount: z.number(),
  warnCount: z.number(),
  downCount: z.number(),
});

const targetItem = z.object({
  section: z.string(),
  name: z.string(),
  kind: z.enum(["main", "backup"]),
  url: z.string(),
  tags: z.array(z.string()),
  desc: z.string(),
});

type RunRow = typeof schema.checkRuns.$inferSelect;
type ResultRow = typeof schema.checkResults.$inferSelect;

function toRunSummary(r: RunRow): z.infer<typeof runSummary> {
  return {
    id: r.id,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
    sourceUpdatedAt: r.sourceUpdatedAt,
    sourceError: r.sourceError,
    total: r.total,
    okCount: r.okCount,
    warnCount: r.warnCount,
    downCount: r.downCount,
  };
}

type ReviewStatus = "ok" | "warn" | "down";

function toResultItem(
  r: ResultRow,
  reviewStatus?: ReviewStatus,
): z.infer<typeof resultItem> {
  let tags: string[] = [];
  if (r.tags) {
    try {
      const parsed: unknown = JSON.parse(r.tags);
      if (Array.isArray(parsed)) {
        tags = parsed.filter((x): x is string => typeof x === "string");
      }
    } catch {
      tags = [];
    }
  }
  return {
    id: r.id,
    section: r.section,
    name: r.name,
    kind: r.kind,
    url: r.url,
    status: reviewStatus ?? r.status,
    autoStatus: r.status,
    reviewed: reviewStatus !== undefined,
    httpCode: r.httpCode,
    finalUrl: r.finalUrl,
    redirected: r.redirected,
    crossDomain: r.crossDomain,
    latencyMs: r.latencyMs,
    error: r.error,
    note: r.note,
    tags,
    desc: r.desc ?? "",
  };
}

function resultKey(r: {
  section: string;
  name: string;
  kind: "main" | "backup";
  url: string;
}): string {
  return `${r.section}|${r.name}|${r.kind}|${r.url}`;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

const fullCheckResponse = z.object({
  runId: z.number(),
  alreadyRunning: z.boolean(),
  total: z.number(),
  ok: z.number(),
  warn: z.number(),
  down: z.number(),
});

export const Actions = {
  getStatus: defineAction({
    description:
      "Returns the latest monitoring run with all per-URL results, the changes versus the previous run, recent run history, and whether a check is currently running.",
    request: z.object({}),
    response: z.object({
      running: z.boolean(),
      latestRun: runSummary.nullable(),
      results: z.array(resultItem),
      changes: z.array(
        z.object({
          section: z.string(),
          name: z.string(),
          kind: z.enum(["main", "backup"]),
          url: z.string(),
          fromStatus: statusEnum,
          toStatus: statusEnum,
        }),
      ),
      history: z.array(runSummary),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const runningId = await freshRunningRunId(db);
      const finished = await db
        .select()
        .from(schema.checkRuns)
        .where(isNotNull(schema.checkRuns.finishedAt))
        .orderBy(desc(schema.checkRuns.id))
        .limit(12);
      const latest = finished[0];
      if (!latest) {
        return {
          running: runningId !== null,
          latestRun: null,
          results: [],
          changes: [],
          history: [],
        };
      }
      const rows = await db
        .select()
        .from(schema.checkResults)
        .where(eq(schema.checkResults.runId, latest.id))
        .orderBy(asc(schema.checkResults.id));
      const reviewRows = await db.select().from(schema.manualReviews);
      const reviewByKey = new Map(
        reviewRows.map((r) => [resultKey(r), r.status]),
      );
      const changeList: Array<{
        section: string;
        name: string;
        kind: "main" | "backup";
        url: string;
        fromStatus: "ok" | "warn" | "down";
        toStatus: "ok" | "warn" | "down";
      }> = [];
      const previous = finished[1];
      if (previous) {
        const prevRows = await db
          .select()
          .from(schema.checkResults)
          .where(eq(schema.checkResults.runId, previous.id));
        const prevByKey = new Map(prevRows.map((r) => [resultKey(r), r.status]));
        for (const r of rows) {
          const before = prevByKey.get(resultKey(r));
          if (before && before !== r.status) {
            changeList.push({
              section: r.section,
              name: r.name,
              kind: r.kind,
              url: r.url,
              fromStatus: before,
              toStatus: r.status,
            });
          }
        }
      }
      return {
        running: runningId !== null,
        latestRun: toRunSummary(latest),
        results: rows.map((r) => toResultItem(r, reviewByKey.get(resultKey(r)))),
        changes: changeList,
        history: finished.map(toRunSummary),
      };
    },
  }),

  runCheck: defineAction({
    description:
      "Runs a full availability check now: re-reads sites.json from the bxkp.org GitHub repo, probes every URL in it, and stores the results as a new run.",
    request: z.object({}),
    response: fullCheckResponse,
    async handler(ctx): Promise<z.infer<typeof fullCheckResponse>> {
      return executeFullCheck(ctx);
    },
  }),

  startCheck: defineAction({
    description:
      "Starts a browser-driven check: creates a run and returns the target URL list parsed from sites.json for the client to probe in batches via probeBatch and finishCheck.",
    request: z.object({}),
    response: z.object({
      runId: z.number(),
      alreadyRunning: z.boolean(),
      sourceUpdatedAt: z.string().nullable(),
      sourceError: z.string().nullable(),
      targets: z.array(targetItem),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const runningId = await freshRunningRunId(db);
      if (runningId !== null) {
        return {
          runId: runningId,
          alreadyRunning: true,
          sourceUpdatedAt: null,
          sourceError: null,
          targets: [],
        };
      }
      let updatedAt: string | null = null;
      let targets: Target[] = [];
      let sourceError: string | null = null;
      try {
        const src = await fetchSource();
        updatedAt = src.updatedAt;
        targets = src.targets;
        if (targets.length === 0) sourceError = "源文件中没有解析到可检测的网址";
      } catch (err) {
        sourceError = err instanceof Error ? err.message : String(err);
      }
      const runId = await createRun(db, updatedAt, sourceError);
      if (targets.length === 0) {
        await finishRun(db, runId);
        ctx.invalidateQueries();
      }
      return {
        runId,
        alreadyRunning: false,
        sourceUpdatedAt: updatedAt,
        sourceError,
        targets,
      };
    },
  }),

  probeBatch: defineAction({
    description:
      "Probes one batch of target URLs for an in-progress run started by startCheck and stores their results.",
    request: z.object({
      runId: z.number().int().positive(),
      items: z.array(targetItem).min(1).max(20),
    }),
    response: z.object({ probed: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const targets: Target[] = args.items;
      const outcomes = await probeAll(targets, 10);
      await storeResults(db, args.runId, targets, outcomes);
      return { probed: targets.length };
    },
  }),

  finishCheck: defineAction({
    description:
      "Finalizes a browser-driven check run: totals the stored results and marks the run finished.",
    request: z.object({ runId: z.number().int().positive() }),
    response: z.object({
      total: z.number(),
      ok: z.number(),
      warn: z.number(),
      down: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const summary = await finishRun(db, args.runId);
      ctx.invalidateQueries();
      return summary;
    },
  }),

  setReview: defineAction({
    description:
      "Records the user's manual review verdict （正常/异常/失效） for one monitored URL; the verdict overrides probe results in getStatus until changed.",
    request: z.object({
      section: z.string().min(1).max(200),
      name: z.string().min(1).max(500),
      kind: z.enum(["main", "backup"]),
      url: z.string().min(1).max(2000),
      status: statusEnum,
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const found = (
        await db
          .select()
          .from(schema.manualReviews)
          .where(
            and(
              eq(schema.manualReviews.section, args.section),
              eq(schema.manualReviews.name, args.name),
              eq(schema.manualReviews.kind, args.kind),
              eq(schema.manualReviews.url, args.url),
            ),
          )
          .limit(1)
      )[0];
      if (found) {
        await db
          .update(schema.manualReviews)
          .set({ status: args.status, updatedAt: new Date() })
          .where(eq(schema.manualReviews.id, found.id));
      } else {
        await db.insert(schema.manualReviews).values({
          section: args.section,
          name: args.name,
          kind: args.kind,
          url: args.url,
          status: args.status,
          updatedAt: new Date(),
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
