/** Calls for the public pay-to-view flow. Parents are not signed in, so these use only the public (anon) key. */
async function call<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const url = import.meta.env.VITE_SUPABASE_URL as string;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  const res = await fetch(`${url}/functions/v1/${fn}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((out as { error?: string }).error ?? "Something went wrong. Please try again.");
  return out as T;
}

export const parentPay = {
  /** Starts the Mobile Money payment; returns the Paystack page to open (or already:true if this report is already paid). */
  checkout(token: string) {
    return call<{ authorizationUrl?: string; already?: boolean }>("parent-report-checkout", { token });
  },
  /** Re-checks the payment with Paystack. */
  verify(token: string, reference?: string | null) {
    return call<{ paid: boolean; failed?: boolean }>("parent-report-verify", { token, reference: reference ?? undefined });
  },
};
