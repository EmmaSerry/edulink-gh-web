import type { ReportSnapshotFeeSummary } from "./ReportSnapshot.types";

function money(n: number): string {
  return `GHS ${n.toFixed(2)}`;
}

/**
 * School fees on a private school's report card: the fee items the school has set up, what has been paid and what
 * is still owed. The figures are added when the card is opened (always the latest, see lib/reportFees.ts), so a
 * payment recorded after the report was generated shows straight away. Renders nothing for a public school or
 * when the school has not set up fees, so every template can render this without its own check.
 */
export function ReportFeesSection({ feeSummary }: { feeSummary?: ReportSnapshotFeeSummary }) {
  if (!feeSummary || feeSummary.items.length === 0) return null;
  const schedule = !!feeSummary.scheduleOnly;
  const prev = Number(feeSummary.previousBalance ?? 0);
  const owing = feeSummary.totalBalance + prev;
  const cols = schedule ? 2 : 4;
  const cell = { textAlign: "right" as const };

  return (
    <table className="actrs-report-table" style={{ marginTop: 10 }}>
      <thead>
        <tr>
          <th colSpan={cols} style={{ textAlign: "left", background: "var(--report-secondary)" }}>
            School Fees
          </th>
        </tr>
        <tr>
          <th style={{ textAlign: "left" }}>Fee</th>
          {schedule ? (
            <th style={cell}>Amount</th>
          ) : (
            <>
              <th style={cell}>Due</th>
              <th style={cell}>Paid</th>
              <th style={cell}>Balance</th>
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {feeSummary.items.map((item, i) => (
          <tr key={i}>
            <td className="subject-name">{item.name}</td>
            <td style={cell}>{money(item.amountDue)}</td>
            {!schedule && (
              <>
                <td style={cell}>{money(item.amountPaid)}</td>
                <td style={cell}>{money(item.balance)}</td>
              </>
            )}
          </tr>
        ))}
        <tr className="overall-row">
          <td className="subject-name">Total this term</td>
          <td style={cell}>{money(feeSummary.totalDue)}</td>
          {!schedule && (
            <>
              <td style={cell}>{money(feeSummary.totalPaid)}</td>
              <td style={cell}>{money(feeSummary.totalBalance)}</td>
            </>
          )}
        </tr>
        {!schedule && prev > 0 && (
          <tr>
            <td className="subject-name" colSpan={3}>Balance brought forward from earlier terms</td>
            <td style={cell}>{money(prev)}</td>
          </tr>
        )}
        {!schedule && (
          <tr className="overall-row">
            <td className="subject-name" colSpan={3}>
              {owing > 0.004 ? "TOTAL AMOUNT OWING" : owing < -0.004 ? "CREDIT (overpaid)" : "BALANCE"}
            </td>
            <td style={cell}>{owing > 0.004 ? money(owing) : owing < -0.004 ? money(-owing) : "Fully paid - nothing owed"}</td>
          </tr>
        )}
        {feeSummary.nextTermFees != null && Number(feeSummary.nextTermFees) > 0 && (
          <tr>
            <td className="subject-name" colSpan={cols - 1}>Next term's fees</td>
            <td style={cell}>{money(Number(feeSummary.nextTermFees))}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
