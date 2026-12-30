import { useRouter } from 'expo-router'
import { Banner, HolderScreen, LinkButton } from '@/components/dashboard/ui'
import { PageHeader } from '@/components/issuer/ui'

export default function TemplateEditor() {
  const router = useRouter()

  return (
    <HolderScreen>
      <LinkButton label="← Back to templates" onPress={() => router.replace('/(issuer)/templates')} underline={false} />
      <PageHeader title="Template editor" description="Template editing is not available in the app." />
      <Banner tone="info">Create and edit templates on the website. This screen is read-only to preserve template compatibility.</Banner>
    </HolderScreen>
  )
}
