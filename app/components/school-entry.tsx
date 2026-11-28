import { Suspense } from "react";
import { CentralEntry } from "../features/central/entry";
import { decode, type Schema } from "../features/central/client";
import { readSchoolSession } from "../features/central/session";
import { demoMode, upstream } from "../features/central/upstream";
import { EntryLogo } from "./entry-form";

async function SchoolLogo() {
  let url: string | undefined;
  try {
    const response = await upstream("/api/v1/institution/branding", { signal: AbortSignal.timeout(4_000) });
    const { logoUrl } = await decode<Schema<"InstitutionBranding">>(response);
    if (logoUrl?.startsWith("https://")) url = logoUrl;
  } catch { /* Branding must not prevent entry. */ }
  return <EntryLogo url={url} />;
}

export async function SchoolEntry({ expired = false }: { expired?: boolean }) {
  if (demoMode()) {
    const { WorkspaceEntry } = await import("./workspace-entry");
    return <WorkspaceEntry />;
  }

  const session = await readSchoolSession();
  const notice = session.kind === "refused" ? "Use uma conta da Secretaria ou do Director."
    : session.kind === "unavailable" ? "A sessão não pôde ser verificada. Tente novamente."
    : expired || session.kind === "expired" ? "A sessão expirou. Entre novamente." : undefined;
  if (session.kind === "school") return <CentralEntry actor={session.actor} />;
  return <CentralEntry notice={notice} logo={<Suspense><SchoolLogo /></Suspense>} />;
}
