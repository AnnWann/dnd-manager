import { Download } from 'lucide-react'
import { useState } from 'react'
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
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function exportPdf() {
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
      await exportCharacterPdf(selected, runtime?.runtimeConfigSnapshot?.config.customSystems ?? definitions, id => getSpellByIndex(id) ?? byIndex.get(id))
    } catch (err) {
      console.error('Falha ao exportar ficha:', err)
      setError(err instanceof Error ? err.message : 'Não foi possível exportar a ficha em PDF.')
    } finally { setLoading(false) }
  }
  return <>
    <Button size="sm" variant="secondary" disabled={disabled || loading || (!character && !loadCharacter)} onClick={() => void exportPdf()}><Download className="h-4 w-4" />{loading ? 'Gerando PDF...' : 'Exportar PDF'}</Button>
    {error && <span role="alert" className="text-sm text-danger">{error}</span>}
  </>
}
