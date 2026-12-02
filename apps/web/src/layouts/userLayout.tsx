import { RequireAuth } from "../auth/requireAuth"
import { UserMagicProvider } from "../features/magic/UserMagicProvider"
import { UserContextBoundary } from "../features/user/UserContextBoundary"
import { UserDataProvider } from "../features/user/UserDataProvider"
import { AppRouter } from "../Router"
import { useLocation } from "react-router-dom"

export function UserLayout() {
  const { pathname } = useLocation()
  // Package authoring is independent of character, campaign and spell bootstrap.
  if (pathname === "/user/rule-packages" || pathname.startsWith("/user/rule-packages/")) {
    return <RequireAuth><AppRouter /></RequireAuth>
  }
  return (
    <RequireAuth>
      <UserDataProvider>
        <UserMagicProvider>
          <UserContextBoundary>
            <AppRouter />
          </UserContextBoundary>
        </UserMagicProvider>
      </UserDataProvider>
    </RequireAuth>
  )
}
