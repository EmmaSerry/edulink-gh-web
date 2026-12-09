import { useState } from "react";
import { rest } from "@/lib/supabaseClient";
import { makeZip, textFile, toCsv, type ZipFile } from "@components/exportdata/exportZip";

interface TableInfo {
  table_name: string;
  row_count: number;
}

const PAGE = 1000;

/**
 * Super Admin: downloads a copy of every table in the system as CSV files inside one zip,
 * for safekeeping. Photos are separate (see the photo backup tool). Readable passwords are never included.
 */
export function CloudExportData() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setFinished(null);
    setDone(0);
    try {
      setStatus("Reading the list of tables…");
      const list = (await rest.rpc<TableInfo[]>("export_table_list", {})) ?? [];
      const todo = list;
      const rowsTotal = Math.max(1, todo.reduce((a, t) => a + Number(t.row_count), 0));
      setTotal(rowsTotal);
      const files: ZipFile[] = [];
      const summary: string[] = ["table,rows_exported"];
      const skipped: string[] = [];
      let got = 0;
      let exported = 0;
      for (const t of todo) {
        const all: Record<string, unknown>[] = [];
        let after: string | null = null;
        let offset = 0;
        let size = PAGE;
        let failed = false;
        for (;;) {
          setStatus(`${t.table_name}: ${all.length} rows so far`);
          let page: Record<string, unknown>[] | null = null;
          for (;;) {
            try {
              page = (await rest.rpc<Record<string, unknown>[]>("export_table_page", { p_table: t.table_name, p_after: after, p_offset: offset, p_limit: size })) ?? [];
              break;
            } catch (err) {
              if (size > 1) { size = Math.max(1, Math.floor(size / 5)); continue; }
              failed = true;
              skipped.push(t.table_name + " (" + (err instanceof Error ? err.message : "error") + ")");
              break;
            }
          }
          if (failed || page === null) break;
          all.push(...page);
          got += page.length;
          setDone(Math.min(got, rowsTotal));
          if (page.length < size) break;
          const last: unknown = page[page.length - 1]["id"];
          after = last === undefined || last === null ? null : String(last);
          offset += size;
        }
        if (failed) { summary.push(`${t.table_name},SKIPPED after ${all.length} rows`); }
        if (all.length === 0) continue;
        exported++;
        const cols = Object.keys(all[0]);
        files.push({ name: `${t.table_name}.csv`, data: toCsv(cols, all) });
        summary.push(`${t.table_name},${all.length}`);
      }
      const day = new Date().toISOString().slice(0, 10);
      files.unshift({ name: "_summary.csv", data: textFile(summary.join("\r\n") + "\r\n") });
      files.unshift({
        name: "README.txt",
        data: textFile(
          `EduLink GH data copy made on ${day}.\r\nOne CSV file per table (open with Excel). Empty tables are left out.\r\n` +
            `Not included: photos stored in Supabase Storage (use the photo backup tool) and the readable-password table.\r\n` +
            `Keep this file private: it contains learner and staff details.\r\n`
        ),
      });
      setStatus("Building the zip file…");
      const zip = makeZip(files);
      const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `EduLinkGH-data-copy-${day}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setFinished(`${exported} tables and ${got.toLocaleString()} rows saved in ${a.download}.${skipped.length ? " Some tables could not be fully copied: " + skipped.join("; ") : ""}`);
      setStatus("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The export stopped. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h1 className="h4 mb-1">Export all data</h1>
      <p className="text-muted small">
        Downloads a copy of every table (learners, staff, schools, marks, attendance, fees and more) as one zip of Excel-ready CSV files. Keep it somewhere safe
        and private. Learner photos are not in it: back those up with the photo backup tool.
      </p>
      {error && <div className="alert alert-danger py-2">{error}</div>}
      {finished && <div className="alert alert-success py-2">{finished}</div>}
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run()}>
        <i className="bi bi-download me-1" />
        {busy ? "Exporting…" : "Download data copy (zip)"}
      </button>
      {busy && (
        <div className="mt-3" style={{ maxWidth: 560 }}>
          <div className="progress" style={{ height: 10 }}>
            <div className="progress-bar" style={{ width: total ? `${Math.min(100, (done * 100) / total)}%` : "5%" }} />
          </div>
          <div className="small text-muted mt-1">{status}</div>
          <div className="small text-muted">Keep this page open until the file downloads.</div>
        </div>
      )}
    </div>
  );
}
