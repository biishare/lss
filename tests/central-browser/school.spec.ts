import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

const appOrigin = "http://127.0.0.1:3108";
const apiOrigin = "http://127.0.0.1:4108";
const password = process.env.LSS_TEST_PASSWORD!;
const schoolDay = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Maputo" }).format(new Date());

test.beforeEach(async ({ page }) => {
  await page.route("https://assets.lss.example.test/entry-logo.svg", route => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><circle cx="28" cy="28" r="24" fill="#185c54"/></svg>',
  }));
});

async function enter(page: Page, email: string) {
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

async function actionRowLayout(row: Locator) {
  return row.evaluate(element => {
    const { left, right } = element.getBoundingClientRect();
    const buttons = Array.from(element.querySelectorAll("button"), button => button.getBoundingClientRect());
    return {
      left, right,
      viewportWidth: document.documentElement.clientWidth,
      pageWidth: document.documentElement.scrollWidth,
      firstButtonLeft: buttons[0].left,
      lastButtonRight: buttons[buttons.length - 1].right,
      lines: new Set(buttons.map(button => Math.round(button.top))).size,
      scrollLeft: element.scrollLeft,
      scrollbarWidth: getComputedStyle(element).scrollbarWidth,
      insideCard: Boolean(element.closest(".lss-responsive-card")),
    };
  });
}

test("Secretaria confirma matrícula, recupera um pagamento com resposta perdida e confere o caixa", async ({ page }, info) => {
  const prematureReads: string[] = [];
  const record = (request: { url(): string }) => {
    if (request.url().includes("/api/v1/")) prematureReads.push(request.url());
  };
  page.on("request", record);
  await page.goto("/students");
  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
  expect(prematureReads).toEqual([]);
  page.off("request", record);

  const readiness = await page.request.get("/api/health/ready");
  expect(readiness.status()).toBe(200);
  expect(await readiness.json()).toEqual({ status: "ready" });

  await enter(page, "secretaria@example.test");
  await expect(page.getByRole("heading", { level: 2, name: "Alunos e turmas" })).toBeVisible();
  await page.getByRole("button", { name: "Novo aluno", exact: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("Nome completo").fill("Aluno sintético da integração");
  await editor.getByLabel("Nome do encarregado").fill("Encarregado de teste");
  await editor.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Ficha do aluno guardada.")).toBeVisible();
  await page.getByRole("button", { name: "Nova matrícula", exact: true }).click();
  await editor.getByRole("combobox", { name: /^Turma/ }).selectOption({ label: "Turma de teste" });
  await editor.getByLabel("Data efectiva").fill(schoolDay());
  await editor.getByLabel("Primeira propina").selectOption(schoolDay().slice(0, 7));
  await expect(editor.getByLabel("Primeira propina").locator("option:checked")).toHaveText(/^[\p{L}]+ de \d{4}$/u);
  await editor.getByRole("button", { name: "Consultar prévia", exact: true }).click();
  await expect(editor.getByText(/Vagas disponíveis/)).toBeVisible();
  await expect(editor.getByText(/Meses das propinas/)).toBeVisible();
  await editor.getByRole("button", { name: "Confirmar matrícula", exact: true }).click();
  await expect(page.getByText("Matrícula guardada.")).toBeVisible();
  await expect(page.getByText(/MAT-/)).toBeVisible();

  await page.getByRole("button", { name: "Ver pagamentos", exact: true }).click();
  await expect(page).toHaveURL(/\/payments\?/);
  await page.getByRole("button", { name: "Registar benefício", exact: true }).click();
  await expect(editor.getByLabel("Mês inicial do benefício")).toHaveValue(schoolDay().slice(0, 4) + "-01");
  await expect(editor.getByLabel("Mês final do benefício")).toHaveValue(schoolDay().slice(0, 4) + "-12");
  await editor.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.getByRole("button", { name: "Registar pagamento", exact: true }).click();
  await editor.getByLabel("Valor em MT").fill("250,50");
  await editor.getByLabel("Manter o valor como crédito").check();
  await editor.getByRole("button", { name: "Consultar prévia", exact: true }).click();
  await expect(editor.getByText("250,50 MT", { exact: true }).first()).toBeVisible();

  let committed = false;
  await page.route("**/api/v1/finance/payments", async (route) => {
    if (route.request().method() !== "POST" || committed) return route.continue();
    const response = await route.fetch();
    expect(response.status()).toBe(201);
    committed = true;
    await route.abort("failed");
  });
  await editor.getByRole("button", { name: "Confirmar pagamento", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recibo", exact: true })).toBeVisible();
  expect(committed).toBe(true);
  await expect(editor.getByText(/RC-/).first()).toBeVisible();
  await expect(editor.getByText("Crédito deste recebimento", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Fechar", exact: true }).click();

  const id = new URL(page.url()).searchParams.get("student");
  const reply = await page.request.get("/api/v1/finance/payments?studentId=" + id);
  expect(reply.status()).toBe(200);
  const payments = await reply.json();
  expect(payments.total).toBe(1);
  expect(payments.items[0].amountCents).toBe(25050);
  await page.reload();
  await expect(page.getByText("Aluno sintético da integração").first()).toBeVisible();
  await page.getByRole("button", { name: "Relatórios", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Recebimentos", exact: true })).toBeVisible();
  await expect(page.getByText("1 registo · Total 250,50 MT")).toBeVisible();
  await page.screenshot({ path: info.outputPath("relatorio.png") });
  await page.getByRole("button", { name: "Caixa", exact: true }).click();
  await expect(page.getByText(/esperado em numerário/)).toBeVisible();
  const cashActions = page.getByRole("group", { name: "Acções de caixa" });
  await expect(cashActions.getByRole("button", { name: "Ver movimentos" })).toBeVisible();
  await expect(cashActions.getByRole("button", { name: "Registar movimento" })).toHaveCount(0);

  await page.getByRole("button", { name: "Pagamentos", exact: true }).first().click();
  await page.getByRole("button", { name: "Voltar à planilha" }).click();
  await page.getByRole("combobox", { name: "Classe", exact: true }).selectOption({ label: "Classe de teste" });
  await page.getByRole("combobox", { name: "Turma", exact: true }).selectOption({ label: "Turma de teste" });
  const sheet = page.getByRole("region", { name: "Grelha de propinas" });
  const student = sheet.getByRole("row", { name: /Aluno sintético da integração/ });
  await expect(student).toBeVisible();
  await expect(sheet.getByRole("columnheader")).toHaveCount(5);
  await page.getByRole("button", { name: "Trimestre", exact: true }).click();
  await expect(sheet.getByRole("columnheader")).toHaveCount(7);
  await page.getByRole("button", { name: "Ano", exact: true }).click();
  await expect(sheet.getByRole("columnheader")).toHaveCount(16);
  const month = new Intl.DateTimeFormat("pt-MZ", { month: "long", timeZone: "UTC" })
    .format(new Date(schoolDay() + "T00:00:00Z"));
  const cell = student.getByRole("button", { name: new RegExp("Propina de " + month, "i") });
  await cell.click();
  await expect(editor.getByText("250,50 MT", { exact: true }).first()).toBeVisible();
  await editor.getByRole("button", { name: "Registar pagamento", exact: true }).click();
  await expect(editor.getByLabel("Valor em MT")).toHaveValue("250.50");
  await expect(editor.getByRole("checkbox", { name: /Propina/ })).toBeChecked();
  await editor.getByRole("button", { name: "Consultar prévia", exact: true }).click();
  await editor.getByRole("button", { name: "Confirmar pagamento", exact: true }).click();
  await expect(editor.getByRole("heading", { name: "Recibo", exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(cell).toHaveText("Pago");
  await expect(page.getByRole("button", { name: "Ano", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: info.outputPath("planilha-anual.png"), animations: "disabled" });
  await student.getByRole("button", { name: "Aluno sintético da integração", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Aluno sintético da integração", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Voltar à planilha" }).click();
  await expect(cell).toHaveText("Pago");
  await expect(page.getByRole("button", { name: "Ano", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Relatórios", exact: true }).first().click();
  const closeCash = cashActions.getByRole("button", { name: "Fechar caixa", exact: true });
  await expect(closeCash).toBeVisible();
  await cashActions.getByRole("button", { name: "Conferir numerário" }).click();
  await expect(editor.getByText("501,00 MT", { exact: true })).toBeVisible();
  await editor.getByLabel("Numerário contado em MT").fill("501,00");
  await expect(editor.getByText("0,00 MT", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(page.getByText(/esperado em numerário/)).toBeVisible();
  await closeCash.click();
  await editor.getByLabel("Numerário contado em MT").fill("501,00");
  await editor.getByRole("button", { name: "Confirmar fecho", exact: true }).click();
  await expect(page.getByText("Fecho registado.")).toBeVisible();
  await expect(page.getByText("Sem caixa aberto.")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Abrir menu" }).click();
  await page.getByRole("dialog", { name: "Navegação" })
    .getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
  expect((await page.request.get("/api/v1/students")).status()).toBe(401);
});

test("Entrada móvel mostra o logótipo público e permite mostrar e ocultar a palavra-passe", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const entry = page.getByRole("region", { name: "Entrar", exact: true });
  await expect(entry.getByRole("heading", { name: "Entrar", exact: true })).toBeVisible();
  const logo = entry.locator("img");
  await expect(logo).toHaveAttribute("src", "https://assets.lss.example.test/entry-logo.svg");
  await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(56);
  const field = entry.getByLabel(/^Palavra-passe(?:\s*\*)?$/);
  await field.fill("Palavra-passe fictícia");
  await expect(field).toHaveAttribute("type", "password");
  await entry.getByRole("button", { name: "Mostrar palavra-passe" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveValue("Palavra-passe fictícia");
  await expect(field).toBeFocused();
  await entry.getByRole("button", { name: "Ocultar palavra-passe" }).press("Enter");
  await expect(field).toHaveAttribute("type", "password");
  await expect(field).toHaveValue("Palavra-passe fictícia");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("Director acede no telemóvel e o servidor recusa a escrita", async ({ page, request }, info) => {
  await page.route("**/api/v1/institution", async route => {
    const response = await route.fetch();
    const institution = await response.json();
    await route.fulfill({ response, json: { ...institution, logo: { url: "/favicon.ico" } } });
  });
  await page.goto("/students");
  await enter(page, "director@example.test");
  await expect(page.getByRole("heading", { level: 2, name: "Alunos e turmas" })).toBeVisible();
  const topbarLogo = page.getByRole("banner").locator("img");
  await expect(topbarLogo).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(topbarLogo).toBeHidden();
  await expect(page.getByRole("button", { name: "Novo aluno", exact: true })).toHaveCount(0);
  expect((await page.request.post("/api/v1/students", {
    headers: { Origin: appOrigin, "Idempotency-Key": "director-write-denied" },
    data: { fullName: "Tentativa de escrita do Director" },
  })).status()).toBe(403);
  expect((await page.request.get("/api/v1/admin/users")).status()).toBe(404);
  const before = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(before).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("director-mobile.png") });
  await page.getByRole("button", { name: "Abrir menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Navegação" });
  await expect(drawer.locator('img[src="/favicon.ico"]')).toBeVisible();
  await expect(drawer.getByRole("heading", { name: "Liceu São Silvestre" })).toBeVisible();
  await drawer.getByRole("button", { name: "Pagamentos", exact: true }).click();
  await page.getByRole("combobox", { name: "Classe", exact: true }).selectOption({ label: "Classe de teste" });
  await page.getByRole("combobox", { name: "Turma", exact: true }).selectOption({ label: "Turma de teste" });
  const sheet = page.getByRole("region", { name: "Grelha de propinas" });
  const paid = sheet.getByRole("button", { name: /Propina de .+, Pago$/ });
  await expect(paid).toBeVisible();
  await paid.click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByText("Pago", { exact: true })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Registar pagamento", exact: true })).toHaveCount(0);
  await detail.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.getByRole("button", { name: "Ano", exact: true }).click();
  await expect(sheet.getByRole("columnheader")).toHaveCount(16);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("planilha-mobile.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Abrir menu" }).click();
  await page.getByRole("button", { name: "Relatórios", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Relatórios escolares" })).toBeVisible();

  await page.goto("/dashboard");
  const indicators = page.getByRole("region", { name: "Indicadores do Director" });
  const card = (title: string) => indicators.getByRole("article").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(card("Recebimentos do mês").getByText("501,00 MT", { exact: true })).toBeVisible();
  await expect(card("Dívida vencida").getByText("0,00 MT", { exact: true })).toBeVisible();
  await expect(card("Matrículas confirmadas").getByText("1", { exact: true })).toBeVisible();
  await expect(card("Vagas disponíveis").getByText("19", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("indicadores-director-mobile.png"), animations: "disabled" });
  await indicators.getByRole("button", { name: "Ver relatório de vagas disponíveis" }).click();
  await expect(page.getByRole("heading", { name: "Vagas por turma", exact: true })).toBeVisible();
  await expect(page.getByText("Ocupação 1 de 20")).toBeVisible();
  await page.goBack();
  await indicators.getByRole("button", { name: "Ver relatório de recebimentos do mês" }).click();
  await expect(page.getByRole("heading", { name: "Recebimentos", exact: true })).toBeVisible();
  await expect(page.getByText("2 registos · Total 501,00 MT")).toBeVisible();
  await page.reload();
  await expect(page.getByText("2 registos · Total 501,00 MT")).toBeVisible();

  const admin = await request.post(apiOrigin + "/api/auth/sign-in/email", {
    headers: { Origin: appOrigin }, data: { email: "admin@example.test", password },
  });
  expect(admin.status()).toBe(200);
  const cookie = admin.headersArray().find((header) => header.name === "set-cookie")?.value.split(";")[0];
  expect(cookie).toBeTruthy();
  const users = await request.get(apiOrigin + "/api/v1/admin/users", { headers: { Cookie: cookie! } });
  const director = (await users.json()).accounts.find((account: { role: string }) => account.role === "director");
  const disabled = await request.post(apiOrigin + "/api/v1/admin/users/" + director.id + "/deactivate", {
    headers: { Origin: appOrigin, Cookie: cookie! }, data: {},
  });
  expect(disabled.status()).toBe(200);
  await page.reload();
  await expect(page.getByText("A sessão expirou. Entre novamente.")).toBeVisible();
});

test("Filas de acções no telemóvel deslizam até às bordas sem barra visível", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/settings");
  await enter(page, "secretaria@example.test");
  const settings = page.getByRole("navigation", { name: "Configurações escolares" });
  const first = settings.getByRole("button", { name: "Instituição", exact: true });
  const last = settings.getByRole("button", { name: "Propinas", exact: true });
  await expect(first).toBeVisible();
  const institutionResponse = await page.request.get("/api/v1/institution");
  expect(institutionResponse.status()).toBe(200);
  const institution = await institutionResponse.json();
  await expect(page.getByRole("heading", { name: institution.name, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Editar instituição|Actualizar logótipo/ })).toHaveCount(0);
  expect((await page.request.patch("/api/v1/institution", {
    headers: { Origin: appOrigin }, data: { name: "Tentativa de alteração", revision: institution.revision },
  })).status()).toBe(404);
  expect((await page.request.post("/api/v1/institution/logo", {
    headers: { Origin: appOrigin, "Content-Type": "image/png", "X-Institution-Revision": String(institution.revision) },
    data: Buffer.from("teste"),
  })).status()).toBe(404);

  const initial = await actionRowLayout(settings);
  expect(initial.left).toBe(0);
  expect(initial.right).toBe(initial.viewportWidth);
  expect(initial.pageWidth).toBe(initial.viewportWidth);
  expect(initial.firstButtonLeft).toBeGreaterThan(0);
  expect(initial.lastButtonRight).toBeGreaterThan(initial.right);
  expect(initial.lines).toBe(1);
  expect(initial.scrollbarWidth).toBe("none");

  await first.focus();
  const buttonCount = await settings.getByRole("button").count();
  for (let index = 1; index < buttonCount; index++) await page.keyboard.press("Tab");
  await expect(last).toBeFocused();
  await expect.poll(async () => (await actionRowLayout(settings)).scrollLeft).toBeGreaterThan(0);
  const scrolled = await actionRowLayout(settings);
  expect(scrolled.firstButtonLeft).toBeLessThan(initial.left);
  expect(scrolled.lastButtonRight).toBeLessThanOrEqual(initial.right);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Propinas e inscrição" })).toBeVisible();

  const catalog = Promise.withResolvers<void>();
  await page.route("**/api/v1/institution", async route => {
    await catalog.promise;
    await route.continue();
  }, { times: 1 });
  try {
    await page.goto("/dashboard");
    const skeleton = page.locator('main [aria-busy="true"] .MuiSkeleton-root').first();
    await expect(skeleton).toBeVisible();
    expect(await skeleton.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await expect(page.getByText("A carregar…", { exact: true })).toHaveCount(0);
    await expect(page.getByText("A preparar o conteúdo…", { exact: true })).toHaveCSS("width", "1px");
  } finally {
    catalog.resolve();
  }

  const shortcuts = page.getByRole("navigation", { name: "Atalhos escolares" });
  await expect(shortcuts).toBeVisible();
  await page.setViewportSize({ width: 740, height: 700 });
  const home = await actionRowLayout(shortcuts);
  expect(home.left).toBe(0);
  expect(home.right).toBe(home.viewportWidth);
  expect(home.pageWidth).toBe(home.viewportWidth);
  expect(home.firstButtonLeft).toBe(initial.firstButtonLeft);
  expect(home.lines).toBe(1);
  expect(home.insideCard).toBe(false);

  await page.setViewportSize({ width: 320, height: 700 });
  await page.screenshot({ path: info.outputPath("inicio-mobile.png") });
  await shortcuts.getByRole("button", { name: "Alunos e turmas", exact: true }).click();
  const toolbar = page.getByRole("group", { name: "Acções de alunos e turmas" });
  await expect(toolbar.getByRole("button")).toHaveCount(3);
  const students = await actionRowLayout(toolbar);
  expect(students.lines).toBe(1);
  expect(students.pageWidth).toBe(students.viewportWidth);
  expect(students.lastButtonRight).toBeLessThanOrEqual(students.right);
  expect(students.insideCard).toBe(false);
  await page.screenshot({ path: info.outputPath("alunos-mobile.png") });
  await toolbar.getByRole("button", { name: "Turmas" }).click();
  await expect(toolbar.getByRole("button", { name: "Turmas" })).toHaveAttribute("aria-pressed", "true");
  await toolbar.getByRole("button", { name: "Novo aluno" }).click();
  await expect(page.getByRole("dialog", { name: "Novo aluno" })).toBeVisible();
});

test("Secretaria emite o uniforme para toda a escola e recebe pela planilha no telemóvel", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/payments");
  await enter(page, "secretaria@example.test");
  const heading = page.getByRole("heading", { name: "Planilha financeira da turma" });
  await expect(heading).toBeVisible();

  const year = (await (await page.request.get("/api/v1/academic-years")).json()).items[0];
  const group = (await (await page.request.get("/api/v1/groups?yearId=" + year.id)).json()).items[0];
  async function post(path: string, data: object, status: number) {
    const response = await page.request.post("/api/v1/" + path, {
      headers: { Origin: appOrigin, "Idempotency-Key": randomUUID() }, data,
    });
    expect(response.status()).toBe(status);
    return response.json();
  }
  const student = await post("students", { fullName: "Aluno do uniforme escolar" }, 201);
  const draft = await post("enrollments", { studentId: student.id, yearId: year.id, groupId: group.id }, 201);
  await post("enrollments/" + draft.id + "/confirm", {
    revision: draft.revision, groupId: group.id, enrolledOn: schoolDay(), tuitionStartMonth: schoolDay().slice(0, 7),
  }, 200);
  const { total } = await (await page.request.get("/api/v1/enrollments?yearId=" + year.id + "&status=active")).json();

  await page.getByRole("combobox", { name: "Classe", exact: true }).selectOption({ label: "Classe de teste" });
  await page.getByRole("combobox", { name: "Turma", exact: true }).selectOption({ label: "Turma de teste" });
  const sheet = page.getByRole("region", { name: "Grelha de propinas" });
  const row = sheet.getByRole("row", { name: /Aluno do uniforme escolar/ });
  await expect(row).toBeVisible();
  await expect(sheet.getByRole("columnheader", { name: "Extras" })).toBeVisible();
  await page.getByRole("button", { name: "Emitir cobrança extra", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Toda a escola · Ano lectivo de teste")).toBeVisible();
  await dialog.getByLabel("Descrição").fill("Uniforme escolar");
  await dialog.getByLabel("Valor em MT").fill("175");
  await dialog.getByLabel("Motivo").fill("Uniforme do ano lectivo");
  await dialog.getByRole("button", { name: "Consultar prévia" }).click();
  await expect(dialog.getByText("Alunos abrangidos")).toBeVisible();
  await expect(dialog.getByText(String(total), { exact: true })).toBeVisible();
  await expect(dialog.getByText(total * 175 + ",00 MT", { exact: true }).last()).toBeVisible();
  await dialog.getByRole("button", { name: "Emitir cobranças", exact: true }).click();

  const extra = row.getByRole("button", { name: /Uniforme escolar/ });
  await expect(extra).toContainText("175,00 MT");
  await extra.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("planilha-uniforme-mobile.png"), animations: "disabled" });
  await extra.click();
  await expect(dialog.getByRole("heading", { name: "Uniforme escolar" })).toBeVisible();
  await dialog.getByRole("button", { name: "Registar pagamento" }).click();
  await expect(dialog.getByLabel("Valor em MT")).toHaveValue("175.00");
  await expect(dialog.getByRole("checkbox", { name: /Uniforme escolar/ })).toBeChecked();
  const method = dialog.getByLabel("Meio de pagamento");
  await expect(method).toHaveValue("cash");
  expect(await method.locator("option").allTextContents()).toEqual(["Numerário", "Depósito", "Transferência bancária", "e-Mola", "M-Pesa"]);
  await method.selectOption("deposit");
  await dialog.getByRole("button", { name: "Consultar prévia" }).click();
  await dialog.getByRole("button", { name: "Confirmar pagamento", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Recibo", exact: true })).toBeVisible();
  const receipt = page.locator(".lss-payment-receipt");
  await expect(receipt.getByRole("heading", { name: "Recibo de pagamento" })).toBeVisible();
  await expect(receipt.getByText("N.º do aluno no sistema", { exact: true })).toBeVisible();
  await expect(receipt.getByText("Meio de pagamento · Depósito", { exact: true })).toBeVisible();
  await expect(receipt.getByText("Total recebido", { exact: true })).toBeVisible();
  await expect(receipt.getByText("Crédito deste recebimento", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Imprimir / Guardar PDF" })).toBeEnabled();

  await page.emulateMedia({ media: "print" });
  await expect(receipt).toBeVisible();
  await expect(page.getByRole("button", { name: "Imprimir / Guardar PDF" })).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await dialog.getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(extra).toContainText("Pago");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("Ano lectivo e vigência guardam os meses seleccionados no calendário", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  await enter(page, "secretaria@example.test");
  const settings = page.getByRole("navigation", { name: "Configurações escolares" });
  await settings.getByRole("button", { name: "Anos lectivos", exact: true }).click();
  await page.getByRole("button", { name: "Novo ano lectivo", exact: true }).click();

  const dialog = page.getByRole("dialog");
  const year = dialog.locator('input[name="year"]');
  const startsOn = dialog.locator('input[name="startsOn"]');
  const endsOn = dialog.locator('input[name="endsOn"]');
  const suggested = Number(schoolDay().slice(0, 4)) + 1;
  await expect(year).toHaveValue(String(suggested));
  await expect(startsOn).toHaveValue(suggested + "-01-01");
  await expect(endsOn).toHaveValue(suggested + "-12-31");
  await startsOn.fill(suggested + "-02-15");
  await endsOn.fill(suggested + "-11-18");
  await expect(dialog.getByText("Fevereiro a Novembro de " + suggested + " · 10 mensalidades")).toBeVisible();

  const chosen = suggested + 1;
  await year.fill(String(chosen));
  await expect(dialog.locator('input[name="label"]')).toHaveValue("Ano lectivo " + chosen);
  await expect(startsOn).toHaveValue(chosen + "-02-15");
  await expect(endsOn).toHaveValue(chosen + "-11-18");
  await expect(dialog.getByText("Fevereiro a Novembro de " + chosen + " · 10 mensalidades")).toBeVisible();
  await dialog.getByRole("button", { name: "Ajustar meses" }).click();
  await expect(dialog.getByRole("checkbox")).toHaveCount(10);
  await dialog.getByRole("checkbox", { name: "Julho", exact: true }).uncheck();
  await expect(dialog.getByText("Sem propina em Julho.", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/9 mensalidades/)).toBeVisible();
  await dialog.getByRole("button", { name: "Ocultar meses" }).click();

  const creation = page.waitForResponse(response => response.url().endsWith("/api/v1/academic-years") &&
    response.request().method() === "POST");
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  const response = await creation;
  expect(response.status()).toBe(201);
  const createdYear = await response.json();
  expect(createdYear).toMatchObject({
    year: chosen, startsOn: chosen + "-02-15", endsOn: chosen + "-11-18",
    billingMonths: ["02", "03", "04", "05", "06", "08", "09", "10", "11"].map(month => chosen + "-" + month),
  });
  await expect(page.getByText("Ano lectivo guardado.", { exact: true })).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: "Ano lectivo " + chosen }).getByRole("button", { name: "Editar" }).click();
  await expect(dialog.getByText(/9 mensalidades/)).toBeVisible();
  await dialog.getByRole("button", { name: "Ajustar meses" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Julho", exact: true })).not.toBeChecked();
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();

  await page.getByRole("combobox", { name: "Ano lectivo", exact: true }).selectOption(createdYear.id);
  await settings.getByRole("button", { name: "Propinas", exact: true }).click();
  await page.getByRole("button", { name: "Nova vigência", exact: true }).click();
  const effectiveOn = dialog.getByLabel("Data da vigência");
  await expect(effectiveOn).toHaveValue(chosen + "-02-15");
  await expect(effectiveOn).toHaveAttribute("max", chosen + "-11-18");
  await expect(dialog.getByText(/9 mensalidades/)).toBeVisible();
  await dialog.getByRole("button", { name: "Ajustar meses" }).click();
  await expect(dialog.getByRole("checkbox")).toHaveCount(9);
  await expect(dialog.getByRole("checkbox", { name: "Julho", exact: true })).toHaveCount(0);
  await dialog.getByRole("checkbox", { name: "Agosto", exact: true }).uncheck();
  await dialog.getByRole("button", { name: "Ocultar meses" }).click();

  await dialog.getByLabel("Nível").selectOption({ label: "Ensino de teste" });
  await dialog.getByLabel("Inscrição em MT").fill("50");
  await dialog.getByLabel("Renovação em MT").fill("40");
  await dialog.getByLabel("Propina em MT").fill("250");
  await dialog.getByLabel("Motivo da vigência").fill("Vigência de teste");
  const policySaved = page.waitForResponse(reply => reply.url().endsWith("/api/v1/finance/policies") &&
    reply.request().method() === "POST");
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  const policyResponse = await policySaved;
  expect(policyResponse.status()).toBe(201);
  expect(await policyResponse.json()).toMatchObject({
    effectiveOn: chosen + "-02-15",
    billingMonths: ["02", "03", "04", "05", "06", "09", "10", "11"].map(month => chosen + "-" + month),
  });
  await page.getByRole("button", { name: "Alterar vigência", exact: true }).click();
  await expect(effectiveOn).toHaveValue(chosen + "-02-16");
  await expect(effectiveOn).toHaveAttribute("min", chosen + "-02-16");
  await dialog.getByRole("button", { name: "Ajustar meses" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Agosto", exact: true })).not.toBeChecked();
});

test("Secretaria adiciona várias classes de uma vez e vê as já configuradas", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  await enter(page, "secretaria@example.test");
  const settings = page.getByRole("navigation", { name: "Configurações escolares" });
  await settings.getByRole("button", { name: "Classes", exact: true }).click();
  const add = page.getByRole("button", { name: "Adicionar classes", exact: true });
  await add.click();

  const dialog = page.getByRole("dialog", { name: "Adicionar classes" });
  await expect(dialog.getByRole("checkbox")).toHaveCount(12);
  await expect(dialog.getByRole("checkbox", { name: "7.ª classe", exact: true })).toBeDisabled();
  await dialog.getByLabel("Nível").selectOption({ label: "Ensino de teste" });
  for (const grade of [7, 8, 9]) {
    await dialog.getByRole("checkbox", { name: grade + ".ª classe", exact: true }).check();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  const batch = page.waitForResponse(response => response.url().endsWith("/api/v1/classes/grades") &&
    response.request().method() === "POST");
  await dialog.getByRole("button", { name: "Adicionar 3 classes", exact: true }).click();
  const result = await batch;
  expect(result.status()).toBe(201);
  expect((await result.json()).items.map((item: { name: string }) => item.name)).toEqual(["7.ª classe", "8.ª classe", "9.ª classe"]);
  await expect(page.getByText("3 classes adicionadas.", { exact: true })).toBeVisible();
  await expect(page.getByText("9.ª classe", { exact: true })).toBeVisible();

  await add.click();
  await dialog.getByLabel("Nível").selectOption({ label: "Ensino de teste" });
  const existing = dialog.getByRole("checkbox", { name: /7\.ª classe.*Ensino de teste/ });
  await expect(existing).toBeChecked();
  await expect(existing).toBeDisabled();
  await expect(dialog.getByRole("checkbox", { name: "12.ª classe", exact: true })).toBeEnabled();
});

test("Secretaria escolhe uma letra disponível e guarda a turma sem horário", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  await enter(page, "secretaria@example.test");
  await page.getByRole("navigation", { name: "Configurações escolares" })
    .getByRole("button", { name: "Turmas", exact: true }).click();
  const create = page.getByRole("button", { name: "Criar", exact: true });
  const dialog = page.getByRole("dialog", { name: "Criar turma" });
  const schoolClass = dialog.getByRole("combobox", { name: "Classe", exact: true });
  const group = dialog.getByRole("combobox", { name: "Turma", exact: true });
  const save = dialog.getByRole("button", { name: "Guardar", exact: true });

  await create.click();
  await expect(group).toBeDisabled();
  await expect(save).toBeDisabled();
  await schoolClass.selectOption({ label: "Classe de teste" });
  await expect(group).toHaveValue("A");
  await expect(dialog.getByText("Classe de teste A", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Dias da semana", { exact: true })).toHaveCount(0);
  await expect(dialog.locator('input[type="time"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  const created = page.waitForResponse(response => response.url().endsWith("/api/v1/groups") &&
    response.request().method() === "POST");
  await save.click();
  const response = await created;
  expect(response.status()).toBe(201);
  const savedGroup = await response.json();
  expect(savedGroup).toMatchObject({ name: "Classe de teste A", roomId: null, shift: "manha" });
  for (const field of ["days", "startsAt", "endsAt"]) expect(savedGroup).not.toHaveProperty(field);
  await expect(page.getByText("Classe de teste A", { exact: true })).toBeVisible();

  await create.click();
  await schoolClass.selectOption({ label: "Classe de teste" });
  await expect(group).toHaveValue("B");
  await expect(group.locator('option[value="A"]')).toHaveCount(0);
  await group.selectOption("C");
  await expect(group).toHaveValue("C");
  await expect(dialog.getByText("Classe de teste C", { exact: true })).toBeVisible();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText("Classe de teste C", { exact: true })).toBeVisible();

  await page.getByRole("listitem").filter({ hasText: "Classe de teste C" })
    .getByRole("button", { name: "Editar", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Editar turma" });
  const editGroup = edit.getByRole("combobox", { name: "Turma", exact: true });
  await expect(editGroup).toBeEnabled();
  await expect(editGroup).toHaveValue("C");
  await expect(edit.locator('input[type="time"]')).toHaveCount(0);
  await editGroup.selectOption("B");
  await edit.getByLabel("Motivo da alteração").fill("Actualizar letra da turma");
  await edit.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Classe de teste B", { exact: true })).toBeVisible();
});
