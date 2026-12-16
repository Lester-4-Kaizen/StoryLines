import { notFound } from 'next/navigation'
import { ProfileView } from '@/components/views/profile-view'
import { getProfilePageData } from '@/lib/profile-data'

export default async function PublicProfilePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params
  const initialData = await getProfilePageData(userId)
  if (!initialData.profile && !initialData.error) notFound()
  return <ProfileView initialData={initialData} />
}
