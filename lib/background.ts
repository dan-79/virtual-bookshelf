/**
 * On the live site a normal request is cut off after about 30 seconds, and reading a photo takes
 * longer than that. Slow work is handed to a Netlify background function, which may run for
 * 15 minutes; the page then asks how it went. Without the settings below (local development),
 * callers do the work inside the request instead.
 */
export function backgroundAvailable(): boolean {
  return !!(process.env.URL && process.env.IMPORT_SECRET);
}

/** Start a background function. Resolves once Netlify has accepted the job (HTTP 202), not when the job is done. */
export async function startBackground(name: string, body: unknown = {}): Promise<void> {
  const r = await fetch(`${process.env.URL}/.netlify/functions/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-import-secret": process.env.IMPORT_SECRET ?? "" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (r.status !== 202) throw new Error(`Could not start ${name} (HTTP ${r.status}).`);
}
