import { useEffect, useRef, useState, type FormEvent } from "react";
import { CloudSchoolService } from "@services/cloud/SchoolService";
import { CloudCircuitService } from "@services/cloud/CircuitService";
import { rest } from "@/lib/supabaseClient";
import { resizeImageToDataUrl } from "@/lib/imageResize";
import type { SchoolRow, CircuitRow, DistrictRow } from "@/types/database";

/** A school row, plus the district name a school can type by hand when its
 *  district is not on EduLink GH yet (see STEP-1_independent_schools.sql). */
type SchoolWithManualDistrict = SchoolRow & { district_name_manual?: string | null };

type FormState = {
  name: string;
  school_code: string;
  district_name_manual: string;
  circuit: string;
  region: string;
  postal_address: string;
  digital_address: string;
  physical_address: string;
  telephone: string;
  email: string;
  website: string;
  head_teacher_name: string;
  head_teacher_phone: string;
  motto: string;
  report_header: string;
  report_footer: string;
};

const BLANK: FormState = {
  name: "",
  school_code: "",
  district_name_manual: "",
  circuit: "",
  region: "",
  postal_address: "",
  digital_address: "",
  physical_address: "",
  telephone: "",
  email: "",
  website: "",
  head_teacher_name: "",
  head_teacher_phone: "",
  motto: "",
  report_header: "",
  report_footer: "",
};

function rowToForm(row: SchoolWithManualDistrict): FormState {
  return {
    name: row.name ?? "",
    school_code: row.school_code ?? "",
    district_name_manual: row.district_name_manual ?? "",
    circuit: row.circuit ?? "",
    region: row.region ?? "",
    postal_address: row.postal_address ?? "",
    digital_address: row.digital_address ?? "",
    physical_address: row.physical_address ?? "",
    telephone: row.telephone ?? "",
    email: row.email ?? "",
    website: row.website ?? "",
    head_teacher_name: row.head_teacher_name ?? "",
    head_teacher_phone: row.head_teacher_phone ?? "",
    motto: row.motto ?? "",
    report_header: row.report_header ?? "",
    report_footer: row.report_footer ?? "",
  };
}

/**
 * Settings -> School profile. Every field here is what
 * edulink_gh_term_school_setup_fix.sql used to have to fill in by hand
 * for each new school - this is the self-service replacement for that
 * one-off SQL.
 *
 * The school code is now assigned automatically when a school is
 * created (see edulink_gh_phase1m_school_codes_and_lists.sql) and is
 * shown here read-only: it doubles as the school administrator's
 * sign-in name, and the database no longer lets it be edited, so it is
 * deliberately left out of what gets saved below.
 *
 * District: a school connected to a district on EduLink GH just shows
 * that district's name (read-only, and picks its circuit from the
 * district's list). A school whose district has not joined yet - an
 * "independent" school - types its district name and circuit by hand
 * here; the Super Admin connects it to the real district later.
 */
