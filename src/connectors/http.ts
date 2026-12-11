/** Read-only GET with Retry-After + exponential back-off (max 5 tries). */
export async function getJson<T = unknown>(url: string, init: RequestInit = {}, f: typeof fetch = fetch): Promise<T> {
  let wait = 500;
  for (let attempt = 1; ; attempt++) {
    const res = await f(url, { ...init, method: "GET", headers: { accept: "application/json", ...init.headers } });
    if (res.ok) return (await res.json()) as T;
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 5) throw new Error(`GET ${new URL(url).pathname} → ${res.status}`);
    const ra = Number(res.headers.get("retry-after"));
    await new Promise((r) => setTimeout(r, Number.isFinite(ra) && ra > 0 ? ra * 1000 : wait));
    wait *= 2;
  }
}
export const redact = (url: string) => url.replace(/(webKey|token|key|\$\$app_token)=[^&]+/gi, "$1=***");
