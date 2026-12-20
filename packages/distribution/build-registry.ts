import { cp } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { NodeServices } from "@effect/platform-node"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Stream from "effect/Stream"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

class RegistryBuildError extends Data.TaggedError("RegistryBuildError")<{ message: string }> {}

const build = Effect.fn("buildRegistry")(function* (args: readonly string[]) {
  const [output = "dist/registry", ...extra] = args
  if (!output || extra.length)
    return yield* new RegistryBuildError({ message: "Usage: pnpm registry:build [OUTPUT]" })

  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const root = fileURLToPath(new URL("../../", import.meta.url))
  const stage = yield* fs.makeTempDirectoryScoped({ prefix: "effect-auth-ui-" })
  const built = path.join(stage, "out")
  const cli = fileURLToPath(import.meta.resolve("shadcn"))
  const child = yield* spawner.spawn(
    ChildProcess.make(process.execPath, [cli, "build", "--output", built], {
      cwd: root,
      stdin: "ignore",
      stdout: "ignore",
    }),
  )
  const stderr = yield* child.stderr.pipe(Stream.decodeText(), Stream.mkString)
  const code = yield* child.exitCode
  if (code !== 0)
    return yield* new RegistryBuildError({
      message: stderr.trim() || `shadcn build exited with code ${code}`,
    })

  yield* fs.makeDirectory(output, { recursive: true })
  if ((yield* fs.readDirectory(output)).length) {
    return yield* new RegistryBuildError({ message: "Registry output directory must be empty" })
  }
  // FileSystem.copy can silently skip existing files. Fail instead on a late collision.
  for (const name of yield* fs.readDirectory(built)) {
    yield* Effect.tryPromise({
      try: () =>
        cp(path.join(built, name), path.join(output, name), {
          recursive: true,
          force: false,
          errorOnExist: true,
        }),
      catch: (cause) => new RegistryBuildError({ message: String(cause) }),
    })
  }
})

export default async function registryBuild({ args = [] }: { args?: string[] }) {
  return Effect.runPromise(
    build(args).pipe(
      Effect.scoped,
      Effect.provide(NodeServices.layer),
      Effect.match({
        onFailure: (error) => {
          console.error(error.message)
          return { success: false }
        },
        onSuccess: () => ({ success: true }),
      }),
    ),
  )
}

if (import.meta.main) {
  registryBuild({ args: process.argv.slice(2) }).then(({ success }) => {
    if (!success) process.exitCode = 1
  })
}
