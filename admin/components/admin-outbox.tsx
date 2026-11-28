"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAdminPermissions } from "./admin-shell";

type Event = { id: number; topic: string; attempts: number; last_error: string; created_at: string; available_at: string; running: boolean };

export function AdminOutbox({ changed }: { changed: () => void }) {
  const canRetry = useAdminPermissions().includes("settings.write");
  const [events, setEvents] = useState<Event[]>([]);
  const [failed, setFailed] = useState(true);
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<number>();
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<Event[]>(`/admin/operations/outbox?failed=${failed}&offset=${offset}`, { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) { setEvents(items); setMessage(""); } })
      .catch(error => { if (!controller.signal.aborted) { setEvents([]); setMessage(error instanceof Error ? error.message : "دریافت صف انجام نشد."); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [failed, offset, revision]);

  async function retry(id: number) {
    if (busy !== undefined) return;
    setBusy(id);
    try {
      await api(`/admin/operations/outbox/${id}/retry`, { method: "POST" });
      setMessage("رویداد برای تلاش مجدد آماده شد.");
      setRevision(value => value + 1);
      changed();
    } catch (error) { setMessage(error instanceof Error ? error.message : "ثبت تلاش مجدد انجام نشد."); }
    finally { setBusy(undefined); }
  }
  return <section className="admin-outbox" aria-label="صف رویدادها">
    <label><input type="checkbox" checked={failed} onChange={event => { setFailed(event.target.checked); setOffset(0); }}/> فقط رویدادهای دارای خطا</label>
    <button className="secondary" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>تازه‌سازی صف</button>
    {message && <p role="status">{message}</p>}
    {loading ? <p role="status">در حال دریافت صف…</p> : <div className="table-wrap"><table><thead><tr><th>رویداد</th><th>زمان ثبت</th><th>تلاش‌ها</th><th>آخرین خطا</th><th>وضعیت</th></tr></thead><tbody>
      {events.slice(0, 25).map(event => <tr key={event.id}><td><bdi dir="ltr">{event.topic}</bdi><small>شناسه {event.id.toLocaleString("fa-IR")}</small></td><td>{new Date(event.created_at).toLocaleString("fa-IR")}</td><td>{event.attempts.toLocaleString("fa-IR")}</td><td>{event.last_error || "—"}</td><td>{event.running ? "در حال اجرا" : <>تلاش بعدی {new Date(event.available_at).toLocaleString("fa-IR")}{canRetry && event.last_error && <button className="secondary" type="button" disabled={busy !== undefined} onClick={() => void retry(event.id)}>{busy === event.id ? "در حال ثبت…" : "تلاش مجدد"}</button>}</>}</td></tr>)}
    </tbody></table>{events.length === 0 && <p>رویدادی با این فیلتر در صف نیست.</p>}</div>}
    <div className="admin-pager"><button className="secondary" type="button" disabled={loading || offset === 0} onClick={() => setOffset(value => value - 25)}>قبلی</button><button className="secondary" type="button" disabled={loading || events.length <= 25} onClick={() => setOffset(value => value + 25)}>بعدی</button></div>
  </section>;
}
