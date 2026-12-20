import identity from "../assets/identity.svg?raw"

export function GET() {
  return new Response(identity, { headers: { "Content-Type": "image/svg+xml" } })
}
