import { useState } from 'react'
import { useMagicContext } from '../../../contexts/magicContext'
import { useCustomSystemDefinitions } from '../../../lib/customSystems/CustomSystemRegistry'
import type { CharacterTemplate } from '../../../models/characters/CharacterTemplate'
import { useOptionalSessionRuntime } from '../../session-runtime/useSessionRuntime'
import { exportCharacterPdf } from './exportCharacterPdf'

export function ExportCharacterPdfButton({ character }: { character: CharacterTemplate }) {
  const definitions = useCustomSystemDefinitions()
  const runtime = useOptionalSessionRuntime()
  const { getSpellByIndex, officialSpellsLoading } = useMagicContext()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function exportPdf() {
    setError('')
    setLoading(true)
    try {
      await exportCharacterPdf(character, runtime?.runtimeConfigSnapshot?.config.customSystems ?? definitions, getSpellByIndex)
    } catch (err) {
      console.error('Falha ao exportar ficha:', err)
      setError('Não foi possível exportar a ficha em PDF.')
    } finally { setLoading(false) }
  }
  return <div className="flex items-center gap-2 mb-3">
    <button type="button" disabled={loading || officialSpellsLoading} className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50" onClick={() => void exportPdf()}>{loading ? 'Gerando PDF...' : officialSpellsLoading ? 'Carregando magias...' : 'Exportar PDF'}</button>
    {error && <span role="alert">{error}</span>}
  </div>
}
