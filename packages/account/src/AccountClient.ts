/** A missing cookie alone does not prove that the server invalidated the session. */
export function signOutOutcome<C>(
  confirmed: boolean,
  session: { readonly _tag: "Anonymous" } | { readonly _tag: "Authenticated"; readonly claims: C },
) {
  if (session._tag === "Authenticated")
    return { _tag: "StillSignedIn", claims: session.claims } as const
  return confirmed ? ({ _tag: "SignedOut" } as const) : ({ _tag: "SignOutUnconfirmed" } as const)
}

export const registrationFailure = (error: { readonly _tag: string }) =>
  error._tag === "NewPasswordRejected"
    ? ({ _tag: "PasswordRejected" } as const)
    : ({ _tag: "RegistrationFailed" } as const)

export const loginFailure = (error: { readonly _tag: string }) =>
  error._tag === "PasswordUnavailable" || error._tag === "PasswordCheckUnavailable"
    ? ({ _tag: "LoginUnavailable" } as const)
    : ({ _tag: "InvalidLogin" } as const)
