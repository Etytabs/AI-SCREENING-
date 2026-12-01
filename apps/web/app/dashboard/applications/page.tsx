"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ApplicationUpload } from "../../../components/workflow/ApplicationUpload";
import { ResultsTable, type ResultFilters } from "../../../components/workflow/ResultsTable";
import { NoCallSelected, Notice, PageHeader } from "../../../components/workflow/ui";
import { useWorkspace } from "../../../components/workflow/WorkspaceContext";
import { ApiError } from "../../../lib/api";
import { DEMO_ROLE_CONFIG } from "../../../lib/demo-roles";
import { exportScreeningWorkbook } from "../../../lib/screening-export";
import type { ApplicationRow, PendingUpload } from "../../../lib/types";

function PendingAssociations({ pending, rows, onAssociate }: {
  pending: PendingUpload[];
  rows: ApplicationRow[];
  onAssociate: (id: string, target: { application_id?: string; new_reference?: string }) => Promise<void>;
}) {
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  if (!pending.length) return null;
  return (
    <section className="panel">
      <h2>Files needing manual association ({pending.length})</h2>
      <p className="muted">These files could not be matched to an application by folder or file-name prefix. Choose where each belongs.</p>
      <table className="data-table">
        <thead><tr><th>File</th><th>Text extraction</th><th>Associate with</th><th /></tr></thead>
        <tbody>
          {pending.map((p) => (
            <tr key={p.id}>
              <td>{p.filename}</td>
              <td>{p.extraction_status}</td>
              <td>
                <select value={targets[p.id] ?? ""} onChange={(e) => setTargets((t) => ({ ...t, [p.id]: e.target.value }))} aria-label={`Associate ${p.filename}`}>
                  <option value="">New application</option>
                  {rows.map((r) => <option key={r.id} value={r.id}>{r.application_reference}</option>)}
                </select>
              </td>
              <td>
                <button className="ghost-button" onClick={async () => {
                  setError(null);
                  try {
                    const target = targets[p.id];
                    await onAssociate(p.id, target ? { application_id: target } : {});
                  } catch (e) { setError(e instanceof Error ? e.message : "Association failed"); }
                }}>Associate</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}

export default function ApplicationsPage() {
  const { callId } = useWorkspace();
  return <ApplicationsForCall key={callId} />;
}

function ApplicationsForCall() {
  const { client, callId, call, role, callsState, refreshCalls } = useWorkspace();
  const [rows, setRows] = useState<ApplicationRow[] | null>(null);
  const [allRows, setAllRows] = useState<ApplicationRow[]>([]);
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [filters, setFilters] = useState<ResultFilters>({});
  const [error, setError] = useState<string | null>(null);
  const [screeningError, setScreeningError] = useState<string | null>(null);
  const [startingScreening, setStartingScreening] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);

  const load = useCallback(async () => {
    if (!callId) return;
    try {
      const [filtered, all, pend] = await Promise.all([
        client.listApplications(callId, { ...filters }),
        client.listApplications(callId),
        client.pendingUploads(callId),
      ]);
      setRows(filtered);
      setAllRows(all);
      setPending(pend);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Unable to load applications.");
    }
  }, [client, callId, filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!allRows.some((r) => ["QUEUED", "RUNNING"].includes(r.screening_status))) return;
    const timer = setInterval(load, 2000);
    return () => clearTimeout(timer);
  }, [allRows, load]);

  const capabilities = DEMO_ROLE_CONFIG[role].capabilities;
  const requirementsConfirmed = !!call && ["READY_FOR_SUBMISSIONS", "SCREENING", "REVIEW"].includes(call.status);
  const canUpload = capabilities.canUploadApplications && requirementsConfirmed;
  const canScreen = capabilities.canRunScreening && requirementsConfirmed;
  const unscreened = allRows.filter((r) => r.screening_status === "NOT_SCREENED").map((r) => r.id);
  const screeningActive = allRows.some((r) => ["QUEUED", "RUNNING"].includes(r.screening_status));

  async function startScreening() {
    if (!callId || !canScreen || startingScreening || screeningActive || !unscreened.length) return;
    setStartingScreening(true);
    setScreeningError(null);
    try {
      await client.screenCall(callId, unscreened);
      await Promise.all([load(), refreshCalls()]);
    } catch (e) {
      setScreeningError(e instanceof ApiError ? e.message : "Unable to start screening.");
    } finally {
      setStartingScreening(false);
    }
  }

  const uploadBody = !call ? null : !DEMO_ROLE_CONFIG[role].capabilities.canUploadApplications ? (
    <Notice kind="info" title="Read-only">This demo role cannot upload applications.</Notice>
  ) : !canUpload ? (
    <Notice kind="review" title="Submissions are not open">
      Confirm this call&apos;s requirements first. <Link href={`/dashboard/calls?id=${call.id}`}>Go to requirement review</Link>
    </Notice>
  ) : (
    <ApplicationUpload
      onBatch={(files) => client.batchUpload(call.id, files)}
      onSingle={(files, reference) => client.createApplication(call.id, files, reference)}
      onDone={async () => { await load(); await refreshCalls(); }}
    />
  );

  return (
    <>
      <PageHeader
        eyebrow="GRANT SCREENING / APPLICATIONS"
        title="Applications"
        intro="Upload submissions and compare screening results across the call. Every result links to its evidence."
        actions={canScreen && (unscreened.length > 0 || startingScreening || screeningActive) ? (
          <button className="dark-button" disabled={startingScreening || screeningActive} onClick={startScreening}>
            {startingScreening ? "Starting screening…" : screeningActive ? "Screening in progress…" : `Screen ${unscreened.length} new application(s)`}
          </button>
        ) : allRows.length ? <Link className="ghost-button" href="/dashboard/screening">Screening details</Link> : undefined}
      />
      {screeningError && <Notice kind="error" title="Screening problem">{screeningError}</Notice>}
      {screeningActive && <Notice kind="loading" title="Screening in progress">Results update automatically on this page.</Notice>}
      {callsState === "ready" && !callId && <NoCallSelected />}
      {error && <Notice kind="error" title="Applications unavailable">{error}</Notice>}
      {callId && !rows && !error && <Notice kind="loading" title="Loading applications…" />}
      {rows && allRows.length === 0 && <Notice kind="empty" title="No applications uploaded yet" />}
      <PendingAssociations pending={pending} rows={allRows} onAssociate={async (id, target) => { await client.associateUpload(id, target); await load(); }} />
      {rows && allRows.length > 0 && (
        <section className="panel">
          <h2>Screening results</h2>
          <button className="ghost-button" disabled={exporting} onClick={async () => {
            if (!call) return;
            setExporting(true);
            setExportError(false);
            try {
              await exportScreeningWorkbook(call.reference || call.id, allRows);
            } catch {
              setExportError(true);
            } finally {
              setExporting(false);
            }
          }}>{exporting ? "Preparing Excel…" : "Export call to Excel"}</button>
          {exportError && <p role="alert" className="form-error">Could not export the screening workbook.</p>}
          <ResultsTable rows={rows} filters={filters} onFiltersChange={setFilters} />
        </section>
      )}
      {call && rows && (
        <details className="panel upload-more" open={allRows.length === 0}>
          <summary>{allRows.length ? "Upload more applications" : "Upload applications"}</summary>
          {uploadBody}
        </details>
      )}
    </>
  );
}
