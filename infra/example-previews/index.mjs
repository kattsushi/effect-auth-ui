const examples = ["effectcn", "uicontext"]

// Trusted control-plane inputs only. Inventory is also needed on close, even
// when the latest build was skipped or only partially completed.
export function previewTargets(stage, label) {
  if (
    typeof stage !== "string" ||
    !/^pr-[1-9][0-9]{0,14}$/.test(stage) ||
    typeof label !== "string" ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)
  )
    throw new Error("Invalid preview target")

  return examples.map((example) => ({
    example,
    stage,
    host: `${stage}-effect-auth-ui-${example}-main.${label}.workers.dev`,
    storageKey: `example-${example}-${stage}`,
  }))
}

// Pair the trusted inventory with parsed JSON, never with executable Nx output.
export function selectChanges(targets, reports) {
  const invalid = () => new Error("Invalid deployment-plan report")
  if (!Array.isArray(reports) || reports.length !== examples.length) throw invalid()
  const byExample = new Map()
  for (const report of reports) {
    if (
      !examples.includes(report?.example) ||
      byExample.has(report.example) ||
      Object.keys(report).length !== 3 ||
      typeof report.deploy !== "boolean" ||
      typeof report.hash !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(report.hash)
    )
      throw invalid()
    byExample.set(report.example, report)
  }
  return targets.flatMap((target) => {
    const { deploy, hash } = byExample.get(target.example)
    return deploy ? [{ ...target, hash }] : []
  })
}
