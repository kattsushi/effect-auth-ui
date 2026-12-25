type Example = "effectcn" | "uicontext"
interface Target {
  readonly example: Example
  readonly stage: string
  readonly host: string
  readonly storageKey: string
}

export function previewTargets(stage: string, label: string): Target[]
export function selectChanges(
  targets: readonly Target[],
  reports: unknown,
): (Target & { hash: string })[]
export function hasPreviewAccess(
  request: Request,
  host: string,
  preview: { readonly name: string; readonly of: string } | undefined,
): boolean
export function privatePreview<Env, Assets>(
  example: Example,
  label: string,
  adapter: { fetch(request: Request, env: Env & { ASSETS: Assets }): Promise<Response> },
  assets: Assets,
): {
  fetch(request: Request, env: Env & { ACCESS_AUD: string }, ctx: unknown): Promise<Response>
}
