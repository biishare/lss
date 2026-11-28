"use client";

import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Image from "next/image";
import { TaskSurface } from "../../components/task-surface";
import { apiRequest, type Schema } from "./client";
import { ResourceState } from "./controls";
import { dateLabel, methods, money, monthName } from "./format";
import { useRemote } from "./use-remote";

function receiptPeriod(line: Schema<"FinanceLine">) {
  if (line.kind === "registration") return `Ano lectivo ${line.academicYear}`;
  const month = monthName(line.competence);
  return month === line.competence ? month : `${month} de ${line.competence.slice(0, 4)}`;
}

export function Receipt({ id, initial, year, close }: {
  id: string; initial?: Schema<"FinanceReceipt">; year?: Schema<"AcademicYear">; close(): void;
}) {
  const stored = useRemote(initial ? null : id, (signal) =>
    apiRequest("GET", "/api/v1/finance/receipts/{id}", { params: { id }, signal }));
  const receipt = initial ?? stored.value;
  const missingYearIds = [...new Set(receipt?.lines
    .filter(line => line.kind === "tuition" && line.yearId !== year?.id)
    .map(line => line.yearId))].sort();
  const calendars = useRemote(missingYearIds.length ? JSON.stringify(missingYearIds) : null, (signal) =>
    Promise.all(missingYearIds.map(yearId =>
      apiRequest("GET", "/api/v1/academic-years/{id}", { params: { id: yearId }, signal }))));
  const monthsByYear = new Map(
    [...(calendars.value ?? []), ...(year ? [year] : [])].map(entry => [entry.id, [...entry.billingMonths].sort()]),
  );
  const contacts = receipt && [receipt.institution.address, receipt.institution.phone, receipt.institution.email].filter(Boolean).join(" · ");

  return <TaskSurface title="Recibo" onClose={close} mobile="full-screen" maxWidth="md"
    actions={(cancel) => <><Button onClick={cancel}>Fechar</Button>
      {receipt && <Button variant="contained" disabled={calendars.loading} onClick={() => window.print()}>Imprimir / Guardar PDF</Button>}</>}>
    <ResourceState {...stored} retry={stored.refresh} />
    <ResourceState {...calendars} retry={calendars.refresh} />
    {receipt && <article className="lss-print-target lss-payment-receipt">
      {receipt.status === "cancelled" && <Alert severity="warning">Recibo anulado.</Alert>}
      <header className="lss-receipt-heading">
        {receipt.institution.logoUrl && <Image unoptimized loading="eager" src={receipt.institution.logoUrl}
          width={104} height={80} alt={"Logótipo de " + receipt.institution.name} className="lss-receipt-logo" />}
        <p className="lss-receipt-school">{receipt.institution.name}</p>
        {contacts && <p className="lss-receipt-secondary">{contacts}</p>}
        <h3>Recibo de pagamento</h3>
        <p className="lss-receipt-number">{receipt.number}</p>
      </header>
      <dl className="lss-receipt-details">
        <div><dt>Aluno</dt><dd>{receipt.student.name}</dd></div>
        <div><dt>Data do pagamento</dt><dd><time dateTime={receipt.effectiveOn}>{dateLabel(receipt.effectiveOn)}</time></dd></div>
        {receipt.student.permanentNumber && <div><dt>N.º do aluno no sistema</dt><dd>{receipt.student.permanentNumber}</dd></div>}
        <div className="lss-receipt-attendant"><dt>Atendido por</dt><dd>{receipt.employee.name}</dd></div>
      </dl>
      {receipt.lines.length > 0 ? <table className="lss-receipt-items">
        <thead><tr><th scope="col">Descrição</th><th scope="col">Valor</th></tr></thead>
        <tbody>{receipt.lines.map(line => {
          const monthIndex = line.kind === "tuition" ? monthsByYear.get(line.yearId)?.indexOf(line.competence) ?? -1 : -1;
          const label = monthIndex >= 0 ? `${monthIndex + 1}.ª mensalidade` : line.label;
          const period = receiptPeriod(line);
          return <tr key={line.chargeId}>
            <td><strong>{label}</strong>{period && <span className="lss-receipt-secondary">{period}</span>}</td>
            <td className="lss-receipt-amount">{money(line.principalCents + line.penaltyCents)}</td>
          </tr>;
        })}</tbody>
      </table> : <p className="lss-receipt-empty lss-receipt-secondary">O valor ficou em crédito.</p>}
      <footer className="lss-receipt-summary">
        <dl>
          <div className="lss-receipt-total"><dt>Total recebido</dt><dd className="lss-receipt-amount">{money(receipt.amountCents)}</dd></div>
          {receipt.creditCents > 0 && <div className="lss-receipt-credit">
            <dt>Crédito deste recebimento</dt><dd className="lss-receipt-amount">{money(receipt.creditCents)}</dd>
          </div>}
        </dl>
        <p className="lss-receipt-payment-method lss-receipt-secondary">Meio de pagamento · {methods[receipt.method]}</p>
        {receipt.reference && <p className="lss-receipt-payment-method lss-receipt-secondary">Referência · {receipt.reference}</p>}
      </footer>
    </article>}
  </TaskSurface>;
}
