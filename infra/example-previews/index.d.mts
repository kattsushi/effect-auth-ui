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
