'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { AlertTriangle, ImagePlus, Upload, X } from 'lucide-react'
import { TitleCover } from '@/components/shared/title-cover'
import { validateCreatorImage } from '@/lib/creator-image-upload'

export function CoverImageField({
  imageUrl,
  pendingFile,
  onFileChange,
  onRemove,
  layout = 'row',
  title,
  authorName,
}: {
  imageUrl: string
  pendingFile: File | null
  onFileChange: (file: File | null) => void
  onRemove: () => void
  /** `card` stacks a large cover above the upload button */
  layout?: 'row' | 'card'
  /** Shown on the empty cover in the `card` layout */
  title?: string
  authorName?: string
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    if (!pendingFile) {
      setPreviewUrl(null)
      return
    }
    const objectUrl = URL.createObjectURL(pendingFile)
    setPreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [pendingFile])

  const selectFile = (file: File | undefined) => {
    if (!file) return
    try {
      validateCreatorImage(file)
      setValidationError(null)
      onFileChange(file)
    } catch (error) {
      setValidationError(error instanceof Error ? error.message : 'Hindi valid ang image.')
    }
  }

  const displayImageUrl = previewUrl ?? imageUrl
  const isCard = layout === 'card'

  return (
    <div className={isCard ? 'cover-card' : undefined}>
      <p className="flow-label">
        Cover image <span className="flow-optional">(optional)</span>
      </p>
      <div className="flow-cover">
        <div className="flow-cover-preview flow-woven">
          {displayImageUrl
            ? <Image src={displayImageUrl} alt="Cover image preview" fill sizes={isCard ? '340px' : '120px'} className="object-cover" unoptimized />
            : isCard
              ? <TitleCover title={title ?? ''} authorName={authorName} />
              : <div className="flex size-full items-center justify-center"><ImagePlus className="size-8" aria-hidden="true" /></div>}
        </div>
        <div className="flow-cover-main">
          <label htmlFor="cover-image-file" className="studio-btn studio-btn-outline">
            <Upload aria-hidden="true" />
            {pendingFile ? 'Choose a different image' : 'Upload cover image'}
            <input
              id="cover-image-file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-describedby={validationError ? 'cover-image-help cover-image-error' : 'cover-image-help'}
              onChange={(event) => {
                selectFile(event.currentTarget.files?.[0])
                event.currentTarget.value = ''
              }}
              className="sr-only"
            />
          </label>
          {(displayImageUrl || pendingFile) && (
            <button type="button" onClick={() => { onFileChange(null); onRemove(); setValidationError(null) }} className="flow-cover-remove">
              <X className="size-4" aria-hidden="true" /> Remove
            </button>
          )}
          <p id="cover-image-help" className="flow-hint mt-2">
            Choose a PNG, JPG, or WEBP up to 20 MB. It stays local until you save. Cover art is optional.
          </p>
          {validationError && (
            <p id="cover-image-error" role="alert" className="flow-error">
              <AlertTriangle aria-hidden="true" />
              {validationError}
            </p>
          )}
          {pendingFile && <p className="mt-1 text-sm font-semibold break-words text-accent">Ready to upload: {pendingFile.name}</p>}
        </div>
      </div>
    </div>
  )
}
