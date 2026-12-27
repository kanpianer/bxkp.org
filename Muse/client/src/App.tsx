import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";

type StatusData = ApiResponse<typeof api, "getStatus">;
type ResultItem = StatusData["results"][number];
type CheckStatus = ResultItem["status"];

const STATUS_META: Record<
  CheckStatus,
  { label: string; color: string }
> = {
  ok: { label: "正常", color: "var(--ok)" },
  warn: { label: "异常", color: "var(--warn)" },
  down: { label: "失效", color: "var(--down)" },
};

const SOURCE_URL =
  "https://github.com/kanpianer/bxkp.org/blob/main/public/data/sites.json";

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function fmtFullTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function fmtLatency(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

interface SiteGroup {
  name: string;
  tags: string[];
  desc: string;
  links: ResultItem[];
}

interface SectionGroup {
  section: string;
  sites: SiteGroup[];
}

function groupResults(results: ResultItem[]): SectionGroup[] {
  const sections: SectionGroup[] = [];
  const sectionMap = new Map<string, SectionGroup>();
  const siteMaps = new Map<string, Map<string, SiteGroup>>();
  for (const r of results) {
    let sec = sectionMap.get(r.section);
    if (!sec) {
      sec = { section: r.section, sites: [] };
      sectionMap.set(r.section, sec);
      siteMaps.set(r.section, new Map());
      sections.push(sec);
    }
    const siteMap = siteMaps.get(r.section);
    if (!siteMap) continue;
    let site = siteMap.get(r.name);
    if (!site) {
      site = { name: r.name, tags: r.tags, desc: r.desc, links: [] };
      siteMap.set(r.name, site);
      sec.sites.push(site);
    }
    if (site.tags.length === 0 && r.tags.length > 0) site.tags = r.tags;
    if (!site.desc && r.desc) site.desc = r.desc;
    site.links.push(r);
  }
  return sections;
}

function StatusDot({ status, className = "" }: { status: CheckStatus; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: STATUS_META[status].color }}
    />
  );
}

