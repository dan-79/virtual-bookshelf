"use client";

import { useState } from "react";
import { SITE_NAME } from "@/lib/site";

export default function Login({ configured }: { configured: boolean }) {
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    if (r.ok) location.reload();
    else { setErr(r.status === 401 ? "That password is not right." : "Sign-in is not working. Check the server settings."); setBusy(false); }
  };
  return (
    <main className="admin">
      <h1>{SITE_NAME}</h1>
      <section>
        <h2>Sign in</h2>
        {!configured && <p className="msg err">Set ADMIN_PASSWORD and SESSION_SECRET in .env.local first, then restart the server.</p>}
        <form onSubmit={submit} className="row">
          <label htmlFor="pw">Password</label>
          <input id="pw" className="grow" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button className="btn solid" disabled={busy || !password}>Sign in</button>
        </form>
        {err && <p className="msg err" role="alert">{err}</p>}
        <p className="msg"><a href="/">Back to the shelf</a></p>
      </section>
    </main>
  );
}
