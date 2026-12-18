'use client'

import { useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowRight, BookOpen, Brush, Check, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CreateSteps } from '@/components/creator/create-steps'
import { CreatorFrame } from '@/components/shared/creator-frame'
import { Panel } from '@/components/shared/panel'
import type { Badge, Route } from '@/lib/types'

const FORMATS: { value: 'story' | 'comic'; label: string; description: string; icon: React.ReactNode; requires: Badge; available: boolean }[] = [
  { value: 'story', label: 'Story project', description: 'Gumawa ng project, idagdag ang story details, at isulat ang mga kabanata kapag handa ka na.', icon: <BookOpen />, requires: 'writer', available: true },
  { value: 'comic', label: 'Comic project', description: 'Gumawa ng project, ayusin ang episode details, at idagdag ang mga pahina kapag handa na.', icon: <Brush />, requires: 'artist', available: false },
]

export function NewWorkView({ go, badges, activeRole }: { go: (route: Route) => void; badges: Badge[]; activeRole: Badge }) {
  const [type, setType] = useState<'story' | 'comic' | null>(
    activeRole === 'writer' && badges.includes('writer') ? 'story' : null,
  )
  return (
    <CreatorFrame eyebrow="Creator studio / bagong gawa" title="Simulan na natin 'yan." go={go}>
      <div className="create-flow">
        <CreateSteps current={1} />
        <Panel className="flow-card flow-sheet">
          <div aria-hidden="true" className="flow-sheet-band" />
          <div className="flow-sheet-body">
            <div>
              <span className="home-eyebrow">Create a project</span>
              <h2 className="flow-question font-serif">Anong project ang sisimulan mo?</h2>
              <p className="studio-card-text">Pumili ng format, ilagay ang mga pangunahing detalye, at ituloy sa editor. Puwedeng gumawa ng draft kahit wala pang cover o laman.</p>
            </div>
            <div className="format-grid">
              {FORMATS.map((format) => {
                const allowed = format.available && badges.includes(format.requires)
                const selected = type === format.value
                const requiredLabel = format.requires === 'writer' ? 'Writer' : 'Alagad ng sining'
                return (
                  <button
                    key={format.value}
                    type="button"
                    disabled={!allowed}
                    aria-pressed={selected}
                    onClick={() => allowed && setType(format.value)}
                    className="format-card"
                  >
                    {selected && (
                      <span aria-hidden="true" className="format-card-check">
                        <Check />
                      </span>
                    )}
                    <span className="format-card-icon">{format.icon}</span>
                    <h3 className="font-serif">{format.label}</h3>
                    <p className="format-card-text">{format.description}</p>
                    <p className={`format-card-state ${!allowed ? 'format-card-warning' : selected ? 'format-card-selected' : ''}`}>
                      {!allowed && <AlertTriangle aria-hidden="true" />}
                      <span>
                        {allowed
                          ? selected ? 'Selected' : `Use ${requiredLabel} tools`
                          : format.value === 'comic'
                            ? 'Unavailable to everyone right now: comic image hosting is not available.'
                            : 'Writer badge required to create story projects.'}
                      </span>
                    </p>
                  </button>
                )
              })}
            </div>
            <div role="note" className="flow-note">
              <AlertTriangle aria-hidden="true" />
              <p>
                Comic creation is temporarily unavailable to all users because the project does not currently have image-hosting capacity for comic pages. Story projects remain available to accounts with the Writer badge.
              </p>
            </div>
            {!badges.includes('writer') && !badges.includes('artist') && (
              <div className="flow-note flow-note-plain">
                <Sparkles aria-hidden="true" />
                <p>Para makagawa, i-enable ang Writer o Artist / Comics badge sa <Link href="/settings/account" className="font-bold text-accent underline underline-offset-2">account settings</Link>. Reader stays included.</p>
              </div>
            )}
            <div className="flow-row">
              <p className="flow-hint">Hindi pa sigurado? Puwede kang mag-save ng draft at bumalik dito mamaya.</p>
              <Button
                type="button"
                disabled={!type}
                onClick={() => go(type === 'story' ? '/create/works/new/story' : '/create/works/new/comic')}
                className="studio-btn studio-btn-primary flow-btn flow-btn-large"
              >
                Continue to project details <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </div>
        </Panel>
      </div>
    </CreatorFrame>
  )
}