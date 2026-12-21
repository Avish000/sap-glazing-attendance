import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { isDatabaseConfigured } from '@/lib/env';
import { LoginForm } from '@/components/LoginForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect(user.role === 'admin' ? '/admin' : '/dashboard');
  }

  return <LoginForm isConfigured={isDatabaseConfigured()} />;
}
