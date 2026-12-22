const example = process.env.NX_TASK_TARGET_PROJECT?.replace(/^example-/, "")
const hash = process.env.NX_TASK_HASH
if (!hash || !["effectcn", "uicontext"].includes(example))
  throw new Error("Run the deployment-plan target through Nx")
const previous = process.env[`EAU_PREVIOUS_${example.toUpperCase()}`]
console.log(JSON.stringify({ example, hash, deploy: previous !== hash }))