function LinkRow({ item }: { item: ResultItem }) {
  const meta = STATUS_META[item.status];
  return (
    <li
      className="flex gap-2.5 border-t py-2.5 first:border-t-0 first:pt-1 last:pb-0"
      style={{ borderColor: "var(--border)" }}
    >
      <StatusDot status={item.status} className="mt-[7px]" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-xs font-bold" style={{ color: meta.color }}>
            {item.kind === "main" ? "主链接" : "备用链接"} · {meta.label}
          </span>
          {item.reviewed && (
            <span
              className="rounded-full px-1.5 py-px text-[11px] font-bold"
              style={{ color: "var(--accent)", backgroundColor: "var(--surface-alt)" }}
            >
              已复核
            </span>
          )}
          {item.httpCode !== null && (
            <span className="font-mono text-xs text-[var(--dim)]">
              HTTP {item.httpCode}
            </span>
          )}
          {item.latencyMs !== null && (
            <span className="font-mono text-xs text-[var(--dim)]">
              {fmtLatency(item.latencyMs)}
            </span>
          )}
          {item.crossDomain && (
            <span
              className="rounded-full px-1.5 py-px text-[11px] font-bold"
              style={{ color: "var(--warn)", backgroundColor: "var(--surface-alt)" }}
            >
              已换域名
            </span>
          )}
        </div>
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          className="block truncate font-mono text-[13px] leading-5 underline decoration-dotted underline-offset-4"
        >
          {item.url}
        </a>
        {item.redirected && item.finalUrl && (
          <p className="truncate font-mono text-xs leading-5 text-[var(--dim)]">
            → {item.finalUrl}
          </p>
        )}
        {item.reviewed && item.autoStatus !== item.status && (
          <p className="text-xs leading-5 text-[var(--dim)]">
            自动检测为「{STATUS_META[item.autoStatus].label}」，已按人工复核归入「
            {meta.label}」
          </p>
        )}
        {item.note && (
          <p className="text-xs leading-5" style={{ color: meta.color }}>
            {item.note}
          </p>
        )}
        {item.error && (
          <p className="text-xs leading-5" style={{ color: "var(--down)" }}>
            {item.error}
          </p>
        )}
      </div>
    </li>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ["status"],
    queryFn: () => api.getStatus({}),
    refetchInterval: (query) => (query.state.data?.running ? 5000 : false),
  });

  const [statusFilter, setStatusFilter] = useState<"all" | CheckStatus>("all");
  const [sectionFilter, setSectionFilter] = useState<string>("all");
  const [queryText, setQueryText] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const checking = progress !== null;
  const [reviewMenuKey, setReviewMenuKey] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  async function handleReview(item: ResultItem, status: CheckStatus) {
    setReviewBusy(true);
    setReviewError(null);
    try {
      await api.setReview({
        section: item.section,
        name: item.name,
        kind: item.kind,
        url: item.url,
        status,
      });
      setReviewMenuKey(null);
      await queryClient.invalidateQueries({ queryKey: ["status"] });
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : "复核保存失败，请再试一次。",
      );
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleRunCheck() {
    setCheckError(null);
    try {
      const start = await api.startCheck({});
      if (start.alreadyRunning) {
        setCheckError("已有一轮检测正在进行，稍等片刻刷新即可看到结果。");
        return;
      }
      if (start.sourceError) {
        setCheckError(`源文件读取失败：${start.sourceError}`);
        await queryClient.invalidateQueries({ queryKey: ["status"] });
        return;
      }
      const targets = start.targets;
      setProgress({ done: 0, total: targets.length });
      const batchSize = 10;
      for (let i = 0; i < targets.length; i += batchSize) {
        const slice = targets.slice(i, i + batchSize);
        await api.probeBatch({ runId: start.runId, items: slice });
        setProgress({
          done: Math.min(i + batchSize, targets.length),
          total: targets.length,
        });
      }
      await api.finishCheck({ runId: start.runId });
      await queryClient.invalidateQueries({ queryKey: ["status"] });
    } catch (err) {
      setCheckError(
        err instanceof Error ? err.message : "检测未能完成，请再试一次。",
      );
    } finally {
      setProgress(null);
    }
  }

  const data = status.data;
  const results = useMemo(() => data?.results ?? [], [data]);
  const counts = useMemo(() => {
    const c = { ok: 0, warn: 0, down: 0 };
    for (const r of results) c[r.status] += 1;
    return c;
  }, [results]);
  const sections = useMemo(
    () => [...new Set(results.map((r) => r.section))],
    [results],
  );
  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return results.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (sectionFilter !== "all" && r.section !== sectionFilter) return false;
      if (
        q &&
        !r.name.toLowerCase().includes(q) &&
        !r.url.toLowerCase().includes(q) &&
        !(r.finalUrl ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [results, statusFilter, sectionFilter, queryText]);
  const grouped = useMemo(() => groupResults(filtered), [filtered]);

  const run = data?.latestRun ?? null;
  const total = run?.total ?? results.length;
  const pct = (n: number) => (total > 0 ? `${(n / total) * 100}%` : "0%");

  const filterChips: Array<{ key: "all" | CheckStatus; label: string; count: number }> = [
    { key: "all", label: "全部", count: results.length },
    { key: "down", label: "失效", count: counts.down },
    { key: "warn", label: "异常", count: counts.warn },
    { key: "ok", label: "正常", count: counts.ok },
  ];

  return (
    <div className="min-h-screen">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-10 pt-safe-offset-8 sm:pt-safe-offset-12">
        {/* 汇总 */}
        <section
          className="rounded-2xl border p-5"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-wide">
                不想看片 · 站点监测
              </h1>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {run
                  ? `最近检测：${fmtFullTime(run.finishedAt ?? run.startedAt)}`
                  : "尚无检测结果"}
                {run?.sourceUpdatedAt
                  ? ` · 源文件更新于 ${run.sourceUpdatedAt}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunCheck}
              disabled={checking || data?.running === true}
              className="rounded-full px-5 py-2 font-bold text-[var(--on-accent)] transition-opacity disabled:opacity-50"
              style={{ backgroundColor: "var(--accent)" }}
            >
              {checking
                ? `检测中 ${progress.done}/${progress.total}`
                : data?.running
                  ? "检测进行中…"
                  : "立即检测"}
            </button>
          </div>

          {checking && (
            <div
              className="mt-4 h-2 overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--surface-alt)" }}
              role="progressbar"
              aria-valuenow={progress.done}
              aria-valuemax={progress.total}
              aria-label="检测进度"
            >
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: pct(progress.done),
                  backgroundColor: "var(--accent)",
                }}
              />
            </div>
          )}
          {checkError && (
            <p className="mt-3 text-sm" style={{ color: "var(--down)" }} role="alert">
              {checkError}
            </p>
          )}
          {reviewError && (
            <p className="mt-3 text-sm" style={{ color: "var(--down)" }} role="alert">
              复核保存失败：{reviewError}
            </p>
          )}
          {run?.sourceError && (
            <p className="mt-3 text-sm" style={{ color: "var(--down)" }} role="alert">
              本轮源文件读取失败：{run.sourceError}
            </p>
          )}

          {run && total > 0 && (
            <>
              <div className="mt-5 grid grid-cols-4 gap-2 text-center">
                <div>
                  <div className="font-mono text-3xl font-bold">{total}</div>
                  <div className="mt-0.5 text-xs text-[var(--dim)]">监测网址</div>
                </div>
                <div>
                  <div
                    className="font-mono text-3xl font-bold"
                    style={{ color: "var(--ok)" }}
                  >
                    {counts.ok}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--dim)]">正常</div>
                </div>
                <div>
                  <div
                    className="font-mono text-3xl font-bold"
                    style={{ color: "var(--warn)" }}
                  >
                    {counts.warn}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--dim)]">异常</div>
                </div>
                <div>
                  <div
                    className="font-mono text-3xl font-bold"
                    style={{ color: "var(--down)" }}
                  >
                    {counts.down}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--dim)]">失效</div>
                </div>
              </div>
              <div
                className="mt-4 flex h-2.5 overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--surface-alt)" }}
                aria-hidden
              >
                <div style={{ width: pct(counts.ok), backgroundColor: "var(--ok)" }} />
                <div style={{ width: pct(counts.warn), backgroundColor: "var(--warn)" }} />
                <div style={{ width: pct(counts.down), backgroundColor: "var(--down)" }} />
              </div>
            </>
          )}
        </section>

        {status.isPending && (
          <p className="py-12 text-center text-[var(--dim)]">正在读取监测结果…</p>
        )}
        {status.error && (
          <div className="py-12 text-center">
            <p className="text-[var(--down)]">监测结果读取失败。</p>
            <button
              type="button"
              onClick={() => status.refetch()}
              className="mt-3 rounded-full border px-5 py-2 font-bold"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
            >
              重新加载
            </button>
          </div>
        )}
        {data && !run && !status.isPending && (
          <div
            className="mt-4 rounded-2xl border p-6 text-center"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
          >
            <p className="text-[var(--dim)]">
              还没有检测结果，点「立即检测」跑第一轮。
            </p>
          </div>
        )}

        {/* 较上次变化 */}
        {data && data.history.length >= 2 && (
          <section className="mt-4">
            <h2
              className="text-lg font-bold tracking-wide"
              style={{ color: "var(--accent)" }}
            >
              较上次变化
            </h2>
            {data.changes.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--dim)]">
                与上次检测相比，各网址状态无变化。
              </p>
            ) : (
              <ul
                className="mt-2 divide-y rounded-2xl border"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                }}
              >
                {data.changes.map((c) => (
                  <li
                    key={`${c.section}|${c.name}|${c.kind}|${c.url}`}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 text-sm"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <span className="font-bold">{c.name}</span>
                    <span className="text-xs text-[var(--dim)]">
                      {c.kind === "main" ? "主链接" : "备用链接"}
                    </span>
                    <span className="ml-auto flex items-center gap-1.5 text-xs font-bold">
                      <span style={{ color: STATUS_META[c.fromStatus].color }}>
                        {STATUS_META[c.fromStatus].label}
                      </span>
                      <span aria-hidden>→</span>
                      <span style={{ color: STATUS_META[c.toStatus].color }}>
                        {STATUS_META[c.toStatus].label}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* 筛选与搜索 */}
        {data && run && (
          <section className="mt-5">
            <div className="flex flex-wrap items-center gap-2">
              {filterChips.map((chip) => {
                const active = statusFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(chip.key)}
                    className="rounded-full border px-3.5 py-1.5 text-sm font-bold"
                    style={{
                      borderColor: active ? "var(--accent)" : "var(--border)",
                      backgroundColor: active ? "var(--accent)" : "var(--surface)",
                      color: active ? "var(--on-accent)" : "var(--text)",
                    }}
                  >
                    {chip.label} {chip.count}
                  </button>
                );
              })}
              <input
                type="search"
                aria-label="搜索站点名称或网址"
                placeholder="搜索站点或网址…"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                className="min-w-40 flex-1 rounded-full border px-4 py-1.5 text-sm outline-none"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                }}
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {["all", ...sections].map((s) => {
                const active = sectionFilter === s;
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSectionFilter(s)}
                    className="rounded-full px-3 py-1 text-[13px]"
                    style={{
                      backgroundColor: active
                        ? "var(--surface-alt)"
                        : "transparent",
                      color: active ? "var(--accent)" : "var(--dim)",
                      fontWeight: active ? 700 : 400,
                    }}
                  >
                    {s === "all" ? "全部分区" : s}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 结果列表 */}
        {data && run && filtered.length === 0 && (
          <p className="py-10 text-center text-[var(--dim)]">
            当前筛选下没有网址。
          </p>
        )}
        {grouped.map((sec) => (
          <section key={sec.section} className="mt-6">
            <h2
              className="text-lg font-bold tracking-wide"
              style={{ color: "var(--accent)" }}
            >
              {sec.section}
              <span className="ml-2 text-sm font-normal text-[var(--dim)]">
                {sec.sites.reduce((n, s) => n + s.links.length, 0)} 个网址
              </span>
            </h2>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {sec.sites.map((site) => {
                const menuKey = `${sec.section}|${site.name}`;
                const menuOpen = reviewMenuKey === menuKey;
                return (
                <article
                  key={site.name}
                  className="relative min-w-0 rounded-2xl border p-4"
                  style={{
                    borderColor: "var(--border)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <div className="flex items-start gap-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-1">
                      <h3 className="font-bold">{site.name}</h3>
                      {site.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded-full px-1.5 py-px text-[11px]"
                          style={{
                            backgroundColor: "var(--surface-alt)",
                            color: "var(--dim)",
                          }}
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      aria-haspopup="true"
                      aria-expanded={menuOpen}
                      aria-label={`复核 ${site.name} 的分类`}
                      onClick={() => setReviewMenuKey(menuOpen ? null : menuKey)}
                      className="shrink-0 rounded-full border px-3 py-1 text-xs font-bold"
                      style={{
                        borderColor: menuOpen ? "var(--accent)" : "var(--border)",
                        color: "var(--accent)",
                        backgroundColor: "var(--surface)",
                      }}
                    >
                      复核
                    </button>
                  </div>
                  {menuOpen && (
                    <>
                      <button
                        type="button"
                        aria-label="关闭复核菜单"
                        className="fixed inset-0 z-10 cursor-default"
                        onClick={() => setReviewMenuKey(null)}
                      />
                      <div
                        className="absolute right-3 top-12 z-20 w-60 max-w-[calc(100%-1.5rem)] rounded-xl border p-2 shadow-lg"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--surface)",
                        }}
                      >
                        {site.links.map((item) => (
                          <div
                            key={item.id}
                            className="border-t py-2 first:border-t-0 first:pt-0 last:pb-0"
                            style={{ borderColor: "var(--border)" }}
                          >
                            <p className="px-1 text-xs font-bold text-[var(--dim)]">
                              {item.kind === "main" ? "主链接" : "备用链接"} · 当前：
                              {STATUS_META[item.status].label}
                              {item.reviewed ? "（已复核）" : ""}
                            </p>
                            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                              {(["ok", "warn", "down"] as CheckStatus[]).map(
                                (s) => {
                                  const current = item.status === s;
                                  return (
                                    <button
                                      key={s}
                                      type="button"
                                      disabled={reviewBusy}
                                      aria-pressed={current}
                                      onClick={() => handleReview(item, s)}
                                      className="flex items-center justify-center gap-1.5 rounded-full border px-2 py-1.5 text-[13px] font-bold disabled:opacity-50"
                                      style={{
                                        borderColor: current
                                          ? STATUS_META[s].color
                                          : "var(--border)",
                                        color: STATUS_META[s].color,
                                        backgroundColor: current
                                          ? "var(--surface-alt)"
                                          : "var(--surface)",
                                      }}
                                    >
                                      <StatusDot status={s} />
                                      {STATUS_META[s].label}
                                    </button>
                                  );
                                },
                              )}
                            </div>
                          </div>
                        ))}
                        <p className="px-1 pb-0.5 pt-2 text-[11px] leading-4 text-[var(--dim)]">
                          复核结果优先于自动检测，并保留到后续轮次。
                        </p>
                      </div>
                    </>
                  )}
                  {site.desc && (
                    <p className="mt-0.5 text-[13px] leading-5 text-[var(--dim)]">
                      {site.desc}
                    </p>
                  )}
                  <ul className="mt-1.5">
                    {site.links.map((item) => (
                      <LinkRow key={item.id} item={item} />
                    ))}
                  </ul>
                </article>
                );
              })}
            </div>
          </section>
        ))}

        {/* 历史记录 */}
        {data && data.history.length > 1 && (
          <section className="mt-8">
            <h2
              className="text-lg font-bold tracking-wide"
              style={{ color: "var(--accent)" }}
            >
              历史检测
            </h2>
            <ul
              className="mt-2 divide-y rounded-2xl border"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
              }}
            >
              {data.history.slice(0, 8).map((h) => (
                <li
                  key={h.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm"
                  style={{ borderColor: "var(--border)" }}
                >
                  <span>{fmtTime(h.finishedAt ?? h.startedAt)}</span>
                  <span className="ml-auto flex items-center gap-3 font-mono text-xs">
                    <span style={{ color: "var(--ok)" }}>正常 {h.okCount}</span>
                    <span style={{ color: "var(--warn)" }}>异常 {h.warnCount}</span>
                    <span style={{ color: "var(--down)" }}>
                      失效 {h.downCount}
                    </span>
                    <span className="text-[var(--dim)]">共 {h.total}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="mt-8 text-center text-xs leading-6 text-[var(--dim)]">
          <p>
            监测名单直接取自官网源码文件{" "}
            <a
              href={SOURCE_URL}
              target="_blank"
              rel="noreferrer"
              className="underline decoration-dotted underline-offset-4"
            >
              sites.json
            </a>
            ，每次检测重新读取；页脚的 GitHub 链接、推广链接区和卡片「备份网址」指向的备份记录页也一并监测；备用联系为邮箱的条目不在检测范围内。
          </p>
          <p>
            判定：能正常返回内容为「正常」；被拦截、限流、服务器错误或跳转到其他域名为「异常」；连不上、超时或页面不存在为「失效」。卡片右上角的「复核」可人工确认分类，复核结果优先于自动检测，并保留到后续轮次。
          </p>
        </footer>
      </main>
    </div>
  );
}
