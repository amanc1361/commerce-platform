"use client";

import { useState } from "react";
import { KeyRound, MessageSquareText } from "lucide-react";
import { PasswordForm } from "@/components/password-form";
import { OTPForm } from "@/components/otp-form";
import styles from "./login.module.css";

export function LoginMethods({ destination }: { destination: string }) {
  const [sms, setSms] = useState(false);
  return <>
    <div className={styles.methods} role="group" aria-label="روش ورود">
      <button type="button" aria-pressed={!sms} onClick={() => setSms(false)}><KeyRound size={16}/>رمز عبور</button>
      <button type="button" aria-pressed={sms} onClick={() => setSms(true)}><MessageSquareText size={16}/>پیامک</button>
    </div>
    <div hidden={sms}><PasswordForm destination={destination}/></div>
    <div hidden={!sms}><OTPForm redirectTo={destination}/></div>
  </>;
}
