import {useState} from "react"
import { usePreparationCreatureCatalogue } from "./usePreparationCreatureCatalogue"
import { CreatureQuickSheet, quickSheetFromCompendiumCreature } from "../../features/creatures/CreatureQuickSheet"
import { Modal } from "../../components/ui/Modal"

export function PreparationNpcSheet({campaignId,creatureId,inline=false}:{campaignId:string;creatureId:string;inline?:boolean}){
 const {creatures,error,loading}=usePreparationCreatureCatalogue(campaignId)
 const [open,setOpen]=useState(false)
 const creature=creatures.find(item=>item.id===creatureId)
 return <section className="grid gap-1">
   <h3 className="text-sm font-semibold text-textH">Ficha do compêndio</h3>
   {creature?<button type="button" className="justify-self-start text-sm text-accent hover:underline"
     onClick={()=>setOpen(value=>!value)}>Abrir ficha de {creature.name}</button>
     : <p role="status" className="text-sm text-textMuted">{error||(loading?"Carregando ficha…":"Ficha vinculada indisponível.")}</p>}
   {open&&creature&&inline&&<CreatureQuickSheet data={quickSheetFromCompendiumCreature(creature)} preferImage={Boolean(creature.sheetImageUrl)}/>}
   {open&&creature&&!inline&&<Modal title={`Ficha rápida — ${creature.name}`} onClose={()=>setOpen(false)} className="max-w-5xl">
     <CreatureQuickSheet data={quickSheetFromCompendiumCreature(creature)} preferImage={Boolean(creature.sheetImageUrl)}/>
   </Modal>}
 </section>
}
