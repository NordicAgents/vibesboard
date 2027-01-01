'use client'

import { useState, useCallback, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'react-hot-toast'
import { type VibeAgent } from '@vibesboard/contracts'
import {
  deriveToolToggles,
  buildToolsPayload
} from '@vibesboard/agents/tooling'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import {
  IconTrash,
  IconDownload,
  IconFile,
  IconUpload,
  IconCheck,
  IconX,
  IconPlus
} from '@/components/ui/icons'
import { cn } from '@vibesboard/utils'
import { deleteAgentFile, indexAgentFile } from '@/lib/agent-files-client'
import { getApiErrorMessage } from '@/lib/api-error'
import { MAX_FILE_UPLOAD_BYTES } from '@/lib/file-upload'

interface ToolsFilesManagerProps {
  agent: VibeAgent
  onUpdate?: () => void
  canEdit: boolean
  chatUrl?: string
}

interface FileUploadProgress {
  name: string
  progress: number
  status: 'uploading' | 'success' | 'error'
  error?: string
}

export function ToolsFilesManager({
  agent,
  onUpdate,
  canEdit,
  chatUrl
}: ToolsFilesManagerProps) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [links, setLinks] = useState<string[]>(agent.sourceUrls ?? [])
  const [url, setUrl] = useState('')
  const [linkError, setLinkError] = useState('')
  const toggles = deriveToolToggles(agent.tools)
  const [useWeb, setUseWeb] = useState(toggles.useWeb)
  const [fileKeys, setFileKeys] = useState<string[]>(agent.fileKeys)
  const [uploadProgress, setUploadProgress] = useState<FileUploadProgress[]>([])
  const [isSaving, setIsSaving] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [isIndexing, setIsIndexing] = useState(false)
  const [hasStaleEmbeddings, setHasStaleEmbeddings] = useState(false)
  const [isReembedding, setIsReembedding] = useState(false)

  type FileState = { status: string; processingError?: string | null }
  const [states, setStates] = useState<Record<string, FileState>>({})
  const [local, setLocal] = useState<Record<string, FileState>>({})
  const refreshFileKeys = useCallback(async () => {
    const response = await fetch(`/api/agents/${agent.id}/files?limit=1000`)
    if (!response.ok) throw new Error('Failed to load files')
    const {
      files,
      currentEmbeddingProvider
    }: {
      files: (FileState & {
        fileKey: string
        embeddingProvider: string | null
      })[]
      currentEmbeddingProvider: string | null
    } = await response.json()
    setStates(Object.fromEntries(files.map(f => [f.fileKey, f])))
    setFileKeys([...new Set(files.map(f => f.fileKey))])
    setHasStaleEmbeddings(
      Boolean(
        currentEmbeddingProvider &&
        files.some(
          f =>
            f.status === 'indexed' &&
            f.embeddingProvider &&
            f.embeddingProvider !== currentEmbeddingProvider
        )
      )
    )
  }, [agent.id])

  useEffect(() => {
    if (isIndexing) return
    const refresh = () =>
      void refreshFileKeys().catch(() =>
        toast.error('Could not refresh file status')
      )
    refresh()
  }, [refreshFileKeys, isIndexing])

  const processing = Object.values(states).some(f => f.status === 'processing')
  useEffect(() => {
    if (!processing || isIndexing) return
    const timer = setTimeout(() => void refreshFileKeys().catch(() => {}), 3000)
    return () => clearTimeout(timer)
  }, [states, processing, isIndexing, refreshFileKeys])

  const indexFile = useCallback(
    async (key: string, file?: File) => {
      const update = (status: string, processingError?: string) =>
        setLocal(prev => ({ ...prev, [key]: { status, processingError } }))
      update('processing')
      try {
        await indexAgentFile(
          agent.id,
          {
            fileKey: key,
            fileName: file?.name,
            mimeType: file?.type || undefined,
            fileSize: file?.size
          },
          () => update('retrying')
        )
        update('indexed')
      } catch (error) {
        update(
          'failed',
          error instanceof Error ? error.message : 'Indexing failed'
        )
        throw error
      }
    },
    [agent.id]
  )

  const retryFile = async (key: string) => {
    setIsIndexing(true)
    try {
      await indexFile(key)
      toast.success('File ready')
    } catch {
      toast.error('Couldn’t prepare this file. See the file for details.')
    } finally {
      setIsIndexing(false)
    }
  }

  const handleReembed = async () => {
    setIsReembedding(true)
    try {
      const res = await fetch(`/api/agents/${agent.id}/reembed`, {
        method: 'POST'
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Re-embed failed')
      toast.success(data.message)
      setLocal({})
      await refreshFileKeys()
    } catch (err: any) {
      toast.error(err.message ?? 'Re-embed failed')
    } finally {
      setIsReembedding(false)
    }
  }

  // Extract clean filename from storage path
  const getFileName = (path: string): string => {
    const parts = path.split('/')
    const filename = parts[parts.length - 1] || path
    // Remove timestamp prefix if it exists (e.g., "1234567890-file.pdf" -> "file.pdf")
    return filename.replace(/^\d+-/, '')
  }

  // Get file extension
  const getFileExtension = (filename: string): string => {
    const parts = filename.split('.')
    return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : ''
  }

  // Get file icon based on extension
  const getFileIcon = (filename: string) => {
    const ext = getFileExtension(filename)
    const iconClass = 'h-4 w-4'

    // You can customize icons based on file type
    return <IconFile className={iconClass} />
  }

  const updateAgent = useCallback(
    async (payload: Partial<VibeAgent>) => {
      if (!canEdit) {
        toast.error('Read-only: you do not have permission to edit this agent')
        return
      }
      setIsSaving(true)
      try {
        const res = await fetch(`/api/agents/${agent.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        })

        if (!res.ok) {
          const error = await res.json().catch(() => ({}))
          throw new Error(getApiErrorMessage(error, 'Failed to update agent'))
        }

        router.refresh()
        onUpdate?.()
        if (!payload.fileKeys) toast.success('Saved')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Update failed')
        throw error
      } finally {
        setIsSaving(false)
      }
    },
    [agent.id, canEdit, onUpdate, router]
  )

  const saveLinks = async (next: string[]) => {
    try {
      await updateAgent({ sourceUrls: next })
      setLinks(next)
      setLinkError('')
      return true
    } catch {
      return false
    }
  }
  const addLink = async (e: React.FormEvent) => {
    e.preventDefault()
    let link: URL
    try {
      const input = url.trim()
      link = new URL(input.includes('://') ? input : 'https://' + input)
      if (
        !['https:', 'http:'].includes(link.protocol) ||
        !link.hostname.includes('.') ||
        link.username ||
        link.password
      )
        throw Error()
    } catch {
      setLinkError('Enter a public website address, such as example.com/help.')
      return
    }
    if (links.some(l => l === link.href || l === url.trim())) {
      setLinkError('This page is already listed.')
      return
    }
    if (await saveLinks([...links, link.href])) setUrl('')
  }

  const toggleWeb = async (next: boolean) => {
    setUseWeb(next)
    try {
      await updateAgent({
        tools: [
          ...agent.tools.filter(t => t.type.startsWith('action:')),
          ...buildToolsPayload({ useWeb: next, fileSearch: toggles.fileSearch })
        ]
      })
    } catch {
      setUseWeb(!next)
    }
  }

  const safeFileName = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')

  const handleFileUpload = useCallback(
    async (files: FileList | File[]) => {
      if (!canEdit) {
        toast.error('Read-only: you do not have permission to edit this agent')
        return
      }
      const fileArray = Array.from(files)

      // Validate files
      const invalidFiles = fileArray.filter(
        file => file.size > MAX_FILE_UPLOAD_BYTES
      )

      if (invalidFiles.length > 0) {
        toast.error(
          `Some files exceed 10MB limit: ${invalidFiles.map(f => f.name).join(', ')}`
        )
        return
      }

      // Initialize progress tracking
      const progressItems: FileUploadProgress[] = fileArray.map(file => ({
        name: file.name,
        progress: 0,
        status: 'uploading'
      }))
      setUploadProgress(progressItems)

      try {
        const uploadPromises = fileArray.map(async (file, index) => {
          try {
            const fileName = `${Date.now()}-${safeFileName(file.name)}`
            const contentType = file.type || 'application/octet-stream'

            // Get a signed upload URL from the API
            const urlRes = await fetch(
              `/api/agents/${agent.id}/files/upload-url`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  fileName,
                  contentType,
                  fileSize: file.size
                })
              }
            )

            if (!urlRes.ok) {
              throw new Error('Failed to get upload URL')
            }

            const { uploadUrl, fileKey } = await urlRes.json()

            // Upload directly to GCS using the signed URL
            const uploadRes = await fetch(uploadUrl, {
              method: 'PUT',
              headers: { 'Content-Type': contentType },
              body: file
            })

            if (!uploadRes.ok) {
              throw new Error('Upload to storage failed')
            }

            // Update progress to success
            setUploadProgress(prev =>
              prev.map((item, i) =>
                i === index
                  ? { ...item, progress: 100, status: 'success' }
                  : item
              )
            )

            return { path: fileKey as string, file }
          } catch (error) {
            // Update progress to error
            setUploadProgress(prev =>
              prev.map((item, i) =>
                i === index
                  ? {
                      ...item,
                      status: 'error',
                      error:
                        error instanceof Error ? error.message : 'Upload failed'
                    }
                  : item
              )
            )
            throw error
          }
        })

        const results = await Promise.allSettled(uploadPromises)
        const successfulUploads = results
          .filter(
            (r): r is PromiseFulfilledResult<{ path: string; file: File }> =>
              r.status === 'fulfilled'
          )
          .map(r => r.value)

        if (successfulUploads.length > 0) {
          const newFileKeys = Array.from(
            new Set([...fileKeys, ...successfulUploads.map(item => item.path)])
          )
          setFileKeys(newFileKeys)
          await updateAgent({ fileKeys: newFileKeys })

          toast.success(
            `${successfulUploads.length} file${successfulUploads.length > 1 ? 's' : ''} uploaded successfully`
          )

          // Prepare uploads for automatic search.
          setIsIndexing(true)
          const ingestionResults = await Promise.allSettled(
            successfulUploads.map(({ path, file }) => indexFile(path, file))
          )
          const ingested = ingestionResults.filter(
            r => r.status === 'fulfilled'
          ).length
          const failedIngest = ingestionResults.filter(
            r => r.status === 'rejected'
          ).length
          if (ingested > 0) {
            toast.success(`${ingested} file${ingested > 1 ? 's' : ''} ready`)
          }
          if (failedIngest > 0) {
            toast.error(
              `${failedIngest} file${failedIngest > 1 ? 's' : ''} could not be prepared`
            )
          }
          setIsIndexing(false)
        }

        const failedCount = results.filter(r => r.status === 'rejected').length
        if (failedCount > 0) {
          toast.error(
            `${failedCount} file${failedCount > 1 ? 's' : ''} failed to upload`
          )
        }
      } catch (error) {
        setIsIndexing(false)
        toast.error('File upload failed')
      } finally {
        // Clear progress after 3 seconds
        setTimeout(() => setUploadProgress([]), 3000)
      }
    },
    [agent.id, canEdit, fileKeys, updateAgent, indexFile]
  )

  const handleFileDelete = async (path: string) => {
    if (!canEdit) {
      toast.error('Read-only: you do not have permission to edit this agent')
      return
    }

    try {
      await deleteAgentFile(agent.id, path)
      try {
        await refreshFileKeys()
      } catch (refreshError) {
        // The successful delete response is authoritative. Fall back to the
        // local removal if the follow-up list request is temporarily down.
        setFileKeys(current => current.filter(key => key !== path))
        console.error(
          '[ToolsFilesManager] Failed to refresh after delete:',
          refreshError
        )
      }
      router.refresh()
      onUpdate?.()

      toast.success('File deleted successfully')
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to delete file'
      )
    }
  }

  const handleFileDownload = async (path: string) => {
    try {
      // Get a signed download URL from the API
      const res = await fetch(
        `/api/agents/${agent.id}/files/download-url?fileKey=${encodeURIComponent(path)}`
      )
      if (!res.ok) {
        throw new Error('Failed to get download URL')
      }

      const { downloadUrl } = await res.json()

      // Open signed URL to trigger download
      const a = document.createElement('a')
      a.href = downloadUrl
      a.download = getFileName(path)
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)

      toast.success('File downloaded')
    } catch (error) {
      toast.error('Failed to download file')
    }
  }

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }, [])

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setIsDragging(false)

      if (!canEdit || isSaving || isIndexing) return

      const files = e.dataTransfer.files
      if (files.length > 0) {
        handleFileUpload(files)
      }
    },
    [handleFileUpload, canEdit, isSaving, isIndexing]
  )

  return (
    <Card>
      <CardHeader className="space-y-2 pb-4">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-lg">Agent knowledge</CardTitle>
          {chatUrl && (
            <Button asChild size="sm" variant="outline">
              <a href={chatUrl} target="_blank" rel="noopener noreferrer">
                Try chat ↗
              </a>
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {canEdit
            ? 'Add files or web pages your agent can use in replies. Changes save automatically.'
            : 'Only the owner or a workspace admin can change these sources.'}
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Files</h3>
            {canEdit && (
              <Button
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSaving || isIndexing}
              >
                <IconUpload className="mr-2 size-4" />
                Upload Files
              </Button>
            )}
          </div>
          {agent.retrievalStrategy === 'rag' && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">Use uploaded files in replies</span>
              <Switch
                aria-label="Use uploaded files in replies"
                checked={toggles.fileSearch}
                disabled={isSaving || !canEdit}
                onCheckedChange={fileSearch => {
                  void updateAgent({
                    tools: [
                      ...agent.tools.filter(t => t.type.startsWith('action:')),
                      ...buildToolsPayload({ useWeb, fileSearch })
                    ]
                  }).catch(() => undefined)
                }}
              />
            </div>
          )}
          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            disabled={!canEdit}
            onChange={e => {
              if (e.target.files) {
                handleFileUpload(e.target.files)
              }
              e.target.value = '' // Reset input
            }}
            className="hidden"
            /* Mirrors ACCEPTED_UPLOAD_MIME_TYPES. .doc/.xls/.ppt/.pptx are
               excluded deliberately — no extractor can read them. */
            accept=".pdf,.txt,.docx,.md,.json,.csv,.png,.jpg,.jpeg,.gif,.webp,.tiff,.tif,.svg,.xlsx,.html,.htm"
          />

          {canEdit && (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                'rounded-lg border-2 border-dashed p-6 text-center transition-colors',
                !canEdit && 'opacity-60',
                isDragging
                  ? 'border-primary bg-primary/5'
                  : 'border-muted-foreground/25 hover:border-muted-foreground/50'
              )}
            >
              <IconUpload className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-2 text-sm text-muted-foreground">
                Drop files here or choose Upload Files
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                PDF, CSV, Word, Excel, text or images · Up to 10 MB per file
              </p>
            </div>
          )}

          {/* Upload progress */}
          {uploadProgress.length > 0 && (
            <div className="space-y-2">
              {uploadProgress.map((item, index) => (
                <div
                  key={index}
                  className="space-y-2 rounded-md border bg-muted/50 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex-1 truncate text-sm font-medium">
                      {item.name}
                    </span>
                    {item.status === 'success' && (
                      <IconCheck className="size-4 text-green-600" />
                    )}
                    {item.status === 'error' && (
                      <IconX className="size-4 text-red-600" />
                    )}
                  </div>
                  {item.status === 'uploading' && (
                    <Progress value={item.progress} className="h-1" />
                  )}
                  {item.status === 'error' && item.error && (
                    <p className="text-xs text-red-600">{item.error}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Uploaded files list */}
          {hasStaleEmbeddings && (
            <div className="flex items-center justify-between gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
              <span>
                ⚠ Your search provider changed. Refresh files to keep answers
                accurate.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleReembed}
                disabled={isReembedding || !canEdit}
                className="shrink-0 border-amber-500/50 text-amber-700 hover:bg-amber-500/20 dark:text-amber-400"
              >
                {isReembedding ? 'Refreshing…' : 'Refresh files'}
              </Button>
            </div>
          )}

          {fileKeys.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                {fileKeys.length} file{fileKeys.length > 1 ? 's' : ''} uploaded
              </p>
              <ul className="space-y-2">
                {fileKeys.map(key => {
                  const state = local[key] ?? states[key]
                  return (
                    <li
                      key={key}
                      className="flex items-center justify-between gap-3 rounded-md border bg-card p-3 transition-colors hover:bg-accent/50"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {getFileIcon(getFileName(key))}
                        <div className="min-w-0">
                          <p
                            className="truncate text-sm"
                            title={getFileName(key)}
                          >
                            {getFileName(key)}
                          </p>
                          <p
                            aria-live="polite"
                            className={cn(
                              'text-xs break-words text-muted-foreground',
                              state?.status === 'failed' && 'text-destructive'
                            )}
                          >
                            {state?.status === 'failed'
                              ? `Couldn’t prepare this file. ${state.processingError || 'Please retry.'}`
                              : state?.status === 'indexed'
                                ? 'Ready'
                                : state?.status === 'retrying'
                                  ? 'Retrying automatically…'
                                  : state?.status === 'processing'
                                    ? 'Preparing…'
                                    : 'Waiting…'}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-1">
                        {state?.status === 'failed' && canEdit && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isIndexing || isSaving}
                            onClick={() => retryFile(key)}
                          >
                            Retry
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleFileDownload(key)}
                          disabled={isSaving}
                          title="Download file"
                        >
                          <IconDownload className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleFileDelete(key)}
                          disabled={isSaving || isIndexing || !canEdit}
                          title="Delete file"
                          className="text-destructive hover:text-destructive"
                        >
                          <IconTrash className="size-4" />
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
        <section className="space-y-3 border-t pt-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">Web pages</h3>
            <span className="text-xs text-muted-foreground">
              {links.length} of 5
            </span>
          </div>
          {links.map((link, i) => (
            <div
              key={link}
              className="flex items-center gap-2 rounded-md border p-2 text-sm"
            >
              <span className="flex-1 truncate" title={link}>
                {link}
              </span>
              {canEdit && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={'Remove ' + link}
                  disabled={isSaving}
                  onClick={() =>
                    void saveLinks(links.filter((_, idx) => idx !== i))
                  }
                >
                  <IconX className="size-4" />
                </Button>
              )}
            </div>
          ))}
          {canEdit && links.length < 5 && (
            <form onSubmit={addLink} className="flex gap-2">
              <Input
                aria-label="Web page address"
                placeholder="example.com/help"
                value={url}
                onChange={e => {
                  setUrl(e.target.value)
                  setLinkError('')
                }}
                disabled={isSaving}
                className="min-w-0 flex-1"
              />
              <Button
                type="submit"
                variant="outline"
                disabled={!url.trim() || isSaving}
              >
                <IconPlus className="mr-1 size-4" />
                Add link
              </Button>
            </form>
          )}
          {linkError && (
            <p role="alert" className="text-sm text-destructive">
              {linkError}
            </p>
          )}
        </section>
        <div className="flex items-center justify-between gap-4 border-t pt-5">
          <div>
            <p className="text-sm font-medium">Web Search</p>
            <p className="text-xs text-muted-foreground">
              Also read links visitors send in chat.
            </p>
          </div>
          <Switch
            aria-label="Web Search"
            checked={useWeb}
            disabled={isSaving || !canEdit}
            onCheckedChange={toggleWeb}
          />
        </div>
      </CardContent>
    </Card>
  )
}
