import type { AccountLocalization } from "./account.ts"

const credentials = {
  showPassword: "Mostrar contraseña",
  hidePassword: "Ocultar contraseña",
  invalidEmail: "Introduce un correo electrónico válido.",
}

export const accountEs = {
  signIn: {
    ...credentials,
    switchPrompt: "¿No tienes una cuenta?",
    missingPassword: "Introduce tu contraseña.",
    email: "Correo electrónico",
    password: "Contraseña",
    submit: "Iniciar sesión",
    switchMode: "Crear cuenta",
  },
  signUp: {
    ...credentials,
    switchPrompt: "¿Ya tienes una cuenta?",
    invalidName: "Introduce un nombre para mostrar.",
    email: "Correo electrónico",
    password: "Contraseña",
    displayName: "Nombre para mostrar",
    submit: "Crear cuenta",
    switchMode: "Volver a iniciar sesión",
  },
  session: {
    displayName: "Nombre para mostrar",
    email: "Correo electrónico",
    signOut: "Cerrar sesión",
  },
  host: {
    dashboard: "Panel de control",
    login: "Iniciar sesión",
    register: "Crear cuenta",
    checking: "Comprobando la sesión…",
    unavailable: "Sesión no disponible",
    registering: "Enviando el registro…",
    signingIn: "Iniciando sesión…",
    signingOut: "Cerrando la sesión…",
    retry: "Volver a comprobar la sesión",
    startupFailed: "No se pudo iniciar la aplicación. Recarga la página para volver a intentarlo.",
  },
  requests: {
    uncertain: "No se pudo comprobar tu sesión. Revisa tu conexión e inténtalo de nuevo.",
    logoutFailed: "No se confirmó el cierre de sesión. Comprueba tu sesión antes de salir.",
    signedOut: "Sesión cerrada.",
    stillSignedIn: "Tu sesión sigue abierta. Intenta cerrarla de nuevo.",
    invalidRegistration: "Revisa tu nombre, correo electrónico y contraseña.",
    registered: "Registro recibido. Inicia sesión para continuar.",
    passwordRejected: "Elige otra contraseña e inténtalo de nuevo.",
    registrationFailed:
      "No se confirmó el registro. Intenta iniciar sesión o vuelve a intentarlo más tarde.",
    invalidLogin: "Revisa tu correo electrónico y contraseña.",
    verificationRequired:
      "Se necesita una verificación adicional. El inicio de sesión no se ha completado.",
    loginFailed: "No se confirmó el inicio de sesión. Inténtalo de nuevo.",
    loginUnavailable: "El inicio de sesión no está disponible. Inténtalo más tarde.",
  },
} as const satisfies NonNullable<AccountLocalization["messages"]>
