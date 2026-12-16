import { Download } from 'lucide-react'
import { useRef, useState } from 'react'
import { getOfficialSpellsByIndexes } from '../../../api/spell-compendium'
import { Button } from '../../../components/ui/Button'
import { useMagicContext } from '../../../contexts/magicContext'
import { useCustomSystemDefinitions } from '../../../lib/customSystems/CustomSystemRegistry'
import type { CharacterTemplate } from '../../../models/characters/CharacterTemplate'
import type { Spell } from '../../../models/magic/spells/Spell'
import { useOptionalSessionRuntime } from '../../session-runtime/useSessionRuntime'
import { exportCharacterPdf } from './exportCharacterPdf'

type Props = {
  character?: CharacterTemplate | null
  loadCharacter?: () => Promise<CharacterTemplate>
  loadSpells?: () => Promise<Spell[]>
  disabled?: boolean
}

export function ExportCharacterPdfButton({ character, loadCharacter, loadSpells, disabled }: Props) {
  const definitions = useCustomSystemDefinitions()
  const runtime = useOptionalSessionRuntime()
  const { getSpellByIndex } = useMagicContext()
  const fileRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function exportPdf(file: File) {
    setError('')
    setLoading(true)
    try {
      const selected = loadCharacter ? await loadCharacter() : character
      if (!selected) throw new Error('Selecione um personagem.')
      const indexes = selected.ggetSpells().map(entry => entry.spells.id)
      const [official, additional] = await Promise.all([
        getOfficialSpellsByIndexes(indexes),
        loadSpells ? loadSpells() : Promise.resolve([]),
      ])
      const byIndex = new Map([...official, ...additional].map(spell => [spell.index, spell]))
      await exportCharacterPdf(selected, runtime?.runtimeConfigSnapshot?.config.customSystems ?? definitions, id => getSpellByIndex(id) ?? byIndex.get(id), await file.arrayBuffer())
    } catch (err) {
      console.error('Falha ao exportar ficha:', err)
      setError(err instanceof Error ? err.message : 'Não foi possível exportar a ficha em PDF.')
    } finally { setLoading(false) }
  }
  return <>
    <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void exportPdf(file) }} />
    <Button size="sm" variant="secondary" title="Selecione a ficha automática da Biblioteca Élfica em PDF para usar como modelo" disabled={disabled || loading || (!character && !loadCharacter)} onClick={() => fileRef.current?.click()}><Download className="h-4 w-4" />{loading ? 'Gerando PDF...' : 'Exportar PDF'}</Button>
    <span className="text-xs text-textMuted">Selecione a ficha automática em PDF baixada do Drive.</span>
    {error && <span role="alert" className="text-sm text-danger">{error}</span>}
  </>
}
