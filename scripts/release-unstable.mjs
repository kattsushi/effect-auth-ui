// Compare at the published stamp, not at the next CI number. No npm credentials.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { planChannel, stamp } from "./release-channel.mjs"
import { isVersion, readRelease } from "./release-registry.mjs"

const registry = "https://registry.npmjs.org/"
const dev = /^\d+\.\d+\.\d+-beta\.\d+\.dev\.([1-9]\d*)$/
async function get(url) {
  const response = await fetch(url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  })
  if (response.status !== 200) throw new Error(`Registry returned ${response.status}`)
  return response
}

async function metadata({ name }) {
  const pkg = await (await get(registry + name.replace("/", "%2f"))).json()
  const tags = pkg["dist-tags"]
  const record = (value) => value && Object.getPrototypeOf(value) === Object.prototype
  if (pkg.name !== name || !record(tags) || !record(pkg.versions))
    throw new Error(`Invalid registry metadata for ${name}`)
  const version = tags.unstable
  if (version === undefined && !Object.keys(pkg.versions).some((v) => dev.test(v))) return null
  const entry = pkg.versions[version]
  const leaf = name.split("/")[1]
  const tarball = `${registry}${name}/-/${leaf}-${version}.tgz`
  if (
    !isVersion(version) ||
    !dev.test(version) ||
    entry?.name !== name ||
    entry.version !== version ||
    entry.dist?.tarball !== tarball ||
    !entry.dist.integrity
  )
    throw new Error(`Invalid unstable metadata for ${name}`)
  return { name, leaf, version, tarball, integrity: entry.dist.integrity }
}

// Read regular files only, never extract registry paths. Compare bytes and modes,
// not archive order, gzip headers, owner or timestamps.
const compare = `
import io, json, sys, tarfile
file, name, version = sys.argv[1:]
def contents(stream):
    files = {}
    with tarfile.open(fileobj=stream, mode='r:gz') as archive:
        for member in archive:
            path = member.name
            if member.isdir(): continue
            if not member.isfile() or not path.startswith('package/') or path in files or '..' in path.split('/'):
                raise ValueError('Unexpected archive member')
            files[path] = (member.mode, archive.extractfile(member).read())
    pkg = json.loads(files['package/package.json'][1])
    if pkg['name'] != name or pkg['version'] != version:
        raise ValueError('Unexpected packed manifest')
    return files
with open(file, 'rb') as local:
    print(contents(local) == contents(io.BytesIO(sys.stdin.buffer.read())))
`
async function matches(directory, { name, leaf, version, tarball, integrity }) {
  const bytes = Buffer.from(await (await get(tarball)).arrayBuffer())
  if (`sha512-${createHash("sha512").update(bytes).digest("base64")}` !== integrity)
    throw new Error("Invalid unstable integrity")
  const file = join(directory, `effect-auth-ui-${leaf}-${version}.tgz`)
  const output = execFileSync("python3", ["-c", compare, file, name, version], {
    input: bytes,
    encoding: "utf8",
  })
  if (output !== "True\n" && output !== "False\n") throw new Error("Invalid comparison")
  return output === "True\n"
}

async function select(run, tags, directory) {
  const args = ["unstable", run, tags]
  const candidate = await planChannel(args, { selective: true })
  const { manifests } = await readRelease(".")
  const snapshot = () => Promise.all([...manifests.values()].map(metadata))
  const entries = await snapshot()
  const baseline = entries[0]?.version
  if (entries.some((entry) => entry?.version !== baseline))
    throw new Error("Inconsistent unstable tags")
  let publish = true
  if (baseline) {
    if (BigInt(dev.exec(baseline)[1]) > BigInt(run)) throw new Error("Stale CI run")
    await stamp(await planChannel(args, { selective: true, published: baseline }))
    execFileSync("bash", [join(import.meta.dirname, "release-pack.sh"), directory], {
      stdio: ["ignore", 2, 2],
    })
    const same = await Promise.all(entries.map((entry) => matches(directory, entry)))
    publish = !same.every(Boolean)
    if (publish && BigInt(dev.exec(baseline)[1]) === BigInt(run)) throw new Error("Stale CI run")
  }
  if (!isDeepStrictEqual(entries, await snapshot())) throw new Error("Unstable baseline changed")
  if (publish) await stamp(candidate)
  console.log(
    `version=${publish ? candidate.version : baseline}\npublish=${publish}\nbaseline=${baseline ?? "none"}`,
  )
}

try {
  await select(...process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
