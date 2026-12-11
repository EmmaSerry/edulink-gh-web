import type { TemplateSettings } from "@models/TemplateSettings";

/** Shared class-teacher / headteacher sign-off block, reused by every
 *  template. Signature title labels come from `TemplateSettings`
 *  (Module 12) so a school can rename them (e.g. "Form Master" instead
 *  of "Class Teacher") without any template code changing. If an
 *  admin added the class teacher's scanned signature (Settings -> Classes),
 *  it is printed above the class teacher line the same way. If the
 *  school uploaded a head teacher specimen signature (Settings ->
 *  Report template), it is printed just above the head teacher line. */
export function SignatureBlock({
  settings,
  classTeacherName,
  headTeacherName,
  classTeacherSignatureDataUrl,
}: {
  settings: TemplateSettings;
  classTeacherName?: string;
  headTeacherName?: string;
  classTeacherSignatureDataUrl?: string;
}) {
  const specimen = settings.headTeacherSignatureDataUrl;
  const classTeacherShown = classTeacherName || settings.classTeacherName || "";
  const headTeacherShown = settings.headTeacherName || headTeacherName || "";
  return (
    <div className="actrs-report-signatures">
      <div className="signature">
        {classTeacherSignatureDataUrl && (
          <div style={{ height: 46, display: "flex", alignItems: "flex-end", justifyContent: "center", marginBottom: -4 }}>
            <img src={classTeacherSignatureDataUrl} alt="" style={{ maxHeight: 44, maxWidth: 180, objectFit: "contain" }} />
          </div>
        )}
        <div className="line">{classTeacherShown || " "}</div>
        <div className="text-muted">{settings.signatureTitleClassTeacher}'s Signature</div>
      </div>
      <div className="signature">
        {specimen && (
          <div style={{ height: 46, display: "flex", alignItems: "flex-end", justifyContent: "center", marginBottom: -4 }}>
            <img src={specimen} alt="" style={{ maxHeight: 44, maxWidth: 180, objectFit: "contain" }} />
          </div>
        )}
        <div className="line">{headTeacherShown || " "}</div>
        <div className="text-muted">{settings.signatureTitleHeadTeacher}'s Signature</div>
      </div>
    </div>
  );
}
