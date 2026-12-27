import { ActivityIndicator, FlatList, Text, View } from 'react-native'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { File, Paths } from 'expo-file-system'
import * as Documents from 'expo-document-picker'
import * as Camera from 'expo-image-picker'
import { Button, Card, Feedback, Heading, colors } from '../ui'
import {
  json,
  uploadDocument,
  type Agent,
  type Scope,
  type DocumentMeta
} from './model'
import { Back, confirm, styles as s } from './controls'

type DocumentRow = DocumentMeta & {
  id: string
  fileKey: string
  status: 'pending' | 'processing' | 'indexed' | 'failed'
}
type Page = {
  files: DocumentRow[]
  pagination: { page: number; totalPages: number }
}
type Command =
  | 'file'
  | 'camera'
  | { row: DocumentRow; action: 'delete' | 'ingest' }

async function pick(source: 'file' | 'camera') {
  if (source === 'file') {
    const result = await Documents.getDocumentAsync({
      copyToCacheDirectory: true
    })
    if (result.canceled) return
    const asset = result.assets[0]
    return {
      file: new File(asset.uri),
      fileName: asset.name,
      mimeType: asset.mimeType || 'application/octet-stream'
    }
  }
  const permission = await Camera.requestCameraPermissionsAsync()
  if (!permission.granted)
    throw new Error('Allow camera access in Settings to photograph a document.')
  const result = await Camera.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 0.7
  })
  if (result.canceled) return
  const picture = result.assets[0]
  const mimeType = picture.mimeType ?? 'image/jpeg'
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png')
    throw new Error('Use a JPEG or PNG image.')
  return {
    file: new File(picture.uri),
    fileName:
      'Scan-' + Date.now() + (mimeType === 'image/png' ? '.png' : '.jpg'),
    mimeType
  }
}

export function Knowledge({
  scope,
  agent,
  back
}: {
  scope: Scope
  agent: Agent
  back: () => void
}) {
  const { api, tenantId } = scope
  const path = '/api/agents/' + encodeURIComponent(agent.id) + '/files'
  const query = useInfiniteQuery({
    queryKey: ['management', tenantId, 'files', agent.id],
    queryFn: ({ pageParam, signal }) =>
      api<Page>(path + '?page=' + pageParam, { signal }),
    initialPageParam: 1,
    getNextPageParam: ({ pagination: p }) =>
      p.page < p.totalPages ? p.page + 1 : undefined,
    refetchInterval: ({ state }) =>
      state.data?.pages.some(page =>
        page.files.some(
          row => row.status === 'pending' || row.status === 'processing'
        )
      )
        ? 10000
        : false
  })
  const change = useMutation({
    mutationFn: async (command: Command) => {
      if (typeof command !== 'string') {
        const { fileKey, fileName, fileSize, mimeType } = command.row
        await api(
          path + '/' + command.action,
          json('POST', { fileKey, fileName, fileSize, mimeType })
        )
        return
      }
      const asset = await pick(command)
      if (!asset) return
      const { file, fileName, mimeType } = asset
      try {
        await uploadDocument(
          api,
          agent.id,
          { fileName, fileSize: file.size, mimeType },
          async url => {
            const result = await file.upload(url, {
              httpMethod: 'PUT',
              headers: { 'Content-Type': mimeType }
            })
            return result.status >= 200 && result.status < 300
          }
        )
      } finally {
        try {
          if (file.uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/'))
            file.delete()
        } catch {
          /* Cache may already be purged. */
        }
      }
    },
    onSettled: () => void query.refetch()
  })
  const busy = change.isPending
  return (
    <FlatList
      data={query.data?.pages.flatMap(p => p.files) ?? []}
      keyExtractor={r => r.id}
      contentContainerStyle={s.page}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      ListHeaderComponent={
        <View style={s.stack}>
          <Back label={agent.name} onPress={back} />
          <Heading>Knowledge</Heading>
          <Text style={s.hint}>
            Add a document or photograph a page. Files up to 10 MB are sent to
            this agent’s knowledge base.
          </Text>
          <View style={s.wrap}>
            <Button
              label="Choose file"
              disabled={busy}
              busy={busy && change.variables === 'file'}
              onPress={() => change.mutate('file')}
            />
            <Button
              label="Use camera"
              variant="secondary"
              disabled={busy}
              busy={busy && change.variables === 'camera'}
              onPress={() => change.mutate('camera')}
            />
          </View>
          {change.error && <Feedback message={change.error.message} />}
          {query.error && (
            <Feedback
              message={query.error.message}
              retry={() => void query.refetch()}
            />
          )}
        </View>
      }
      ListEmptyComponent={
        query.isPending ? (
          <ActivityIndicator color={colors.accent} />
        ) : query.isError ? undefined : (
          <Text style={s.hint}>No files added yet.</Text>
        )
      }
      renderItem={({ item: row }) => (
        <Card>
          <Text style={s.label}>{row.fileName}</Text>
          <Text style={s.tag}>
            {row.status} · {Math.ceil(row.fileSize / 1024)} KB
          </Text>
          <View style={s.wrap}>
            {row.status === 'failed' && (
              <Button
                label="Retry indexing"
                disabled={busy}
                onPress={() => change.mutate({ row, action: 'ingest' })}
              />
            )}
            <Button
              label="Remove"
              variant="secondary"
              disabled={busy || row.status === 'processing'}
              onPress={() =>
                confirm(
                  'Remove this file?',
                  row.fileName +
                    ' will be deleted from storage and the knowledge base.',
                  'Remove',
                  () => change.mutate({ row, action: 'delete' }),
                  true
                )
              }
            />
          </View>
        </Card>
      )}
      ListFooterComponent={
        query.hasNextPage ? (
          <Button
            label="Load more files"
            variant="secondary"
            busy={query.isFetchingNextPage}
            onPress={() => void query.fetchNextPage()}
          />
        ) : undefined
      }
    />
  )
}
