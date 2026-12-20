export async function pickUserAction(page, name) {
  await page
    .getByRole("banner")
    .getByRole("button", { name: /Account menu|Menú de cuenta/i })
    .click()
  await page.getByRole("menuitem", { name }).click()
}

export async function openOrganizations(page, spanish = false) {
  await pickUserAction(page, spanish ? "Configuración" : "Settings")
  await page
    .getByRole("tab", { name: spanish ? "Organizaciones" : "Organizations", exact: true })
    .click()
}
