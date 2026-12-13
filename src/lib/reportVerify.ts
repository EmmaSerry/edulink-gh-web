/** Where printed QR codes and parent links point. Set VITE_PUBLIC_SITE_URL on Vercel to pin it; otherwise the site you are on. */
export function publicSiteUrl(): string {
  const fromEnv = (import.meta.env.VITE_PUBLIC_SITE_URL as string | undefined)?.trim();
  return (fromEnv || window.location.origin).replace(/\/$/, "");
}

export function verifyUrl(code: string): string {
  return `${publicSiteUrl()}/verify/${code}`;
}

export function parentReportUrl(token: string): string {
  return `${publicSiteUrl()}/r/${token}`;
}

/** The same snapshot with its verification QR details added (the code lives on the saved report row). */
export function withVerification<T extends object>(snapshot: T, code: string | null | undefined): T {
  if (!code) return snapshot;
  return { ...snapshot, verification: { code, url: verifyUrl(code) } };
}
