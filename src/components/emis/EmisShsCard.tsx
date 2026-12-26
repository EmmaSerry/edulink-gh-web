import { Fragment } from "react";
import { SHS_AGES, SHS_GRADES, SHS_MOVES, SHS_PROGRAMMES, progGradeTotal, progKey, shsAgeKey, shsAgeLabel, shsGradeTotal } from "@/lib/emisModel";
import { Field, NumInput, toInt } from "./EmisFormKit";

/** The Senior High School part of the school form (follows the district's SHS census template). */
export function EmisShsCard({ n, set }: { n: Record<string, string>; set: (k: string, v: string) => void }) {
  const inp = (k: string, label: string) => <NumInput label={label} value={n[k]} onChange={(v) => set(k, v)} />;
  const sum = (keys: string[]) => keys.reduce((a, k) => a + toInt(n[k]), 0);
  return (
    <>
      <div className="em-card">
        <h2>Enrolment by programme</h2>
        <p className="em-hint">Number of students in each programme (learning area), by year. If you do not fill the age table below, these totals become the school's enrolment.</p>
        <div style={{ overflowX: "auto" }}>
          <table className="em-tbl">
            <thead>
              <tr><th rowSpan={2}>Programme</th>{SHS_GRADES.map((g) => <th key={g.key} colSpan={2} style={{ textAlign: "center" }}>{g.label}</th>)}</tr>
              <tr>{SHS_GRADES.map((g) => <Fragment key={g.key}><th>M</th><th>F</th></Fragment>)}</tr>
            </thead>
            <tbody>
              {SHS_PROGRAMMES.map((p) => (
                <tr key={p.key}><td>{p.label}</td>
                  {SHS_GRADES.map((g) => <Fragment key={g.key}><td>{inp(progKey(p.key, g.key, "b"), `${p.label} ${g.label} male`)}</td><td>{inp(progKey(p.key, g.key, "g"), `${p.label} ${g.label} female`)}</td></Fragment>)}
                </tr>
              ))}
              <tr className="sub"><td>Total</td>{SHS_GRADES.map((g) => <Fragment key={g.key}><td>{progGradeTotal(n, g.key, "b")}</td><td>{progGradeTotal(n, g.key, "g")}</td></Fragment>)}</tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="em-card">
        <h2>8. Enrolment by age and sex</h2>
        <p className="em-hint">Type the number of boys (M) and girls (F) of each age in SH1, SH2 and SH3. The totals are worked out for you and become the school's enrolment.</p>
        <div style={{ overflowX: "auto" }}>
          <table className="em-tbl em-shs">
            <thead>
              <tr><th rowSpan={2}>Age</th>{SHS_GRADES.map((g) => <th key={g.key} colSpan={2} style={{ textAlign: "center" }}>{g.label}</th>)}<th colSpan={2} style={{ textAlign: "center" }}>Total</th></tr>
              <tr>{[...SHS_GRADES, { key: "t", label: "" }].map((g) => <Fragment key={g.key}><th>M</th><th>F</th></Fragment>)}</tr>
            </thead>
            <tbody>
              <tr>
                <td>No. of streams</td>
                {SHS_GRADES.map((g) => <td key={g.key} colSpan={2}>{inp(`sstr_${g.key}`, `${g.label} streams`)}</td>)}
                <td colSpan={2} />
              </tr>
              {SHS_AGES.map((a) => (
                <tr key={a}>
                  <td>{shsAgeLabel(a)}</td>
                  {SHS_GRADES.map((g) => (
                    <Fragment key={g.key}><td>{inp(shsAgeKey(g.key, a, "b"), `${g.label} ${shsAgeLabel(a)} male`)}</td><td>{inp(shsAgeKey(g.key, a, "g"), `${g.label} ${shsAgeLabel(a)} female`)}</td></Fragment>
                  ))}
                  <td className="t">{SHS_GRADES.reduce((s, g) => s + toInt(n[shsAgeKey(g.key, a, "b")]), 0)}</td>
                  <td className="t">{SHS_GRADES.reduce((s, g) => s + toInt(n[shsAgeKey(g.key, a, "g")]), 0)}</td>
                </tr>
              ))}
              <tr className="sub">
                <td>Total</td>
                {SHS_GRADES.map((g) => <Fragment key={g.key}><td>{shsGradeTotal(n, g.key, "b")}</td><td>{shsGradeTotal(n, g.key, "g")}</td></Fragment>)}
                <td>{SHS_GRADES.reduce((s, g) => s + shsGradeTotal(n, g.key, "b"), 0)}</td><td>{SHS_GRADES.reduce((s, g) => s + shsGradeTotal(n, g.key, "g"), 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="em-card">
        <h2>Tracks, day and boarding</h2>
        <p className="em-hint">8.3 Students enrolled on each track (Form 1 and Form 2 only).</p>
        <table className="em-tbl">
          <thead><tr><th /><th>Day M</th><th>Day F</th><th>Boarding M</th><th>Boarding F</th></tr></thead>
          <tbody>
            {[["green", "Green Track"], ["gold", "Gold Track"]].map(([t, l]) => (
              <tr key={t}><td>{l}</td>{["day_b", "day_g", "brd_b", "brd_g"].map((k) => <td key={k}>{inp(`trk_${t}_${k}`, `${l} ${k}`)}</td>)}</tr>
            ))}
          </tbody>
        </table>
        <p className="em-hint">8.4 How many students are Day and how many are Boarding (Forms 1 to 3)? Count students in hostels as day students for this question.</p>
        <table className="em-tbl">
          <thead><tr><th /><th>Male</th><th>Female</th></tr></thead>
          <tbody>
            <tr><td>Day</td><td>{inp("dayb_b", "Day male")}</td><td>{inp("dayb_g", "Day female")}</td></tr>
            <tr><td>Boarding</td><td>{inp("brd_b", "Boarding male")}</td><td>{inp("brd_g", "Boarding female")}</td></tr>
          </tbody>
        </table>
      </div>

      <div className="em-card">
        <h2>9. Students' attendance and movement</h2>
        <div style={{ overflowX: "auto" }}>
          <table className="em-tbl">
            <thead><tr><th /> {SHS_GRADES.map((g) => <th key={g.key} colSpan={2} style={{ textAlign: "center" }}>{g.label}</th>)}<th colSpan={2} style={{ textAlign: "center" }}>Total</th></tr>
              <tr><th />{[...SHS_GRADES, { key: "t", label: "" }].map((g) => <Fragment key={g.key}><th>M</th><th>F</th></Fragment>)}</tr></thead>
            <tbody>
              {SHS_MOVES.map((m) => (
                <tr key={m.key}>
                  <td style={{ width: "34%", fontWeight: 600 }}>{m.label}</td>
                  {SHS_GRADES.map((g) => <Fragment key={g.key}><td>{inp(`mv_${m.key}_${g.key}_b`, `${m.label} ${g.label} male`)}</td><td>{inp(`mv_${m.key}_${g.key}_g`, `${m.label} ${g.label} female`)}</td></Fragment>)}
                  <td className="t">{sum(SHS_GRADES.map((g) => `mv_${m.key}_${g.key}_b`))}</td><td className="t">{sum(SHS_GRADES.map((g) => `mv_${m.key}_${g.key}_g`))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="em-hint">For "repeating", count students who were in the same grade last year, including those who were in the same grade at a different school.</p>
        <div className="em-grid">
          {SHS_GRADES.map((g) => <Field key={g.key} label={`Girls who got pregnant last academic year - ${g.label}`}>{inp(`preg_${g.key}`, `${g.label} pregnant`)}</Field>)}
          {SHS_GRADES.map((g) => <Field key={g.key + "r"} label={`Of these, teen mothers who came back to school - ${g.label}`}>{inp(`pregret_${g.key}`, `${g.label} returned`)}</Field>)}
          <Field label="Days the school was open in February">{inp("days_open", "days open")}</Field>
        </div>
      </div>

      <div className="em-card">
        <h2>Teachers and ICT</h2>
        <table className="em-tbl">
          <thead><tr><th /><th>Male</th><th>Female</th></tr></thead>
          <tbody>
            {[["ict_teach", "Teaching basic computer skills or computing"], ["ict_use", "Using ICT tools to teach"], ["ict_trained", "Trained to teach basic computer skills"]].map(([k, l]) => (
              <tr key={k}><td style={{ width: "50%" }}>{l}</td><td>{inp(`${k}_m`, `${l} male`)}</td><td>{inp(`${k}_f`, `${l} female`)}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="em-grid"><Field label="Classrooms in use (SHS)">{inp("room_shs", "SHS classrooms")}</Field></div>
      </div>
    </>
  );
}
