import type { Config } from "@netlify/functions";

/** Nightly trigger. The reading itself runs in a background function, which is allowed up to 15 minutes. */
export default async () => {
  const base = process.env.URL;
  if (!base || !process.env.IMPORT_SECRET) throw new Error("album-nightly: URL or IMPORT_SECRET is not set.");
  const r = await fetch(`${base}/.netlify/functions/album-import-background`, { method: "POST", headers: { "x-import-secret": process.env.IMPORT_SECRET } });
  if (r.status !== 202) throw new Error(`album-nightly: could not start the import (HTTP ${r.status}).`);
};

export const config: Config = { schedule: "0 9 * * *" }; // 09:00 UTC, early morning in the Americas
