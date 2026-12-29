import { confirmationHead } from "../infra/example-previews/public-lifecycle.mjs"
import { protectedReservation } from "./release-empty-preview.mjs"

if (import.meta.main) {
  await protectedReservation(
    { action: "confirm", head: confirmationHead },
    "24c5bc7a60468606e30dc600bc85cfcfc1540b4c9031b3053d0a5cf9f2749536",
  )
}
