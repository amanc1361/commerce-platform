"use client";

import { useState, type FormEvent } from "react";
import { storefrontAuth } from "@/lib/api";

export function PasswordForm({ destination }: { destination: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const session = await storefrontAuth.passwordLogin(String(form.get("username")), String(form.get("password")));
      sessionStorage.setItem("commerce_access", session.access_token);
      location.assign(destination);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ورود انجام نشد.");
      setBusy(false);
    }
  }
  return <form className="otp-card" onSubmit={submit} aria-busy={busy}>
    <label htmlFor="username">نام کاربری</label>
    <input id="username" name="username" dir="ltr" autoComplete="username" required maxLength={64}/>
    <label htmlFor="password">رمز عبور</label>
    <input id="password" name="password" type="password" dir="ltr" autoComplete="current-password" required/>
    <button className="otp-submit" type="submit" disabled={busy}>{busy ? "در حال ورود…" : "ورود به پنل"}</button>
    {message && <p className="otp-feedback" data-error role="alert">{message}</p>}
  </form>;
}
