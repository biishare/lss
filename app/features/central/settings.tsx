"use client";

import { useId, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Image from "next/image";
import { apiRequest, listChoices, SchoolApiError, type Schema } from "./client";
import { CommandDialog, DateField, Heading, Paging, RecordList, ResourceState, Select } from "./controls";
import { cents, dateLabel, integer, money, monthLabel, monthName, schoolDay, shiftLabels, statuses, text } from "./format";
import { useRemote } from "./use-remote";
import type { Year } from "./workspace";

type Institution = Schema<"Institution">;
type Catalog = "levels" | "classes" | "rooms" | "groups";
type CatalogRow = Schema<"AcademicLevel"> | Schema<"AcademicClass"> | Schema<"AcademicRoom"> | Schema<"AcademicGroup">;
const catalogLabels = { levels: "Níveis", classes: "Classes", rooms: "Salas", groups: "Turmas" };

const yearNumber = /^[1-9][0-9]{3}$/;

function dateInYear(monthDay: string, year: string) {
  if (!yearNumber.test(year)) return "";
  const [month, dayOfMonth] = monthDay.split("-");
  const lastDay = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  const day = Math.min(Number(dayOfMonth), lastDay);
  return year + "-" + month + "-" + String(day).padStart(2, "0");
}

function calendarMonths(year: string, startsOn: string, endsOn: string) {
  if (!yearNumber.test(year) || !startsOn.startsWith(year + "-") || !endsOn.startsWith(year + "-") || endsOn < startsOn) return [];
  const first = Number(startsOn.slice(5, 7));
  const last = Number(endsOn.slice(5, 7));
  return Array.from({ length: last - first + 1 }, (_, index) => year + "-" + String(first + index).padStart(2, "0"));
}

function BillingMonthsField({ available, selected, emptySelection, change }: {
  available: string[]; selected: string[]; emptySelection: string; change(month: string, checked: boolean): void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const skipped = available.filter(month => !selected.includes(month)).map(monthName);
  const first = selected[0];
  const last = selected.at(-1);
  const summary = first && last
    ? (first === last ? monthLabel(first) : monthName(first) + " a " + monthLabel(last)) +
      " · " + selected.length + (selected.length === 1 ? " mensalidade" : " mensalidades")
    : available.length ? emptySelection : "Indique as datas do ano lectivo para calcular os meses.";

  return <fieldset className="m-0 min-w-0 border-0 p-0">
    <legend className="text-sm font-semibold">Meses das propinas</legend>
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <p className="py-1 text-sm text-slate-700" aria-live="polite">{summary}</p>
      {!!available.length && <Button type="button" size="small" aria-expanded={open} aria-controls={id}
        onClick={() => setOpen(!open)}>{open ? "Ocultar meses" : "Ajustar meses"}</Button>}
    </div>
    {!!selected.length && !!skipped.length && <p className="text-sm text-slate-600">Sem propina em {skipped.join(", ")}.</p>}
    <div id={id} hidden={!open}>
      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
        {available.map(month => <label key={month} className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="billingMonths" value={month} checked={selected.includes(month)}
            onChange={event => change(month, event.target.checked)} />{monthName(month)}
        </label>)}
      </div>
    </div>
  </fieldset>;
}

function CalendarEditor({ year, years, close, saved }: {
  year?: Year; years: Year[]; close(): void; saved(message: string): void;
}) {
  const [number, setNumber] = useState(() => {
    const current = Number(schoolDay().slice(0, 4));
    return String(year?.year ?? Math.min(9999, Math.max(current, ...years.map(record => record.year + 1))));
  });
  const [label, setLabel] = useState(year?.label);
  const [start, setStart] = useState(year?.startsOn);
  const [end, setEnd] = useState(year?.endsOn);
  const [excluded, setExcluded] = useState(() => new Set(
    year ? calendarMonths(String(year.year), year.year + "-01-01", year.year + "-12-31")
      .filter(month => !year.billingMonths.includes(month)).map(month => month.slice(5)) : [],
  ));
  const previous = years.reduce<Year | undefined>((latest, candidate) =>
    candidate.year < Number(number) && (!latest || candidate.year > latest.year) ? candidate : latest, undefined);
  const startsOn = start ?? dateInYear(previous?.startsOn.slice(5) ?? "02-01", number);
  const endsOn = end ?? dateInYear(previous?.endsOn.slice(5) ?? "11-30", number);
  const available = calendarMonths(number, startsOn, endsOn);
  const selected = available.filter(month => !excluded.has(month.slice(5)));
  const dates = yearNumber.test(number) ? { min: number + "-01-01", max: number + "-12-31" } : {};

  function changeYear(value: string) {
    setNumber(value);
    if (yearNumber.test(value)) {
      setStart(current => current ? dateInYear(current.slice(5), value) : current);
      setEnd(current => current ? dateInYear(current.slice(5), value) : current);
    }
  }

  function toggleMonth(competence: string, checked: boolean) {
    const month = competence.slice(5);
    setExcluded(current => {
      const next = new Set(current);
      if (checked) next.delete(month);
      else next.add(month);
      return next;
    });
  }

  return <CommandDialog title={year ? "Editar ano lectivo" : "Novo ano lectivo"} close={close}
    submit={(data, key) => {
      if (!available.length) throw new Error("Indique datas do ano lectivo com o fim igual ou posterior ao início.");
      const billingMonths = data.getAll("billingMonths").map(String);
      if (!billingMonths.length) throw new Error("Seleccione pelo menos um mês para as propinas.");
      const values = { label: text(data, "label"), startsOn: text(data, "startsOn"),
        endsOn: text(data, "endsOn"), billingMonths };
      return year
        ? apiRequest("PATCH", "/api/v1/academic-years/{id}", { params: { id: year.id }, key,
          body: { ...values, revision: year.revision, reason: text(data, "reason") } })
        : apiRequest("POST", "/api/v1/academic-years", { key, body: { ...values, year: integer(data, "year") } });
    }} completed={() => saved("Ano lectivo guardado.")}>
    {!year && <TextField label="Ano" name="year" type="number" value={number} required
      onChange={event => changeYear(event.target.value)} slotProps={{ htmlInput: { min: 1000, max: 9999, step: 1 } }} />}
    <TextField label="Nome do ano lectivo" name="label" value={label ?? (yearNumber.test(number) ? "Ano lectivo " + number : "")}
      onChange={event => setLabel(event.target.value)} required />
    <DateField label="Início do ano lectivo" name="startsOn" value={startsOn} slotProps={{ htmlInput: dates }}
      onChange={event => setStart(event.target.value)} required />
    <DateField label="Fim do ano lectivo" name="endsOn" value={endsOn} slotProps={{ htmlInput: dates }}
      onChange={event => setEnd(event.target.value)} required />
    <BillingMonthsField available={available} selected={selected} change={toggleMonth}
      emptySelection="Seleccione pelo menos um mês." />
    {year && <TextField label="Motivo" name="reason" required />}
  </CommandDialog>;
}

function YearEditor({ year, years, action, close, saved }: {
  year?: Year; years: Year[]; action?: "activate" | "close"; close(): void; saved(message: string): void;
}) {
  if (year && action) {
    const title = action === "activate" ? "Activar ano lectivo" : "Fechar ano lectivo";
    return <CommandDialog title={title} subtitle={year.label} close={close} label={title}
      submit={(data, key) => apiRequest("POST", action === "activate" ? "/api/v1/academic-years/{id}/activate" : "/api/v1/academic-years/{id}/close", {
        params: { id: year.id }, key, body: { revision: year.revision, reason: text(data, "reason") },
      })} completed={() => saved(action === "activate" ? "Ano lectivo activado." : "Ano lectivo fechado.")}>
      <TextField label="Motivo" name="reason" required />
    </CommandDialog>;
  }
  return <CalendarEditor year={year} years={years} close={close} saved={saved} />;
}

const gradeOptions = Array.from({ length: 12 }, (_, index) => index + 1);

function ClassGradeEditor({ year, close, saved }: { year: Year; close(): void; saved(message: string): void }) {
  const levels = useRemote("levels", signal => apiRequest("GET", "/api/v1/levels", { query: { page: 1, limit: 100 }, signal }));
  const availability = useRemote(year.id, signal => apiRequest("GET", "/api/v1/classes/grades", { query: { yearId: year.id }, signal }));
  const [levelId, setLevelId] = useState("");
  const [chosen, setChosen] = useState<number[]>([]);
  const occupied = new Map(availability.value?.items.map(item => [item.grade, item.levelNames]));
  const selected = chosen.filter(grade => !occupied.has(grade));
  const error = levels.error || availability.error;
  const ready = Boolean(levels.value && availability.value && !error);
  const count = selected.length;
  const label = count ? "Adicionar " + count + (count === 1 ? " classe" : " classes") : "Adicionar classes";

  return <CommandDialog title="Adicionar classes" subtitle={year.label} close={close} label={label}
    canSubmit={ready && !!levelId && count > 0}
    submit={async (data, key) => {
      try {
        return await apiRequest("POST", "/api/v1/classes/grades", {
          key, body: { yearId: year.id, levelId: text(data, "levelId"), grades: data.getAll("grades").map(Number) },
        });
      } catch (cause) {
        if (cause instanceof SchoolApiError && cause.status === 409) availability.refresh();
        throw cause;
      }
    }}
    completed={({ items }) => saved(items.length === 1 ? "Classe adicionada." : items.length + " classes adicionadas.")}>
    <ResourceState loading={levels.loading || availability.loading} error={error}
      retry={() => { levels.refresh(); availability.refresh(); }} />
    <Select label="Nível" name="levelId" value={levelId} onChange={event => setLevelId(event.target.value)} required>
      <option value="">Seleccione o nível</option>
      {levels.value?.items.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </Select>
    {ready && <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-2 text-sm font-semibold">Classes</legend>
      <div className="grid grid-cols-3 gap-2">
        {gradeOptions.map(grade => {
          const levelNames = occupied.get(grade);
          const checked = Boolean(levelNames) || selected.includes(grade);
          return <label key={grade} className={"flex min-h-11 min-w-0 items-start gap-1.5 rounded-lg border px-2 py-2 text-sm " +
            (levelNames ? "border-slate-200 bg-slate-50 text-slate-600" : "border-slate-300")}>
            <input type="checkbox" name="grades" value={grade} checked={checked} disabled={Boolean(levelNames) || !levelId}
              className="mt-0.5 h-4 w-4 shrink-0"
              onChange={event => {
                const checked = event.target.checked;
                setChosen(current => checked ? [...current, grade] : current.filter(item => item !== grade));
              }} />
            <span className="min-w-0">
              <span className="block">{grade}.ª classe</span>
              {levelNames && <span className="block break-words text-xs leading-tight">{levelNames.join(" · ")}</span>}
            </span>
          </label>;
        })}
      </div>
    </fieldset>}
  </CommandDialog>;
}

function groupLettersInName(name: string, className: string) {
  const normalize = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
  const label = normalize(name);
  const classPrefix = normalize(className) + " ";
  const letters = label.startsWith(classPrefix) ? label.slice(classPrefix.length) : label.replace(/^turma /, "");
  if (/^[a-z]{1,3}$/.test(letters)) return letters.toUpperCase();
}

function availableGroupLetters(used: Set<string>) {
  const options: string[] = [];
  // A–Z, then AA–AZ, BA–BZ, and so on.
  for (let index = 0; options.length < 26 && index < 26 + 26 ** 2 + 26 ** 3; index += 1) {
    let letters = "";
    for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
      letters = String.fromCharCode(65 + (number - 1) % 26) + letters;
    }
    if (!used.has(letters)) options.push(letters);
  }
  return options;
}

function CatalogEditor({ kind, year, record, close, saved }: {
  kind: Catalog; year?: Year; record?: CatalogRow; close(): void; saved(message: string): void;
}) {
  const segment = { levels: "nível", classes: "classe", rooms: "sala", groups: "turma" }[kind];
  const creatingGroup = kind === "groups" && !record;
  const group = record && "shift" in record ? record : undefined;
  const classes = useRemote(kind === "groups" && year ? year.id : null, signal => listChoices(page =>
    apiRequest("GET", "/api/v1/classes", { query: { yearId: year?.id, page, limit: 100 }, signal })));
  const rooms = useRemote(kind === "groups" ? "rooms" : null, signal =>
    apiRequest("GET", "/api/v1/rooms", { query: { page: 1, limit: 100 }, signal }));
  const room = record && "block" in record ? record : undefined;
  const [roomId, setRoomId] = useState(group?.roomId ?? "");
  const [classId, setClassId] = useState(group?.classId ?? "");
  const [chosenLetters, setChosenLetters] = useState<string>();
  const selectedClass = classes.value?.find(row => row.id === classId);
  const classmates = useRemote(year && selectedClass ? JSON.stringify([year.id, classId]) : null,
    signal => listChoices(page => apiRequest("GET", "/api/v1/groups", { query: { yearId: year?.id, classId, page, limit: 100 }, signal })));
  const usedLetters = new Set(classmates.value?.flatMap(row => {
    const letters = selectedClass && groupLettersInName(row.name, selectedClass.name);
    return letters ? [letters] : [];
  }));
  const options = classmates.value ? availableGroupLetters(usedLetters) : [];
  const existingLetter = (group && selectedClass && groupLettersInName(group.name, selectedClass.name)) || "";
  const letters = chosenLetters ?? (group ? existingLetter : options[0] ?? "");
  const keepingName = group && letters === existingLetter;
  const preview = selectedClass && letters ? selectedClass.name + " " + letters : "";
  const groupName = keepingName ? group.name : preview.length > 160 ? "Turma " + letters : preview;
  const changingLetter = !!selectedClass && !classmates.loading && options.includes(letters);
  const canSaveGroup = !!keepingName || changingLetter;

  async function submit(data: FormData, key: string): Promise<CatalogRow> {
    const name = kind === "groups" ? groupName : text(data, "name");
    if (kind === "levels") return record
      ? apiRequest("PATCH", "/api/v1/levels/{id}", { params: { id: record.id }, key,
        body: { name, revision: record.revision, reason: text(data, "reason") } })
      : apiRequest("POST", "/api/v1/levels", { body: { name }, key });
    if (kind === "classes") return apiRequest("PATCH", "/api/v1/classes/{id}", { params: { id: record!.id }, key,
      body: { name, revision: record!.revision, reason: text(data, "reason") } });
    if (kind === "rooms") {
      const body = { name, block: text(data, "block"), capacity: integer(data, "capacity") };
      return record
        ? apiRequest("PATCH", "/api/v1/rooms/{id}", { params: { id: record.id }, key,
          body: { ...body, revision: record.revision, reason: text(data, "reason") } })
        : apiRequest("POST", "/api/v1/rooms", { body, key });
    }
    const body = { name, roomId: roomId || null, shift: text(data, "shift") as keyof typeof shiftLabels,
      capacity: integer(data, "capacity") };
    try {
      return record
        ? await apiRequest("PATCH", "/api/v1/groups/{id}", { params: { id: record.id }, key,
          body: { ...body, revision: record.revision, reason: text(data, "reason") } })
        : await apiRequest("POST", "/api/v1/groups", { body: { ...body, classId }, key });
    } catch (cause) {
      if (cause instanceof SchoolApiError && cause.issue.code === "CONFLICT") {
        setChosenLetters(undefined);
        classmates.refresh();
      }
      throw cause;
    }
  }

  return <CommandDialog title={(record ? "Editar " : "Criar ") + segment} close={close} submit={submit}
    canSubmit={kind !== "groups" || canSaveGroup} completed={() => saved("Alteração guardada.")}>
    {creatingGroup && <>
      <ResourceState {...classes} retry={classes.refresh} />
      <Select label="Classe" name="classId" value={classId} required onChange={event => {
        setClassId(event.target.value);
        setChosenLetters(undefined);
      }}>
        <option value="">Seleccione uma classe</option>
        {classes.value?.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </Select>
    </>}
    {kind === "groups" ? <>
      {!creatingGroup && <ResourceState {...classes} retry={classes.refresh} />}
      <ResourceState {...classmates} retry={classmates.refresh} />
      <Select label="Turma" name="name" value={letters} disabled={!classmates.value || classmates.loading}
        onChange={event => setChosenLetters(event.target.value)} helperText={groupName || undefined}>
        {group && <option value={existingLetter}>{existingLetter || group.name}</option>}
        {!group && !options.length && <option value="">{classmates.value ? "Sem letras disponíveis" : "Seleccione uma classe"}</option>}
        {options.filter(letter => letter !== existingLetter).map(letter => <option key={letter} value={letter}>{letter}</option>)}
      </Select>
    </> : <TextField label="Nome" name="name" required defaultValue={record?.name ?? ""} />}
    {kind === "rooms" && <TextField label="Bloco" name="block" defaultValue={room?.block ?? ""} />}
    {(kind === "rooms" || kind === "groups") && <TextField label="Capacidade" name="capacity" type="number"
      defaultValue={room?.capacity ?? group?.capacity ?? 30} required />}
    {kind === "groups" && <>
      <ResourceState {...rooms} retry={rooms.refresh} />
      <Select label="Sala (opcional)" name="roomId" value={roomId} onChange={event => setRoomId(event.target.value)}>
        <option value="">Sem sala atribuída</option>
        {group?.roomId && !rooms.value?.items.some(row => row.id === group.roomId) &&
          <option value={group.roomId}>Sala actual</option>}
        {rooms.value?.items.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </Select>
      <Select label="Turno" name="shift" defaultValue={group?.shift ?? "manha"} required>
        {Object.entries(shiftLabels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </Select>
    </>}
    {record && <TextField label="Motivo da alteração" name="reason" required />}
  </CommandDialog>;
}

type Policy = Schema<"FinancePolicy">;

function PolicyEditor({ year, close, saved, policy }: {
  year: Year; close(): void; saved(message: string): void; policy?: Policy;
}) {
  const levels = useRemote("levels", signal => apiRequest("GET", "/api/v1/levels", { query: { page: 1, limit: 100 }, signal }));
  const classes = useRemote(year.id, signal => apiRequest("GET", "/api/v1/classes", { query: { yearId: year.id, page: 1, limit: 100 }, signal }));
  const [levelId, setLevelId] = useState(policy?.levelId ?? "");
  const [classId, setClassId] = useState(policy?.classId ?? "");
  const [chosenMonths, setChosenMonths] = useState(policy?.billingMonths ?? year.billingMonths);
  const selected = year.billingMonths.filter(month => chosenMonths.includes(month));
  const today = schoolDay();
  const dayAfterPrevious = policy
    ? new Date(Date.parse(policy.effectiveOn + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10)
    : year.startsOn;
  const firstDay = dayAfterPrevious > year.startsOn ? dayAfterPrevious : year.startsOn;
  const suggestedDate = today < firstDay ? firstDay : today > year.endsOn ? year.endsOn : today;
  return <CommandDialog title="Guardar vigência de propinas" subtitle={year.label} close={close}
    submit={(data, key) => apiRequest("POST", "/api/v1/finance/policies", { key, body: {
      yearId: year.id, levelId, classId: classId || null, expectedRevision: policy?.revision ?? 0,
      effectiveOn: text(data, "effectiveOn"), registrationCents: cents(data.get("registration")),
      renewalCents: cents(data.get("renewal")), tuitionCents: cents(data.get("tuition")),
      billingMonths: data.getAll("billingMonths").map(String), registrationGraceDays: integer(data, "registrationGraceDays"),
      tuitionDueDay: integer(data, "tuitionDueDay"), reason: text(data, "reason"), penaltyRules: [1, 2].flatMap((number) => {
        const percentage = text(data, "rate" + number);
        const days = text(data, "delay" + number);
        return percentage || days ? [{ afterDays: integer(data, "delay" + number), cumulativeBasisPoints: cents(percentage) }] : [];
      }),
    } })} completed={() => saved("Vigência de propinas guardada.")}>
    <ResourceState {...levels} retry={levels.refresh} />
    <ResourceState {...classes} retry={classes.refresh} />
    <Select label="Nível" name="levelId" required disabled={Boolean(policy)} value={levelId}
      onChange={(event) => { setLevelId(event.target.value); setClassId(""); }}>
      <option value="">Seleccione o nível</option>{levels.value?.items.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </Select>
    <Select label="Classe" name="classId" disabled={Boolean(policy)} value={classId}
      onChange={(event) => setClassId(event.target.value)}>
      <option value="">Todas as classes do nível</option>
      {classes.value?.items.filter(row => row.levelId === levelId).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </Select>
    <DateField label="Data da vigência" name="effectiveOn" defaultValue={suggestedDate} required
      slotProps={{ htmlInput: { min: firstDay, max: year.endsOn } }} />
    <TextField label="Inscrição em MT" name="registration" defaultValue={policy ? amountInput(policy.registrationCents) : ""} required />
    <TextField label="Renovação em MT" name="renewal" defaultValue={policy ? amountInput(policy.renewalCents) : ""} required />
    <TextField label="Propina em MT" name="tuition" defaultValue={policy ? amountInput(policy.tuitionCents) : ""} required />
    <BillingMonthsField available={year.billingMonths} selected={selected} emptySelection="Sem mensalidades nesta vigência."
      change={(month, checked) => setChosenMonths(current => checked ? [...current, month] : current.filter(item => item !== month))} />
    <TextField label="Prazo da inscrição em dias" name="registrationGraceDays" type="number" defaultValue={policy?.registrationGraceDays ?? 0} required />
    <TextField label="Dia de vencimento da propina" name="tuitionDueDay" type="number" defaultValue={policy?.tuitionDueDay ?? 10} required />
    {[1, 2].map((index) => <div key={index} className="grid gap-3 sm:grid-cols-2">
      <TextField label={"Dias de atraso da etapa " + index} name={"delay" + index} type="number"
        defaultValue={policy?.penaltyRules[index - 1]?.afterDays ?? ""} />
      <TextField label={"Multa acumulada (%) da etapa " + index} name={"rate" + index}
        defaultValue={policy?.penaltyRules[index - 1] ? amountInput(policy.penaltyRules[index - 1].cumulativeBasisPoints) : ""} />
    </div>)}
    <TextField label="Motivo da vigência" name="reason" required />
  </CommandDialog>;
}

function amountInput(value: number) {
  return Math.floor(value / 100) + "." + String(value % 100).padStart(2, "0");
}

type Section = "institution" | "years" | "policies" | Catalog;
const sections: [Section, string][] = [
  ["institution", "Instituição"], ["years", "Anos lectivos"], ["levels", "Níveis"], ["classes", "Classes"],
  ["rooms", "Salas"], ["groups", "Turmas"], ["policies", "Propinas"],
];

export function Settings({ institution, year, years, canWrite, refresh }: {
  institution: Institution; year?: Year; years: Year[]; canWrite: boolean; refresh(): void;
}) {
  const [section, setSection] = useState<Section>("institution");
  const [page, setPage] = useState(1);
  const [yearTask, setYearTask] = useState<{ record?: Year; action?: "activate" | "close" }>();
  const [editor, setEditor] = useState<"new" | CatalogRow>();
  const [policy, setPolicy] = useState<"new" | Policy>();
  const [notice, setNotice] = useState("");
  const selectedCatalog = section === "levels" || section === "classes" || section === "rooms" || section === "groups" ? section : null;
  const needsYear = selectedCatalog === "classes" || selectedCatalog === "groups";
  const skip = needsYear && !year;
  const canChangeCatalog = canWrite && !skip && (selectedCatalog !== "classes" || year?.status !== "closed");
  const records = useRemote<{ items: CatalogRow[]; page: number; limit: number; total: number }>(
    selectedCatalog && !skip ? JSON.stringify([selectedCatalog, year?.id, page]) : null,
    (signal) => {
      const query = { page, limit: 12 };
      if (selectedCatalog === "levels") return apiRequest("GET", "/api/v1/levels", { query, signal });
      if (selectedCatalog === "rooms") return apiRequest("GET", "/api/v1/rooms", { query, signal });
      const path = selectedCatalog === "classes" ? "/api/v1/classes" : "/api/v1/groups";
      return apiRequest("GET", path, { query: { ...query, yearId: year?.id }, signal });
    },
  );
  const policies = useRemote(section === "policies" && year ? JSON.stringify([year.id, page]) : null,
    signal => apiRequest("GET", "/api/v1/finance/policies", { query: { yearId: year?.id, page, limit: 12 }, signal }));

  function saved(message: string) {
    const catalogueChanged = Boolean(editor);
    setYearTask(undefined);
    setEditor(undefined);
    setPolicy(undefined);
    setNotice(message);
    if (yearTask) refresh();
    if (catalogueChanged) records.refresh();
    if (policy) policies.refresh();
  }

  return <div className="grid gap-4">
    <Heading title="Configurações escolares" />
    <nav className="lss-action-row" data-edge-to-edge aria-label="Configurações escolares">
      {sections.map(([key, label]) => <Button key={key} variant={section === key ? "contained" : "text"}
        aria-pressed={section === key} onClick={() => { setSection(key); setPage(1); setNotice(""); }}>{label}</Button>)}
    </nav>
    {notice && <Alert severity="success">{notice}</Alert>}
    {section === "institution" && <section className="lss-responsive-card grid gap-4">
      <Heading title={institution.name} detail={[institution.email, institution.phone, institution.address].filter(Boolean).join(" · ")} />
      {institution.logo && <Image unoptimized src={institution.logo.url} width={institution.logo.width} height={institution.logo.height}
        alt={"Logótipo de " + institution.name} className="h-auto max-h-24 w-auto max-w-44 object-contain" />}
      <p className="text-sm text-slate-600">Moeda {institution.currency} · Fuso horário {institution.timeZone}</p>
    </section>}
    {section === "years" && <section className="lss-responsive-card grid gap-4">
      <Heading title="Anos lectivos" action={canWrite && <Button variant="contained" onClick={() => setYearTask({})}>Novo ano lectivo</Button>} />
      <RecordList rows={years} empty="Ainda não há anos lectivos." render={row => <>
        <div><strong>{row.label}</strong><p className="text-sm text-slate-600">
          {statuses[row.status]} · {dateLabel(row.startsOn)} a {dateLabel(row.endsOn)}</p></div>
        {canWrite && row.status !== "closed" && <div className="flex flex-wrap gap-2">
          <Button onClick={() => setYearTask({ record: row })}>Editar</Button>
          {row.status === "preparing" && <Button onClick={() => setYearTask({ record: row, action: "activate" })}>Activar</Button>}
          {row.status === "active" && <Button onClick={() => setYearTask({ record: row, action: "close" })}>Fechar ano</Button>}
        </div>}
      </>} />
    </section>}
    {selectedCatalog && <section className="lss-responsive-card grid gap-4">
      <Heading title={catalogLabels[selectedCatalog]} action={canChangeCatalog &&
        <Button variant="contained" onClick={() => setEditor("new")}>
          {selectedCatalog === "classes" ? "Adicionar classes" : "Criar"}
        </Button>} />
      {skip && <p className="text-sm text-slate-600">Seleccione ou crie um ano lectivo.</p>}
      <ResourceState {...records} retry={records.refresh} />
      {records.value && <>
        <RecordList rows={records.value.items} empty="Sem registos nesta área." render={row => <>
          <div><strong>{row.name}</strong>
            {"capacity" in row && <p className="text-sm text-slate-600">{row.capacity} lugares
              {"shift" in row ? " · " + shiftLabels[row.shift] : "block" in row && row.block ? " · " + row.block : ""}
            </p>}
          </div>
          {canChangeCatalog && <Button onClick={() => setEditor(row)}>Editar</Button>}
        </>} />
        <Paging {...records.value} change={setPage} />
      </>}
    </section>}
    {section === "policies" && <section className="lss-responsive-card grid gap-4">
      <Heading title="Propinas e inscrição" action={canWrite && year && year.status !== "closed" &&
        <Button variant="contained" onClick={() => setPolicy("new")}>Nova vigência</Button>} />
      {!year && <p className="text-sm text-slate-600">Seleccione ou crie um ano lectivo.</p>}
      <ResourceState {...policies} retry={policies.refresh} />
      {policies.value && <>
        <RecordList rows={policies.value.items} empty="Sem preços configurados para este ano." render={row => <>
          <div><strong>Propina {money(row.tuitionCents)}</strong><p className="text-sm text-slate-600">
            Inscrição {money(row.registrationCents)} · Renovação {money(row.renewalCents)} · Vigência {dateLabel(row.effectiveOn)}</p></div>
          {canWrite && year && year.status !== "closed" && row.effectiveOn < year.endsOn &&
            <Button onClick={() => setPolicy(row)}>Alterar vigência</Button>}
        </>} />
        <Paging {...policies.value} change={setPage} />
      </>}
    </section>}
    {yearTask && <YearEditor year={yearTask.record} years={years} action={yearTask.action} saved={saved} close={() => setYearTask(undefined)} />}
    {selectedCatalog && editor && (selectedCatalog === "classes" && editor === "new"
      ? year && <ClassGradeEditor year={year} saved={saved} close={() => setEditor(undefined)} />
      : <CatalogEditor kind={selectedCatalog} year={year}
        record={editor === "new" ? undefined : editor} saved={saved} close={() => setEditor(undefined)} />)}
    {policy && year && <PolicyEditor year={year} policy={policy === "new" ? undefined : policy}
      saved={saved} close={() => setPolicy(undefined)} />}
  </div>;
}
