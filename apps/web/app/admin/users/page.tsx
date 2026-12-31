import { auth } from '@/auth'
import { UsersDashboard } from '@/components/admin/users-dashboard'

export const metadata = { title: 'Users' }

export default async function AdminUsersPage() {
  const session = await auth()
  return <UsersDashboard currentUserId={session?.user.id ?? ''} />
}
