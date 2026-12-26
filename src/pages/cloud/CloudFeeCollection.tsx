import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCloudAuth } from "@contexts/CloudAuthContext";
import { CloudSchoolService } from "@services/cloud/SchoolService";
import { CloudTermService } from "@services/cloud/TermService";
import { CloudFeeService } from "@services/cloud/FeeService";
import { CloudSmsService } from "@services/cloud/SmsService";
import { PlatformPaymentsService, type MessagingPricing } from "@services/cloud/PlatformPaymentsService";
import {
  FeeCollectionService,
  type FeeSummary,
  type LearnerBalance,
  type ReceiptDetail,
  type ReceiptListRow,
  type FeeSigner,
} from "@services/cloud/FeeCollectionService";
import { downloadCsv } from "@/lib/csvExport";
import { formatSignatureImage } from "@/lib/signatureImage";
import { METHOD_LABEL, money, printReceipt, receiptNo, shortDate, type ReceiptSchool } from "@/lib/feeReceipt";
import type { FeePaymentMethod, SchoolRow, SmsRecipient, StudentFeeSummaryRow, TermRow } from "@/types/database";

type Tab = "pay" | "owe" | "receipts";
type ClassOption = { id: string; name: string };

const METHODS: Array<{ value: FeePaymentMethod; label: string; icon: string }> = [
  { value: "cash", label: "Cash", icon: "bi-cash" },
  { value: "mobile_money", label: "Mobile money", icon: "bi-phone" },
  { value: "bank_transfer", label: "Bank", icon: "bi-bank" },
  { value: "cheque", label: "Cheque", icon: "bi-journal-check" },
];

function errText(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

/** Parents who can actually be texted (have a number and have not opted out), one row per guardian. */
function reachable(rows: SmsRecipient[]): SmsRecipient[] {
  const seen = new Set<string>();
  const out: SmsRecipient[] = [];
  for (const r of rows) {
    if (!r.phone || !r.sms_opt_in || seen.has(r.guardian_id)) continue;
    seen.add(r.guardian_id);
    out.push(r);
  }
  return out;
}

function maskPhone(p: string | null): string {
  if (!p) return "";
  const d = p.replace(/\s+/g, "");
  return d.length > 6 ? `${d.slice(0, 3)}****${d.slice(-3)}` : d;
}

function StatTile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "warn" | "info" }) {
  const color = tone === "good" ? "text-success" : tone === "warn" ? "text-danger" : "";
  return (
    <div className="col-6 col-lg-3">
      <div className="actrs-card p-3 h-100">
        <div className="text-muted small">{label}</div>
        <div className={`fs-5 fw-bold ${color}`}>{value}</div>
        {sub && <div className="small text-muted">{sub}</div>}
      </div>
    </div>
  );
}

/**
 * Simple fees collection for private schools: take a payment in a few taps,
 * give a numbered receipt, text the parent, and chase balances.
 * Fee amounts themselves are still set on the "Fee setup" page.
 */
