import * as Schema from "effect/Schema"
import * as Route from "effect/ui/Route"
import * as Html from "effect/ui/html/Html"

export const Routes = Route.union(
  {
    Home: Route.make("/"),
    SignIn: Route.make("/auth/sign-in"),
    SignUp: Route.make("/auth/sign-up"),
    Account: Route.make("/settings/account"),
    Security: Route.make("/settings/security"),
    Organizations: Route.make("/settings/organizations"),
    Workspace: Route.make("/organization/:key/:section", {
      params: { key: Schema.String, section: Schema.Literals(["settings", "people", "roles"]) },
    }),
    Admin: Route.make("/admin/users"),
  },
  Route.redirect("/index.html", () => ({
    _tag: "Home",
    params: {},
    search: {},
  })),
)

export const App = Html.component({
  name: "App",
  props: Schema.Struct({ route: Routes }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.p.attr("role", "status").children("Checking session…"),
})