export function SettingsSchool() {
  const [school, setSchool] = useState<SchoolWithManualDistrict | null>(null);
  const [form, setForm] = useState<FormState>(BLANK);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [circuits, setCircuits] = useState<CircuitRow[]>([]);
  const [linkedDistrictName, setLinkedDistrictName] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    CloudSchoolService.getProfile()
      .then(async (row) => {
        if (cancelled || !row) return;
        const r = row as SchoolWithManualDistrict;
        setSchool(r);
        setForm(rowToForm(r));
        setLogoDataUrl(r.logo_data_url);
        if (r.district_id) {
          const circuitRows = await CloudCircuitService.list(r.district_id);
          if (!cancelled) setCircuits(circuitRows);
          try {
            const [d] = await rest.select<DistrictRow>("districts", { filters: { id: `eq.${r.district_id}` }, limit: 1 });
            if (!cancelled && d) setLinkedDistrictName(d.name);
          } catch {
            /* the district name is only a label; the page works without it */
          }
        }
      })
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Could not load school profile."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  function field<K extends keyof FormState>(key: K) {
    return {
      value: form[key],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value })),
    };
  }

  async function handleLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setLogoDataUrl(await resizeImageToDataUrl(file));
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not process that image.");
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!school) return;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      // school_code is assigned automatically and locked - never sent.
      const { school_code, district_name_manual, ...editable } = form;
      void school_code;
      const payload = {
        ...editable,
        logo_data_url: logoDataUrl,
        // The typed district name only applies while the school has no real district.
        ...(school.district_id ? {} : { district_name_manual: district_name_manual.trim() || null }),
      };
      const updated = await CloudSchoolService.saveProfile(school.id, payload);
      if (!updated) {
        throw new Error("Your changes could not be saved - you may not have permission to edit this school's profile.");
      }
      setSchool(updated as SchoolWithManualDistrict);
      setSaved(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-muted">Loading school profile…</p>;
  if (loadError) return <div className="alert alert-danger">{loadError}</div>;
  if (!school) return <div className="alert alert-warning">No school record found for your account.</div>;

  const hasDistrict = !!school.district_id;

  return (
    <form onSubmit={handleSubmit}>
      {saveError && <div className="alert alert-danger py-2">{saveError}</div>}
      {saved && (
        <div className="alert alert-success py-2" role="status">
          School profile saved.
        </div>
      )}

      <div className="actrs-card p-4 mb-3">
        <h2 className="h6 fw-bold mb-3">Logo</h2>
        <div className="d-flex align-items-center gap-3">
          <div
            className="border d-flex align-items-center justify-content-center"
            style={{ width: 88, height: 88, borderRadius: 10, background: "#e9ecef", overflow: "hidden", flexShrink: 0 }}
          >
            {logoDataUrl ? (
              <img src={logoDataUrl} alt="School logo" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            ) : (
              <span className="text-muted small">No logo</span>
            )}
          </div>
          <div className="d-flex flex-column gap-2">
            <input ref={fileInputRef} type="file" accept="image/*" className="d-none" onChange={handleLogoFile} />
            <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => fileInputRef.current?.click()}>
              {logoDataUrl ? "Replace logo" : "Upload logo"}
            </button>
            {logoDataUrl && (
              <button type="button" className="btn btn-link btn-sm text-danger p-0" onClick={() => setLogoDataUrl(null)}>
                Remove
              </button>
            )}
          </div>
        </div>
        <p className="text-muted small mb-0 mt-2">Used on report cards and the print header.</p>
      </div>

      <div className="actrs-card p-4 mb-3">
        <h2 className="h6 fw-bold mb-3">School details</h2>
        <div className="row g-3">
          <div className="col-md-6">
            <label className="form-label small">School name</label>
            <input className="form-control" required {...field("name")} />
          </div>
          <div className="col-md-3">
            <label className="form-label small">School code</label>
            <input className="form-control" value={form.school_code} readOnly disabled />
            <div className="form-text">
              Assigned automatically. You can also use it instead of your email to sign in.
            </div>
          </div>
          <div className="col-md-3">
            <label className="form-label small">Circuit</label>
            {circuits.length > 0 ? (
              <select
                className="form-select"
                value={form.circuit}
                onChange={(e) => setForm((f) => ({ ...f, circuit: e.target.value }))}
              >
                <option value="">Select…</option>
                {form.circuit && !circuits.some((c) => c.name === form.circuit) && (
                  <option value={form.circuit}>{form.circuit} (not in the managed list)</option>
                )}
                {circuits.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <input className="form-control" {...field("circuit")} />
            )}
          </div>

          <div className="col-md-6">
            <label className="form-label small">District</label>
            {hasDistrict ? (
              <>
                <input className="form-control" value={linkedDistrictName || "Your district"} readOnly disabled />
                <div className="form-text">Your school is connected to this district on EduLink GH.</div>
              </>
            ) : (
              <>
                <input
                  className="form-control"
                  placeholder="e.g. Tarkwa Nsuaem Municipal"
                  {...field("district_name_manual")}
                />
                <div className="form-text">
                  Your district is not on EduLink GH yet, so type its name here. It will print on your report
                  cards. When your district joins, EduLink GH will connect your school to it.
                </div>
              </>
            )}
          </div>
          <div className="col-md-6">
            <label className="form-label small">Region</label>
            <input className="form-control" {...field("region")} />
          </div>
          <div className="col-12">
            <label className="form-label small">Motto</label>
            <input className="form-control" {...field("motto")} />
          </div>
        </div>
      </div>

      <div className="actrs-card p-4 mb-3">
        <h2 className="h6 fw-bold mb-3">Contact</h2>
        <div className="row g-3">
          <div className="col-md-4">
            <label className="form-label small">Telephone</label>
            <input className="form-control" {...field("telephone")} />
          </div>
          <div className="col-md-4">
            <label className="form-label small">Email</label>
            <input type="email" className="form-control" {...field("email")} />
          </div>
          <div className="col-md-4">
            <label className="form-label small">Website</label>
            <input className="form-control" {...field("website")} />
          </div>
          <div className="col-md-4">
            <label className="form-label small">Ghana Post GPS digital address</label>
            <input className="form-control" placeholder="e.g. WA-123-4567" {...field("digital_address")} />
            <div className="form-text">Printed with the school contact details on every report card (KG, Primary and JHS).</div>
          </div>
          <div className="col-md-4">
            <label className="form-label small">Postal address</label>
            <input className="form-control" {...field("postal_address")} />
          </div>
          <div className="col-md-4">
            <label className="form-label small">Location / physical address</label>
            <input className="form-control" {...field("physical_address")} />
          </div>
        </div>
      </div>

      <div className="actrs-card p-4 mb-3">
        <h2 className="h6 fw-bold mb-3">Head teacher</h2>
        <div className="row g-3">
          <div className="col-md-6">
            <label className="form-label small">Name</label>
            <input className="form-control" {...field("head_teacher_name")} />
          </div>
          <div className="col-md-6">
            <label className="form-label small">Phone</label>
            <input className="form-control" {...field("head_teacher_phone")} />
          </div>
        </div>
      </div>

      <div className="actrs-card p-4 mb-4">
        <h2 className="h6 fw-bold mb-3">Report header / footer</h2>
        <div className="row g-3">
          <div className="col-12">
            <label className="form-label small">Header text (shown above the report title)</label>
            <textarea className="form-control" rows={2} {...field("report_header")} />
          </div>
          <div className="col-12">
            <label className="form-label small">Footer text</label>
            <textarea className="form-control" rows={2} {...field("report_footer")} />
          </div>
        </div>
      </div>

      <button className="btn btn-primary" type="submit" disabled={saving}>
        {saving ? "Saving…" : "Save school profile"}
      </button>
    </form>
  );
}