export function CloudFeeCollection() {
  const { profile } = useCloudAuth();
  const schoolId = profile?.school_id ?? null;

  const [school, setSchool] = useState<SchoolRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [term, setTerm] = useState<TermRow | null>(null);
  const [summary, setSummary] = useState<FeeSummary | null>(null);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [pricing, setPricing] = useState<MessagingPricing | null>(null);
  const [tab, setTab] = useState<Tab>("pay");
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [signer, setSigner] = useState<FeeSigner | null>(null);
  const [showSigner, setShowSigner] = useState(false);

  useEffect(() => {
    CloudSchoolService.getProfile()
      .then(setSchool)
      .catch(() => setSchool(null))
      .finally(() => setLoading(false));
  }, []);

  const refreshPricing = useCallback(() => {
    PlatformPaymentsService.pricing().then(setPricing).catch(() => setPricing(null));
  }, []);

  const refresh = useCallback(() => {
    if (!schoolId || !term) return;
    FeeCollectionService.summary(term.id).then(setSummary).catch((e) => setError(errText(e, "Could not load the totals.")));
    CloudFeeService.getSchoolFeeOverview(schoolId, term.id)
      .then((rows) => setClasses(rows.map((r) => ({ id: r.class_id, name: r.class_name }))))
      .catch(() => undefined);
  }, [schoolId, term]);

  useEffect(() => {
    if (!schoolId || !school?.is_private) return;
    CloudTermService.getActive(schoolId).then(setTerm).catch(() => setTerm(null));
    FeeCollectionService.getSigner().then(setSigner).catch(() => setSigner(null));
    refreshPricing();
  }, [schoolId, school?.is_private, refreshPricing]);

  useEffect(refresh, [refresh]);

  const receiptSchool: ReceiptSchool = useMemo(
    () => ({
      name: school?.name ?? "School",
      logo: school?.logo_data_url ?? null,
      phone: school?.telephone ?? null,
      address: school?.physical_address ?? school?.postal_address ?? null,
      termName: term?.term_name ?? null,
      signerName: signer?.signer_name ?? null,
      signerTitle: signer?.signer_title ?? null,
      signature: signer?.signature_data_url ?? null,
    }),
    [school, term, signer],
  );

  async function generateFees() {
    if (!schoolId || !term) return;
    setGenerating(true);
    setError(null);
    try {
      await CloudFeeService.generateTermFees(schoolId, term.id);
      refresh();
    } catch (e) {
      setError(errText(e, "Could not prepare this term's fees."));
    } finally {
      setGenerating(false);
    }
  }

  if (loading) return <p className="text-muted">Loading…</p>;

  if (!school?.is_private) {
    return (
      <div>
        <h1 className="h4 mb-3">Collect fees</h1>
        <div className="actrs-card p-4">
          <p className="mb-0 text-muted">Fee collection is for private schools that collect fees from parents. Public schools do not use this screen.</p>
        </div>
      </div>
    );
  }
  if (!term) {
    return (
      <div>
        <h1 className="h4 mb-3">Collect fees</h1>
        <div className="actrs-card p-4">
          <p className="mb-0 text-muted">No active term is set yet. Set one in Settings first.</p>
        </div>
      </div>
    );
  }

  const smsLeft = pricing?.sms_tokens ?? 0;
  const smsFree = (pricing?.sms_price ?? 1) <= 0;
  const pct = summary && summary.expected > 0 ? Math.round((summary.collected / summary.expected) * 100) : 0;
  const noFees = !!summary && summary.learners === 0;

  return (
    <div>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <h1 className="h4 mb-1">Collect fees</h1>
          <p className="text-muted mb-0">{term.term_name} &middot; take payments, give receipts and remind parents.</p>
        </div>
        <div className="text-end">
          <button className="btn btn-outline-secondary btn-sm mb-1 me-2" onClick={() => setShowSigner((v) => !v)}>
            <i className="bi bi-pen me-1" />Receipt signature
          </button>
          <span className="badge text-bg-light border fs-6 fw-normal">
            <i className="bi bi-chat-dots me-1" />
            {smsFree ? "SMS is free" : `${smsLeft.toLocaleString()} SMS credits`}
          </span>
          {!smsFree && (
            <div>
              <Link to="/credits" className="small">
                Buy SMS credits
              </Link>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-danger py-2 d-flex justify-content-between">
          <span>{error}</span>
          <button className="btn-close" onClick={() => setError(null)} aria-label="Close" />
        </div>
      )}

      {!signer?.signature_data_url && !showSigner && (
        <div className="alert alert-info py-2 d-flex flex-wrap align-items-center gap-2">
          <span className="flex-grow-1">Receipts print without a signature until you add the signature of the person who takes the fees.</span>
          <button className="btn btn-sm btn-outline-primary" onClick={() => setShowSigner(true)}>Add signature</button>
        </div>
      )}
      {showSigner && (
        <SignerCard
          signer={signer}
          onSaved={(sg) => {
            setSigner(sg);
            setShowSigner(false);
          }}
          onClose={() => setShowSigner(false)}
        />
      )}

      {noFees && (
        <div className="alert alert-warning d-flex flex-wrap align-items-center gap-2">
          <span className="flex-grow-1">
            No fees are ready for this term yet. First <Link to="/fees">set the fee amounts</Link> (Fee setup), then prepare the learners' fees.
          </span>
          <button className="btn btn-sm btn-primary" onClick={generateFees} disabled={generating}>
            {generating ? "Preparing…" : "Prepare this term's fees"}
          </button>
        </div>
      )}

      <div className="row g-3 mb-2">
        <StatTile label="Fees expected" value={money(summary?.expected ?? 0)} sub={`${summary?.learners ?? 0} learners`} />
        <StatTile label="Collected" value={money(summary?.collected ?? 0)} sub={`${pct}% of fees`} tone="good" />
        <StatTile label="Still owed" value={money(summary?.outstanding ?? 0)} sub={`${summary?.owing ?? 0} learners owe`} tone="warn" />
        <StatTile label="Collected today" value={money(summary?.collected_today ?? 0)} sub={`${summary?.cleared ?? 0} fully paid`} />
      </div>
      <div className="progress mb-4" style={{ height: 8 }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="progress-bar bg-success" style={{ width: `${pct}%` }} />
      </div>

      <ul className="nav nav-pills mb-3 gap-1">
        {(
          [
            ["pay", "bi-cash-coin", "Take a payment"],
            ["owe", "bi-exclamation-circle", "Who owes"],
            ["receipts", "bi-receipt", "Receipts"],
          ] as Array<[Tab, string, string]>
        ).map(([key, icon, label]) => (
          <li className="nav-item" key={key}>
            <button className={`nav-link ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
              <i className={`bi ${icon} me-1`} />
              {label}
            </button>
          </li>
        ))}
      </ul>

      {tab === "pay" && (
        <PayTab term={term} classes={classes} receiptSchool={receiptSchool} smsLeft={smsLeft} smsFree={smsFree} onChanged={() => { refresh(); refreshPricing(); }} />
      )}
      {tab === "owe" && (
        <OweTab term={term} classes={classes} school={school} smsLeft={smsLeft} smsFree={smsFree} onSent={refreshPricing} />
      )}
      {tab === "receipts" && <ReceiptsTab term={term} receiptSchool={receiptSchool} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Take a payment                                                      */
/* ------------------------------------------------------------------ */

function PayTab({
  term, classes, receiptSchool, smsLeft, smsFree, onChanged,
}: {
  term: TermRow;
  classes: ClassOption[];
  receiptSchool: ReceiptSchool;
  smsLeft: number;
  smsFree: boolean;
  onChanged: () => void;
}) {
  const [q, setQ] = useState("");
  const [classId, setClassId] = useState("");
  const [results, setResults] = useState<LearnerBalance[] | null>(null);
  const [sel, setSel] = useState<LearnerBalance | null>(null);
  const [lines, setLines] = useState<StudentFeeSummaryRow[]>([]);
  const [parents, setParents] = useState<SmsRecipient[]>([]);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<FeePaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ receipt: ReceiptDetail; sms: string | null; sent: boolean } | null>(null);
  const [sendingSms, setSendingSms] = useState(false);

  useEffect(() => {
    if (!q.trim() && !classId) {
      setResults(null);
      return;
    }
    const t = window.setTimeout(() => {
      FeeCollectionService.learners(term.id, { query: q, classId, limit: 40 })
        .then(setResults)
        .catch((e) => setErr(errText(e, "Search failed.")));
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, classId, term.id]);

  function choose(l: LearnerBalance) {
    setSel(l);
    setDone(null);
    setErr(null);
    setAmount(l.balance > 0 ? l.balance.toFixed(2) : "");
    setReference("");
    setLines([]);
    setParents([]);
    CloudFeeService.getStudentFeeSummary(l.student_id, term.id).then(setLines).catch(() => undefined);
    CloudSmsService.getRecipients({ studentIds: [l.student_id] })
      .then((r) => setParents(reachable(r)))
      .catch(() => setParents([]));
  }

  function reset() {
    setSel(null);
    setDone(null);
    setQ("");
    setResults(null);
    setErr(null);
  }

  async function sendReceiptSms(r: ReceiptDetail): Promise<string> {
    if (parents.length === 0) return "No parent phone number on file, so no SMS was sent.";
    const msg = `Dear {guardian_name}, we received ${money(r.amount)} for {student_name} on ${shortDate(r.paid_at)} (Receipt ${receiptNo(r.receipt_no)}). Thank you. {school_name}`;
    try {
      const res = await CloudSmsService.send({
        guardianIds: parents.map((p) => p.guardian_id),
        message: msg,
        purpose: "fee_receipt",
        termId: term.id,
        includeFeesThisTerm: true,
      });
      return res.sent > 0 ? `SMS update sent to ${res.sent} parent${res.sent === 1 ? "" : "s"}.` : res.skipped[0]?.reason ?? "The SMS was not sent.";
    } catch (e) {
      return `The SMS was not sent: ${errText(e, "unknown error")}`;
    }
  }

  async function save() {
    if (!sel) return;
    const n = Number(amount);
    if (!n || n <= 0) {
      setErr("Type how much was paid.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const res = await FeeCollectionService.pay({ studentId: sel.student_id, termId: term.id, amount: n, method, reference });
      const receipt = await FeeCollectionService.receipt(res.receipt_id);
      setDone({ receipt, sms: null, sent: false });
      onChanged();
    } catch (e) {
      setErr(errText(e, "Could not save the payment."));
    } finally {
      setSaving(false);
    }
  }

  async function sendNow() {
    if (!done) return;
    if (!canText) return;
    setSendingSms(true);
    const sms = await sendReceiptSms(done.receipt);
    setDone({ ...done, sms, sent: sms.startsWith("SMS update sent") });
    setSendingSms(false);
    onChanged();
  }

  const canText = parents.length > 0 && (smsFree || smsLeft > 0);

  /* ---- after saving ---- */
  if (sel && done) {
    const r = done.receipt;
    return (
      <div className="actrs-card p-4 text-center">
        <div className="display-6 text-success"><i className="bi bi-check-circle-fill" /></div>
        <h2 className="h5 mt-2 mb-1">Payment saved</h2>
        <p className="mb-1">
          <strong>{money(r.amount)}</strong> from <strong>{r.student_name}</strong> &middot; Receipt {receiptNo(r.receipt_no)}
        </p>
        <p className="text-muted">
          {r.balance_now > 0 ? <>Balance remaining: <strong>{money(r.balance_now)}</strong></> : <span className="text-success fw-semibold">Fees fully paid</span>}
        </p>
        <div className="border rounded p-3 my-3 mx-auto text-start" style={{ maxWidth: 460 }}>
          <div className="fw-semibold mb-1"><i className="bi bi-chat-dots me-1" />Tell the parent by SMS?</div>
          {parents.length === 0 ? (
            <div className="small text-muted">No parent phone number is on file for this learner, so an SMS cannot be sent.</div>
          ) : done.sent ? (
            <div className="small text-success">{done.sms}</div>
          ) : !smsFree && smsLeft <= 0 ? (
            <div className="small text-danger">
              You have no SMS credits, so the SMS cannot be sent. <Link to="/credits">Buy SMS credits</Link>
            </div>
          ) : (
            <>
              <div className="small text-muted mb-2">
                To {parents[0].guardian_name ?? "the parent"} ({maskPhone(parents[0].phone)}): payment of {money(r.amount)} received
                {r.balance_now > 0 ? `, balance ${money(r.balance_now)}` : ", fees fully paid"}.
                {!smsFree && <> You have {smsLeft.toLocaleString()} SMS credits.</>}
              </div>
              {done.sms && <div className="small text-danger mb-2">{done.sms}</div>}
              <button className="btn btn-outline-primary btn-sm" onClick={sendNow} disabled={sendingSms}>
                {sendingSms ? "Sending…" : "Yes, send SMS to parent"}
              </button>
            </>
          )}
        </div>
        <div className="d-flex flex-wrap justify-content-center gap-2 mt-2">
          <button className="btn btn-primary" onClick={() => printReceipt(r, receiptSchool)}>
            <i className="bi bi-printer me-1" />Print receipt
          </button>
          <button className="btn btn-outline-secondary" onClick={reset}>Next learner</button>
        </div>
      </div>
    );
  }

  /* ---- payment form ---- */
  if (sel) {
    return (
      <div className="actrs-card p-3 p-md-4">
        <button className="btn btn-link px-0 mb-2" onClick={reset}>&larr; Choose another learner</button>
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
          <div>
            <h2 className="h5 mb-0">{sel.student_name}</h2>
            <div className="text-muted">{sel.class_name}</div>
          </div>
          <div className="text-end">
            <div className="small text-muted">Balance</div>
            <div className={`fs-4 fw-bold ${sel.balance > 0 ? "text-danger" : "text-success"}`}>{money(sel.balance)}</div>
          </div>
        </div>

        {lines.length > 0 && (
          <table className="table table-sm mb-3">
            <thead><tr><th>Fee</th><th className="text-end">Due</th><th className="text-end">Paid</th><th className="text-end">Left</th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.student_fee_id}>
                  <td>{l.fee_name}</td>
                  <td className="text-end">{money(l.amount_due)}</td>
                  <td className="text-end">{money(l.amount_paid)}</td>
                  <td className="text-end">{money(l.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {sel.total_due === 0 ? (
          <div className="alert alert-warning mb-0">This learner has no fees for the term yet. Use “Prepare this term's fees” at the top of the page.</div>
        ) : sel.balance <= 0 ? (
          <div className="alert alert-success mb-0">All fees are paid. Nothing more to collect.</div>
        ) : (
          <>
            {err && <div className="alert alert-danger py-2">{err}</div>}
            <label className="form-label fw-semibold">Amount paid (GHS)</label>
            <div className="input-group input-group-lg mb-2">
              <span className="input-group-text">GHS</span>
              <input className="form-control" type="number" inputMode="decimal" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button className="btn btn-outline-secondary" type="button" onClick={() => setAmount(sel.balance.toFixed(2))}>Full balance</button>
            </div>
            <div className="form-text mb-3">The money is shared across the fees automatically. A part payment is fine.</div>

            <label className="form-label fw-semibold">How was it paid?</label>
            <div className="d-flex flex-wrap gap-2 mb-3">
              {METHODS.map((m) => (
                <button key={m.value} type="button" className={`btn ${method === m.value ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setMethod(m.value)}>
                  <i className={`bi ${m.icon} me-1`} />{m.label}
                </button>
              ))}
            </div>

            {method !== "cash" && (
              <div className="mb-3">
                <label className="form-label small mb-1">Reference (optional)</label>
                <input className="form-control" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Mobile money ID, cheque or bank slip number" />
              </div>
            )}

            <button className="btn btn-success btn-lg w-100" onClick={save} disabled={saving}>
              {saving ? "Saving…" : `Save payment${Number(amount) > 0 ? ` of ${money(Number(amount))}` : ""}`}
            </button>
          </>
        )}
      </div>
    );
  }

  /* ---- find the learner ---- */
  return (
    <div className="actrs-card p-3 p-md-4">
      {err && <div className="alert alert-danger py-2">{err}</div>}
      <div className="row g-2 mb-3">
        <div className="col-md-8">
          <input className="form-control form-control-lg" autoFocus placeholder="Type the learner's name…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="col-md-4">
          <select className="form-select form-select-lg" value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">Any class</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      {results === null ? (
        <p className="text-muted mb-0">Search for a learner, or pick a class to see everyone in it.</p>
      ) : results.length === 0 ? (
        <p className="text-muted mb-0">No learner found.</p>
      ) : (
        <div className="list-group">
          {results.map((l) => (
            <button key={l.student_id} type="button" className="list-group-item list-group-item-action d-flex justify-content-between align-items-center" onClick={() => choose(l)}>
              <span>
                <span className="fw-semibold">{l.student_name}</span>
                <span className="text-muted small ms-2">{l.class_name}</span>
              </span>
              {l.total_due === 0 ? (
                <span className="badge text-bg-secondary">No fees yet</span>
              ) : (
                <span className={`badge ${l.balance > 0 ? "text-bg-warning" : "text-bg-success"}`}>{l.balance > 0 ? `Owes ${money(l.balance)}` : "Paid"}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Who owes + reminders                                                */
/* ------------------------------------------------------------------ */

const DEFAULT_REMINDER =
  "Dear {guardian_name}, this is a friendly reminder that school fees for {student_name} are still outstanding. Kindly make payment at your earliest convenience. Thank you. {school_name}";

function OweTab({
  term, classes, school, smsLeft, smsFree, onSent,
}: {
  term: TermRow;
  classes: ClassOption[];
  school: SchoolRow;
  smsLeft: number;
  smsFree: boolean;
  onSent: () => void;
}) {
  const [classId, setClassId] = useState("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<LearnerBalance[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState(DEFAULT_REMINDER);
  const [withAmounts, setWithAmounts] = useState(true);
  const [parents, setParents] = useState<SmsRecipient[]>([]);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setRows(null);
    const t = window.setTimeout(() => {
      FeeCollectionService.learners(term.id, { query: q, classId, onlyOwing: true, limit: 1000 })
        .then((r) => {
          setRows(r);
          setPicked(new Set());
        })
        .catch((e) => setNote({ ok: false, text: errText(e, "Could not load the list.") }));
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, classId, term.id]);

  const ids = useMemo(() => Array.from(picked), [picked]);

  useEffect(() => {
    if (ids.length === 0) {
      setParents([]);
      return;
    }
    let live = true;
    CloudSmsService.getRecipients({ studentIds: ids })
      .then((r) => live && setParents(reachable(r)))
      .catch(() => live && setParents([]));
    return () => {
      live = false;
    };
  }, [ids]);

  const total = (rows ?? []).reduce((s, r) => s + r.balance, 0);
  const allPicked = !!rows && rows.length > 0 && picked.size === rows.length;
  const parts = Math.max(1, Math.ceil((msg.length + (withAmounts ? 90 : 0)) / 160));
  const needTokens = parents.length * parts;
  const noPhone = ids.length - new Set(parents.map((p) => p.student_id)).size;

  function toggle(id: string) {
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function send() {
    if (parents.length === 0) return;
    if (!window.confirm(`Send this reminder to ${parents.length} parent${parents.length === 1 ? "" : "s"}?${smsFree ? "" : ` It may use about ${needTokens} SMS credits.`}`)) return;
    setSending(true);
    setNote(null);
    let sent = 0;
    let skipped = 0;
    try {
      const gids = parents.map((p) => p.guardian_id);
      for (let i = 0; i < gids.length; i += 40) {
        const res = await CloudSmsService.send({
          guardianIds: gids.slice(i, i + 40),
          message: msg,
          purpose: "fee_reminder",
          termId: term.id,
          includeFeesThisTerm: withAmounts,
        });
        sent += res.sent;
        skipped += res.skipped.length;
      }
      setNote({ ok: true, text: `Reminder sent to ${sent} parent${sent === 1 ? "" : "s"}${skipped ? `; ${skipped} not sent.` : "."}` });
    } catch (e) {
      setNote({ ok: false, text: `${sent ? `${sent} sent. ` : ""}${errText(e, "Could not send.")}` });
    } finally {
      setSending(false);
      onSent();
    }
  }

  function download() {
    if (!rows) return;
    downloadCsv(
      `fees-owing-${school.name.replace(/\s+/g, "-").toLowerCase()}.csv`,
      ["Learner", "Class", "Fees due", "Paid", "Balance"],
      rows.map((r) => [r.student_name, r.class_name, r.total_due, r.total_paid, r.balance]),
    );
  }

  return (
    <div>
      <div className="actrs-card p-3 mb-3">
        <div className="row g-2 align-items-center">
          <div className="col-md-5">
            <input className="form-control" placeholder="Search by name…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="col-md-4">
            <select className="form-select" value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">All classes</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="col-md-3 text-md-end">
            <button className="btn btn-outline-secondary" onClick={download} disabled={!rows || rows.length === 0}>
              <i className="bi bi-download me-1" />Download list
            </button>
          </div>
        </div>
      </div>

      <div className="actrs-card p-0 mb-3">
        {!rows ? (
          <p className="text-muted p-3 mb-0">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-success p-3 mb-0"><i className="bi bi-emoji-smile me-1" />Nobody owes anything here.</p>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <input className="form-check-input" type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.student_id)))} aria-label="Select all" />
                  </th>
                  <th>Learner</th><th>Class</th><th className="text-end">Paid</th><th className="text-end">Owes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.student_id} role="button" onClick={() => toggle(r.student_id)}>
                    <td><input className="form-check-input" type="checkbox" checked={picked.has(r.student_id)} onChange={() => toggle(r.student_id)} onClick={(e) => e.stopPropagation()} /></td>
                    <td className="fw-semibold">{r.student_name}</td>
                    <td>{r.class_name}</td>
                    <td className="text-end">{money(r.total_paid)}</td>
                    <td className="text-end"><span className="badge text-bg-warning">{money(r.balance)}</span></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="fw-bold"><td colSpan={4}>{rows.length} learner{rows.length === 1 ? "" : "s"} owing</td><td className="text-end">{money(total)}</td></tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {rows && rows.length > 0 && (
        <div className="actrs-card p-3">
          <h2 className="h6 fw-bold">Remind parents by SMS</h2>
          <p className="text-muted small mb-2">
            Tick the learners above (or “select all”), then send. Each parent only sees their own child's details.
          </p>
          <textarea className="form-control mb-2" rows={4} value={msg} onChange={(e) => setMsg(e.target.value)} />
          <div className="form-check mb-2">
            <input className="form-check-input" type="checkbox" id="withAmounts" checked={withAmounts} onChange={(e) => setWithAmounts(e.target.checked)} />
            <label className="form-check-label" htmlFor="withAmounts">Add the exact amount due, paid and balance to each message</label>
          </div>
          <div className="small text-muted mb-2">
            {ids.length === 0
              ? "No learner ticked yet."
              : `${parents.length} parent${parents.length === 1 ? "" : "s"} will receive it${noPhone > 0 ? ` (${noPhone} learner${noPhone === 1 ? " has" : "s have"} no usable parent number)` : ""}.`}
            {!smsFree && parents.length > 0 && <> About {needTokens.toLocaleString()} SMS credits needed; you have {smsLeft.toLocaleString()}.{needTokens > smsLeft && <> <Link to="/credits">Buy credits</Link></>}</>}
          </div>
          {note && <div className={`alert py-2 ${note.ok ? "alert-success" : "alert-danger"}`}>{note.text}</div>}
          <button className="btn btn-primary" disabled={sending || parents.length === 0 || !msg.trim()} onClick={send}>
            <i className="bi bi-send me-1" />{sending ? "Sending…" : `Send reminder${parents.length ? ` to ${parents.length}` : ""}`}
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Receipts                                                            */
/* ------------------------------------------------------------------ */

function ReceiptsTab({ term, receiptSchool }: { term: TermRow; receiptSchool: ReceiptSchool }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ReceiptListRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      FeeCollectionService.receipts(term.id, q)
        .then(setRows)
        .catch((e) => setErr(errText(e, "Could not load receipts.")));
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, term.id]);

  async function print(id: string) {
    setBusy(id);
    setErr(null);
    try {
      printReceipt(await FeeCollectionService.receipt(id), receiptSchool);
    } catch (e) {
      setErr(errText(e, "Could not open the receipt."));
    } finally {
      setBusy(null);
    }
  }

  function download() {
    if (!rows) return;
    downloadCsv(
      "fee-receipts.csv",
      ["Receipt", "Date", "Learner", "Class", "Amount", "Method", "Reference", "Received by"],
      rows.map((r) => [receiptNo(r.receipt_no), shortDate(r.paid_at), r.student_name, r.class_name ?? "", r.amount, METHOD_LABEL[r.method] ?? r.method, r.reference ?? "", r.recorded_by_name ?? ""]),
    );
  }

  return (
    <div>
      <div className="actrs-card p-3 mb-3">
        <div className="row g-2">
          <div className="col-md-8"><input className="form-control" placeholder="Search by learner name or receipt number…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="col-md-4 text-md-end">
            <button className="btn btn-outline-secondary" onClick={download} disabled={!rows || rows.length === 0}>
              <i className="bi bi-download me-1" />Download list
            </button>
          </div>
        </div>
      </div>
      {err && <div className="alert alert-danger py-2">{err}</div>}
      <div className="actrs-card p-0">
        {!rows ? (
          <p className="text-muted p-3 mb-0">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-muted p-3 mb-0">No receipts yet. They appear here as you take payments.</p>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead><tr><th>Receipt</th><th>Date</th><th>Learner</th><th>Paid by</th><th className="text-end">Amount</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.receipt_id}>
                    <td>{receiptNo(r.receipt_no)}</td>
                    <td>{shortDate(r.paid_at)}</td>
                    <td>{r.student_name}<div className="small text-muted">{r.class_name}</div></td>
                    <td>{METHOD_LABEL[r.method] ?? r.method}</td>
                    <td className="text-end fw-semibold">{money(r.amount)}</td>
                    <td className="text-end">
                      <button className="btn btn-outline-primary btn-sm" disabled={busy === r.receipt_id} onClick={() => print(r.receipt_id)}>
                        <i className="bi bi-printer me-1" />{busy === r.receipt_id ? "…" : "Print"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Who signs the receipts                                              */
/* ------------------------------------------------------------------ */

function SignerCard({ signer, onSaved, onClose }: { signer: FeeSigner | null; onSaved: (s: FeeSigner) => void; onClose: () => void }) {
  const [name, setName] = useState(signer?.signer_name ?? "");
  const [title, setTitle] = useState(signer?.signer_title ?? "Bursar");
  const [sig, setSig] = useState<string | null>(signer?.signature_data_url ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setErr(null);
    setBusy(true);
    try {
      setSig(await formatSignatureImage(f));
    } catch (ex) {
      setErr(errText(ex, "Could not read that signature."));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      await FeeCollectionService.setSigner(name, title, sig);
      onSaved({ signer_name: name.trim() || null, signer_title: title.trim() || null, signature_data_url: sig });
    } catch (ex) {
      setErr(errText(ex, "Could not save."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="actrs-card p-3 mb-3">
      <div className="d-flex justify-content-between">
        <h2 className="h6 fw-bold">Who signs the receipts?</h2>
        <button className="btn-close" onClick={onClose} aria-label="Close" />
      </div>
      <p className="text-muted small">
        Enter the bursar (or whoever takes the fees) and upload a photo or scan of their signature in dark ink on plain paper. It is cleaned up and printed in blue on every receipt.
      </p>
      {err && <div className="alert alert-danger py-2">{err}</div>}
      <input ref={input} type="file" accept="image/*" className="d-none" onChange={pick} />
      <div className="row g-2 align-items-end">
        <div className="col-md-4">
          <label className="form-label small mb-1">Name</label>
          <input className="form-control" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mrs. Akosua Mensah" />
        </div>
        <div className="col-md-3">
          <label className="form-label small mb-1">Title</label>
          <input className="form-control" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bursar" />
        </div>
        <div className="col-md-3">
          <div className="border rounded d-flex align-items-center justify-content-center bg-white" style={{ height: 58 }}>
            {sig ? <img src={sig} alt="Signature" style={{ maxHeight: 50, maxWidth: "100%" }} /> : <span className="small text-muted">No signature</span>}
          </div>
        </div>
        <div className="col-md-2 d-grid gap-1">
          <button className="btn btn-outline-secondary btn-sm" onClick={() => input.current?.click()} disabled={busy}>{sig ? "Replace" : "Upload"}</button>
          {sig && <button className="btn btn-outline-danger btn-sm" onClick={() => setSig(null)} disabled={busy}>Remove</button>}
        </div>
      </div>
      <button className="btn btn-primary mt-3" onClick={save} disabled={busy}>{busy ? "Please wait…" : "Save"}</button>
    </div>
  );
}
