"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import Image from "next/image";
import { institutionLogoText, institutionName } from "../lib/workspace-navigation";

export function EntryLogo({ url, text = institutionLogoText }: { url?: string; text?: string }) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) return <Image unoptimized src={url} alt="" width={56} height={56} loading="eager"
    className="size-14 object-contain" onError={() => setFailed(true)} />;
  return <span className="grid size-14 place-items-center rounded-lg bg-[#e9f6f3] text-lg font-bold text-[#185c54]">{text}</span>;
}

export function EntryForm({
  enter, schoolName = institutionName, logoText, logo, emailEntry = false,
  initialError = "", recovery,
}: {
  enter(user: string, password: string): Promise<string | void>;
  schoolName?: string;
  logoText?: string;
  logo?: ReactNode;
  emailEntry?: boolean;
  initialError?: string;
  recovery?: ReactNode;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const passwordId = useId();
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const visibilityLabel = visible ? "Ocultar palavra-passe" : "Mostrar palavra-passe";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) {
      setError(emailEntry ? "Preencha o e-mail e a palavra-passe." : "Preencha o utilizador e a palavra-passe.");
      return;
    }
    setError("");
    setVisible(false);
    setBusy(true);
    try {
      const message = await enter(username.trim(), password);
      if (message) setError(message);
    } catch {
      setError("Não foi possível entrar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-slate-50 px-4 py-10 text-slate-950">
      <section aria-labelledby="entry-title" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div aria-hidden="true" className="mb-6 size-14">{logo ?? <EntryLogo text={logoText} />}</div>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#185c54]">{schoolName}</p>
        <h1 id="entry-title" className="mt-3 text-2xl font-bold">Entrar</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">Matrículas, pagamentos e acompanhamento da escola.</p>
        <form onSubmit={submit} className="mt-7 grid gap-5" aria-busy={busy}>
          <TextField label={emailEntry ? "E-mail" : "Utilizador"} name="username" value={username}
            type={emailEntry ? "email" : "text"} onChange={(event) => { setUsername(event.target.value); setError(""); }}
            autoComplete="username" autoCapitalize="none" spellCheck={false} required fullWidth size="medium" error={Boolean(error)} />
          <TextField id={passwordId} label="Palavra-passe" name="password" type={visible ? "text" : "password"} value={password}
            onChange={(event) => { setPassword(event.target.value); setError(""); }}
            autoComplete="current-password" required fullWidth size="medium" error={Boolean(error)}
            slotProps={{
              htmlInput: { autoCapitalize: "none", autoCorrect: "off", spellCheck: false },
              input: { endAdornment: <InputAdornment position="end">
                <IconButton type="button" edge="end" size="small" aria-label={visibilityLabel} aria-controls={passwordId}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => setVisible((shown) => !shown)}
                  sx={{ color: "text.secondary" }}>
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    {visible ? <>
                      <path d="M3 3l18 18M10.6 5.2a9.7 9.7 0 0 1 1.4-.1c5.5 0 9 6.9 9 6.9a15.2 15.2 0 0 1-2.5 3.3M6.4 6.4A16.7 16.7 0 0 0 3 12s3.5 6.9 9 6.9c1.6 0 3-.6 4.2-1.3" />
                      <path d="M10 10a2.8 2.8 0 0 0 4 4" />
                    </> : <>
                      <path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7Z" />
                      <circle cx="12" cy="12" r="2.8" />
                    </>}
                  </svg>
                </IconButton>
              </InputAdornment> },
            }} />
          {error && <Alert severity="error">{error}</Alert>}
          <Button type="submit" variant="contained" fullWidth disabled={busy}
            startIcon={busy ? <CircularProgress size={16} color="inherit" aria-hidden="true" /> : undefined}>
            {busy ? "A entrar…" : "Entrar"}
          </Button>
        </form>
        <div className="mt-7 border-t border-slate-100 pt-5 text-sm leading-6 text-slate-500">
          {recovery ?? "Para recuperar o acesso, contacte a administração da escola."}
        </div>
      </section>
    </main>
  );
}
