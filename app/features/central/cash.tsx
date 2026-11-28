"use client";

import { useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { TaskSurface } from "../../components/task-surface";
import { apiRequest, type Schema } from "./client";
import { CommandDialog, Heading, Paging, RecordList, ResourceState, Select } from "./controls";
import { cents, dateLabel, methods, money, statuses, text } from "./format";
import { useRemote } from "./use-remote";

type CashSession = Schema<"CashSession">;

const cashClock = new Intl.DateTimeFormat("pt-MZ", {
  timeZone: "Africa/Maputo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

function sessionLabel(session: CashSession) {
  const opened = cashClock.format(new Date(session.openedAt));
  return session.close ? cashClock.formatRange(new Date(session.openedAt), new Date(session.close.recordedAt)) : opened;
}

function TotalsByMethod({ session }: { session: CashSession }) {
  if (!session.totals.methods.length) return null;
  return <div className="grid gap-1 text-sm">
    <p className="font-semibold">Totais líquidos por meio</p>
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
      {session.totals.methods.map(row => <div key={row.method} className="contents">
        <dt>{methods[row.method]}</dt><dd className="text-right">{money(row.netCents)}</dd>
      </div>)}
    </dl>
  </div>;
}

function CountCash({ session, close }: { session: CashSession; close(): void }) {
  const [counted, setCounted] = useState("");
  let difference: number | undefined;
  let invalid = false;
  if (counted.trim()) {
    try {
      const value = cents(counted) - session.totals.expectedCashCents;
      if (Number.isSafeInteger(value)) difference = value;
      else invalid = true;
    } catch { invalid = true; }
  }
  return <TaskSurface title="Conferir numerário" subtitle={sessionLabel(session)} onClose={close}
    actions={cancel => <Button onClick={cancel}>Fechar</Button>}>
    <div className="grid gap-3">
      <p>Numerário esperado <strong>{money(session.totals.expectedCashCents)}</strong></p>
      <TextField label="Numerário contado em MT" value={counted} onChange={event => setCounted(event.target.value)}
        slotProps={{ htmlInput: { inputMode: "decimal" } }} error={invalid}
        helperText={invalid ? "Indique um valor válido em MT." : undefined} />
      <div role="status">{difference !== undefined && <p>Diferença <strong>{money(difference)}</strong></p>}</div>
    </div>
  </TaskSurface>;
}

function Movements({ session, close }: { session: CashSession; close(): void }) {
  const [page, setPage] = useState(1);
  const [stage, setStage] = useState<"all" | "closure" | "after-close">("all");
  const details = useRemote(JSON.stringify([session.id, page, stage]), signal => apiRequest("GET", "/api/v1/cash-sessions/{id}/movements", {
    params: { id: session.id }, query: { page, limit: 20, stage }, signal,
  }));
  return <TaskSurface title="Movimentos do caixa" subtitle={sessionLabel(session)} onClose={close} mobile="full-screen" maxWidth="md"
    actions={(cancel) => <Button onClick={cancel}>Fechar</Button>}>
    <div className="grid gap-3">
      {session.close && <div className="flex flex-wrap gap-3 text-sm">
        <span>Contado <strong>{money(session.close.countedCents)}</strong></span>
        <span>Diferença <strong>{money(session.close.differenceCents)}</strong></span>
      </div>}
      <TotalsByMethod session={session} />
      <Select label="Movimentos" value={stage} onChange={event => { setStage(event.target.value as typeof stage); setPage(1); }}>
        <option value="all">Todos</option><option value="closure">Até ao fecho</option><option value="after-close">Após o fecho</option>
      </Select>
      <ResourceState {...details} retry={details.refresh} />
      {details.value && <>
        <RecordList rows={details.value.items} empty="Sem movimentos neste período."
          render={row => <>
            <div><strong>{statuses[row.kind] ?? row.kind}</strong>
              <p className="text-sm text-slate-600">{dateLabel(row.effectiveOn)} · {methods[row.method]} · {row.actor.name}</p>
              <p className="text-sm">{row.reason}</p></div><strong>{money(row.amountCents)}</strong>
          </>} />
        <Paging {...details.value} change={setPage} />
      </>}
    </div>
  </TaskSurface>;
}

export function CashDesk({ canWrite }: { canWrite: boolean }) {
  const [page, setPage] = useState(1);
  const [task, setTask] = useState<"open" | "close" | "count">();
  const [selected, setSelected] = useState<CashSession>();
  const [notice, setNotice] = useState("");
  const current = useRemote("active", signal => apiRequest("GET", "/api/v1/cash-sessions/active", { signal }));
  const sessions = useRemote(String(page), signal => apiRequest("GET", "/api/v1/cash-sessions", { query: { page, limit: 12 }, signal }));
  const active = current.value?.session;
  const done = (message: string) => {
    setTask(undefined);
    setNotice(message);
    current.refresh();
    sessions.refresh();
  };

  return <section className="grid gap-3">
    <div className="lss-responsive-card grid gap-3">
      <Heading title="Caixa" />
      {notice && <Alert severity="success">{notice}</Alert>}
      <ResourceState {...current} retry={current.refresh} />
      {current.value && (active
        ? <div>
          <p className="text-sm text-slate-600">Aberto desde {sessionLabel(active)}</p>
          <p><strong>{money(active.totals.expectedCashCents)}</strong> esperado em numerário</p>
        </div>
        : <div className="flex flex-wrap items-center gap-3"><p className="text-sm">Sem caixa aberto.</p>
          {canWrite && <Button variant="contained" onClick={() => setTask("open")}>Abrir caixa</Button>}</div>)}
    </div>
    {active && <div className="lss-action-row" data-edge-to-edge role="group" aria-label="Acções de caixa">
        <Button variant="outlined" onClick={() => setSelected(active)}>Ver movimentos</Button>
        <Button variant="outlined" onClick={() => setTask("count")}>Conferir numerário</Button>
        {canWrite && <Button variant="contained" onClick={() => setTask("close")}>Fechar caixa</Button>}
    </div>}
    <section className="lss-responsive-card grid gap-3">
      <Heading title="Histórico do caixa" />
      <ResourceState {...sessions} retry={sessions.refresh} />
      {sessions.value && <>
        <RecordList rows={sessions.value.items} empty="Ainda não há sessões registadas." render={row => <>
          <div><strong>{sessionLabel(row)}</strong><p className="text-sm text-slate-600">{statuses[row.status]} · {row.openedBy.name}</p></div>
          <Button onClick={() => setSelected(row)}>Consultar movimentos</Button>
        </>} />
        <Paging {...sessions.value} change={setPage} />
      </>}
    </section>
    {task === "open" && <CommandDialog title="Abrir caixa" close={() => setTask(undefined)} label="Abrir caixa"
      submit={(data, key) => apiRequest("POST", "/api/v1/cash-sessions", { body: { openingCents: cents(data.get("amount")) }, key })}
      completed={() => done("Caixa aberto.")}>
      <TextField label="Fundo de abertura em MT" name="amount" defaultValue="0" required />
    </CommandDialog>}
    {task === "count" && active && <CountCash session={active} close={() => setTask(undefined)} />}
    {task === "close" && active && <CommandDialog title="Fechar caixa" subtitle={sessionLabel(active)}
      close={() => setTask(undefined)} label="Confirmar fecho"
      submit={(data, key) => apiRequest("POST", "/api/v1/cash-sessions/{id}/close", { params: { id: active.id }, key, body: {
        revision: active.revision, countedCents: cents(data.get("counted")), reason: text(data, "reason") || null,
      } })} completed={() => done("Fecho registado.")}>
      <TotalsByMethod session={active} />
      <p>Numerário esperado <strong>{money(active.totals.expectedCashCents)}</strong></p>
      <TextField label="Numerário contado em MT" name="counted" required />
      <TextField label="Motivo da diferença" name="reason" />
    </CommandDialog>}
    {selected && <Movements session={selected} close={() => setSelected(undefined)} />}
  </section>;
}
